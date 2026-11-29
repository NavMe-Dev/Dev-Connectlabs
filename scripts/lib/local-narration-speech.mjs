import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  access,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import {
  verifyAudio,
  verifyTimedCaptions,
} from "../../supabase/functions/_shared/guided-tour-media-core.ts";
import {
  previewSpeechCacheKey,
  validatePreviewSpeechRequest,
} from "./preview-speech.mjs";

const PROFILE_HASHES = Object.freeze({
  female: "877a8327608bd37b82d125adca98bdf7c92c904dff8c58fb711d7d9be364dc99",
  male: "856c6a2bb57a54183bf383a2cc162d969b18a8714d40e9792de8f4670a7d299f",
});
const PROFILE_FILES = Object.freeze({
  female: "p225_003_mic1.flac",
  male: "p226_003_mic1.flac",
});
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function stockProfilePermitsGeneration(profile, referenceHash) {
  const source = profile?.provenance;
  const verification = source?.verification;
  const permitted = new Set([
    "Apache-2.0",
    "MIT",
    "CC0-1.0",
    "BSD-2-Clause",
    "BSD-3-Clause",
  ]);
  const https = (value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  };
  const licensePermits = (item) =>
    permitted.has(item?.license) ||
    (/^LicenseRef-[A-Za-z0-9.-]+$/.test(item?.license || "") &&
      item.commercialUseAllowed === true &&
      https(item.licenseUrl) &&
      /^[0-9a-f]{64}$/.test(item.licenseTextSha256 || ""));
  return Boolean(
    profile?.kind === "synthetic-stock" &&
    profile.referenceSha256 === referenceHash &&
    source?.synthetic === true &&
    source.realPersonReference === false &&
    (source.referenceConditioningUseAllowed === true ||
      (source.sourceModel?.referenceConditioningUseAllowed === true &&
        source.sourceVoice?.referenceConditioningUseAllowed === true)) &&
    typeof source.sourceModel?.id === "string" &&
    source.sourceModel.id.trim() &&
    /^[0-9a-f]{40,64}$/.test(source.sourceModel.revision || "") &&
    licensePermits(source.sourceModel) &&
    https(source.sourceModel.sourceUrl) &&
    typeof source.sourceVoice?.id === "string" &&
    source.sourceVoice.id.trim() &&
    /^[0-9a-f]{40,64}$/.test(source.sourceVoice.revision || "") &&
    licensePermits(source.sourceVoice) &&
    https(source.sourceVoice.sourceUrl) &&
    verification?.method === "primary-source-license-review" &&
    Number.isFinite(Date.parse(verification.verifiedAt)) &&
    typeof verification.evidence === "string" &&
    verification.evidence.trim().length >= 80 &&
    Array.isArray(verification.sourceUrls) &&
    verification.sourceUrls.length >= 2 &&
    verification.sourceUrls.every(https),
  );
}

export function resolveNarrationProfile(voice, override, references = []) {
  if (!PROFILE_FILES[voice]) throw new Error("Choose a female or male voice.");
  if (!override)
    return {
      id: `vctk-${voice === "female" ? "p225" : "p226"}`,
      displayName: voice === "female" ? "p225" : "p226",
      kind: "human-reference",
      referenceFile: PROFILE_FILES[voice],
      referenceSha256: PROFILE_HASHES[voice],
      custom: false,
      attribution: references.find((item) => item.profile === voice),
    };
  if (
    typeof override !== "object" ||
    Array.isArray(override) ||
    !/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(override.id || "") ||
    !/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(override.referenceFile || "") ||
    !/\.(wav|flac)$/i.test(override.referenceFile) ||
    !/^[0-9a-f]{64}$/.test(override.referenceSha256 || "") ||
    typeof override.displayName !== "string" ||
    !override.displayName.trim() ||
    override.displayName.length > 160
  )
    throw new Error(
      "The configured narration profile must name a bounded local reference and exact SHA-256.",
    );
  return { ...override, custom: true };
}

export function captionsToWebVtt(captions) {
  const timestamp = (ms) => {
    const total = Math.round(ms);
    return `${String(Math.floor(total / 3_600_000)).padStart(2, "0")}:${String(Math.floor(total / 60_000) % 60).padStart(2, "0")}:${String(Math.floor(total / 1000) % 60).padStart(2, "0")}.${String(total % 1000).padStart(3, "0")}`;
  };
  const escape = (text) =>
    text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  return `WEBVTT\n\n${captions.map((cue, index) => `${index + 1}\n${timestamp(cue.startMs)} --> ${timestamp(cue.endMs)}\n${escape(cue.text).replace(/\r?\n/g, " ")}\n`).join("\n")}`;
}

export function voiceReviewPermitsGeneration(review, voice, referenceHash) {
  const item = review?.profiles?.[voice];
  return Boolean(
    item?.approved === true &&
    item.scope === "commercial-synthetic-narration" &&
    item.referenceSha256 === referenceHash &&
    typeof item.reviewedBy === "string" &&
    item.reviewedBy.trim() &&
    typeof item.reviewedAt === "string" &&
    Number.isFinite(Date.parse(item.reviewedAt)) &&
    typeof item.evidence === "string" &&
    item.evidence.trim().length >= 20,
  );
}

async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function readCachedJson(file) {
  try {
    return await readJson(file);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function cachedWavMatches(wav, metadata) {
  if (
    !wav ||
    !metadata ||
    !verifyTimedCaptions(metadata.captions, metadata.durationMs)
  )
    return false;
  try {
    return (
      Math.abs(
        verifyAudio(wav, "audio/wav").durationMs - metadata.durationMs,
      ) <= 1
    );
  } catch {
    return false;
  }
}

function runProcess(python, args, { signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted)
      return reject(signal.reason || new Error("Narration cancelled."));
    const child = spawn(python, args, {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });
    let output = "",
      killTimer,
      expired = false;
    child.stdout.on("data", (value) => {
      if (output.length < 65536) output += value;
    });
    child.stderr.resume();
    const stop = () => {
      child.kill("SIGTERM");
      killTimer ??= setTimeout(() => child.kill("SIGKILL"), 1000);
    };
    const timer = setTimeout(() => {
      expired = true;
      stop();
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener("abort", stop);
    };
    signal?.addEventListener("abort", stop, { once: true });
    child.on("error", () => {
      cleanup();
      reject(new Error("The local MP3 encoder could not start."));
    });
    child.on("close", (code) => {
      cleanup();
      if (signal?.aborted)
        reject(signal.reason || new Error("Narration cancelled."));
      else if (expired) reject(new Error("Local MP3 encoding timed out."));
      else if (code !== 0)
        reject(new Error("Local MP3 encoding/verification failed."));
      else {
        try {
          resolve(JSON.parse(output.trim()));
        } catch {
          reject(new Error("Invalid local MP3 encoder response."));
        }
      }
    });
  });
}

/** Administration-only offline inference. One persistent model and one active unit.
 * Unreviewed existing VCTK voices can be used only through an explicit draft-QA opt-in.
 * This module must never be imported by the visitor frontend.
 */
export async function createLocalNarrationSpeech({
  root = process.cwd(),
  allowUnreviewedDraftVoices = false,
  timeoutMs,
  onStatus = () => {},
  voiceProfiles,
  supportedVoices = ["female", "male"],
} = {}) {
  if (
    !Array.isArray(supportedVoices) ||
    supportedVoices.length === 0 ||
    new Set(supportedVoices).size !== supportedVoices.length ||
    supportedVoices.some((voice) => !["female", "male"].includes(voice))
  )
    throw new Error(
      "Configure one or more distinct supported narration voices.",
    );
  const cache = path.join(root, ".cache/preview-speech");
  const config = await readJson(path.join(cache, "config.json"));
  if (
    config?.enabled !== true ||
    config.provider !== "local-chatterbox" ||
    !path.isAbsolute(config.python || "")
  )
    throw new Error(
      "Configure the existing local Chatterbox environment first.",
    );
  await access(config.python);
  const encoderPython =
    config.encoderPython || path.join(cache, "venv/bin/python");
  await access(encoderPython);
  const bridge = path.join(root, "scripts/local-narration-speech.py");
  const audioDirectory = path.join(cache, "audio");
  await mkdir(audioDirectory, { recursive: true });
  const effectiveTimeout = Math.min(
    30 * 60_000,
    Math.max(1000, timeoutMs || config.timeoutMs || 600_000),
  );
  const references = await readJson(path.join(cache, "references.json"), []);
  const configuredProfiles =
    voiceProfiles ??
    config.voiceProfiles ??
    (await readJson(path.join(cache, "voice-profiles.json"), {}));
  const profiles = Object.fromEntries(
    supportedVoices.map((voice) => [
      voice,
      resolveNarrationProfile(voice, configuredProfiles?.[voice], references),
    ]),
  );
  for (const voice of supportedVoices) {
    if (
      hash(
        await readFile(
          path.join(cache, "references", profiles[voice].referenceFile),
        ),
      ) !== profiles[voice].referenceSha256
    )
      throw new Error(
        "The configured voice reference changed; review its provenance before generating.",
      );
  }
  let child = null,
    pending = null,
    active = false,
    closed = false,
    modelLoads = 0,
    state = "idle";
  function status(next) {
    if (next) {
      state = next;
      try {
        onStatus(next);
      } catch {
        /* Observability must not interrupt synthesis. */
      }
    }
    return { state, modelLoads, active };
  }
  function stop(error = new Error("Local speech worker stopped.")) {
    if (pending) {
      pending.reject(error);
      pending = null;
    }
    if (child) {
      const process = child;
      child = null;
      process.kill("SIGTERM");
      const timer = setTimeout(() => process.kill("SIGKILL"), 1000);
      timer.unref();
    }
    status(closed ? "closed" : "idle");
  }
  function ensureProcess() {
    if (child) return;
    status("starting");
    modelLoads++;
    child = spawn(config.python, [bridge, "--serve"], {
      cwd: root,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
      env: {
        ...process.env,
        HF_HUB_OFFLINE: "1",
        HF_DATASETS_OFFLINE: "1",
        HF_HUB_DISABLE_TELEMETRY: "1",
        DO_NOT_TRACK: "1",
      },
    });
    const childProcess = child;
    childProcess.stderr.resume();
    childProcess.stdin.on("error", () => {});
    const lines = createInterface({ input: childProcess.stdout });
    lines.on("line", (line) => {
      let result;
      try {
        result = JSON.parse(line);
      } catch {
        return;
      }
      if (result.type === "ready") return;
      if (pending && result.id === pending.id) {
        const unit = pending;
        pending = null;
        if (result.type === "complete") unit.resolve(result);
        else
          unit.reject(
            Object.assign(
              new Error(
                result.code === "GPU_UNAVAILABLE"
                  ? "The local worker cannot access this Mac's Metal GPU. Run it in a GPU-capable session or select the prepared PyTorch backend."
                  : "Local Chatterbox inference failed. Completed recordings remain cached.",
              ),
              { code: result.code || "LOCAL_INFERENCE_FAILED" },
            ),
          );
      }
    });
    childProcess.on("error", () => {
      if (child === childProcess)
        stop(new Error("Local Chatterbox worker could not start."));
    });
    childProcess.on("close", (code) => {
      lines.close();
      if (child === childProcess) {
        child = null;
        stop(
          new Error(
            code === 75
              ? "Another local speech process holds the generation lock. Retry when it finishes."
              : "Local Chatterbox worker exited. Completed recordings remain cached.",
          ),
        );
      }
    });
  }
  async function generateWav(request, output, signal) {
    if (signal?.aborted)
      throw signal.reason || new Error("Narration cancelled.");
    ensureProcess();
    const id = randomUUID();
    let timer;
    const abort = () =>
      stop(signal.reason || new Error("Narration cancelled."));
    try {
      await new Promise((resolve, reject) => {
        pending = { id, resolve, reject };
        timer = setTimeout(
          () =>
            stop(
              new Error(
                "Local Chatterbox inference timed out; completed recordings remain cached.",
              ),
            ),
          effectiveTimeout,
        );
        signal?.addEventListener("abort", abort, { once: true });
        child.stdin.write(
          `${JSON.stringify({ id, text: request.text, language: request.language, profile: request.profile, seed: request.seed, reference: request.reference, output })}\n`,
        );
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  return {
    status,
    profiles: () => structuredClone(profiles),
    async close() {
      closed = true;
      const currentProcess = child;
      const ended = currentProcess
        ? new Promise((resolve) => currentProcess.once("close", resolve))
        : Promise.resolve();
      stop();
      await ended;
    },
    async synthesize(script, language, voice, { signal, regenerateKey } = {}) {
      if (closed) throw new Error("Local speech adapter is closed.");
      if (!Object.hasOwn(profiles, voice))
        throw new Error("This narration voice is not enabled for the worker.");
      if (active)
        throw new Error(
          "Local speech generation concurrency is limited to one.",
        );
      const request = validatePreviewSpeechRequest({
        text: script,
        language,
        profile: voice,
      });
      const reviews = await readJson(
        path.join(cache, "voice-approvals.json"),
        {},
      );
      const profile = profiles[voice];
      if (
        hash(
          await readFile(path.join(cache, "references", profile.referenceFile)),
        ) !== profile.referenceSha256
      )
        throw new Error(
          "The voice reference changed; generation requires a new provenance review.",
        );
      const ownerReviewed = voiceReviewPermitsGeneration(
        reviews,
        voice,
        profile.referenceSha256,
      );
      const licensedStock = stockProfilePermitsGeneration(
        profile,
        profile.referenceSha256,
      );
      const permitted = ownerReviewed || licensedStock;
      if (!permitted && !allowUnreviewedDraftVoices)
        throw new Error(
          "Commercial voice-use review is pending. Record a voice approval or explicitly use draft-only local QA.",
        );
      if (signal?.aborted)
        throw signal.reason || new Error("Narration cancelled.");
      if (closed) throw new Error("Local speech adapter is closed.");
      // File-backed rights checks above can yield; reserve concurrency atomically
      // after them as well so simultaneous callers cannot start two units.
      if (active)
        throw new Error(
          "Local speech generation concurrency is limited to one.",
        );
      active = true;
      status("generating");
      try {
        if (
          regenerateKey !== undefined &&
          (typeof regenerateKey !== "string" ||
            !regenerateKey.trim() ||
            regenerateKey.length > 200)
        )
          throw new Error("A bounded regeneration identity is required.");
        request.seed = regenerateKey
          ? parseInt(hash(regenerateKey).slice(0, 7), 16)
          : 42;
        if (profile.custom)
          request.reference = {
            path: path.join(cache, "references", profile.referenceFile),
            sha256: profile.referenceSha256,
            id: profile.id,
          };
        const profileCacheVersion = profile.custom
          ? `${config.cacheVersion}:profile:${profile.id}:${profile.referenceSha256}`
          : config.cacheVersion;
        const key = previewSpeechCacheKey(
          request,
          regenerateKey
            ? `${profileCacheVersion}:regenerate:${regenerateKey}`
            : profileCacheVersion,
        );
        const wavPath = path.join(audioDirectory, `${key}.wav`);
        const jsonPath = path.join(audioDirectory, `${key}.json`);
        const mp3Path = path.join(audioDirectory, `${key}.mp3`);
        const encodingPath = path.join(audioDirectory, `${key}.mp3.json`);
        let metadata = await readCachedJson(jsonPath);
        const expectedText = request.text.replace(/\s+/gu, "");
        const matchesText = (value) =>
          Array.isArray(value?.captions) &&
          value.captions.every((cue) => cue && typeof cue.text === "string") &&
          value.captions
            .map((cue) => cue.text)
            .join("")
            .replace(/\s+/gu, "") === expectedText;
        let wav;
        try {
          wav = await readFile(wavPath);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        let inferenceRun = false;
        if (
          !matchesText(metadata) ||
          !cachedWavMatches(wav, metadata) ||
          (profile.custom &&
            metadata.referenceSha256 !== profile.referenceSha256)
        ) {
          await generateWav(request, wavPath, signal);
          inferenceRun = true;
          metadata = await readJson(jsonPath);
          wav = await readFile(wavPath);
          if (
            !matchesText(metadata) ||
            (profile.custom &&
              (metadata.referenceSha256 !== profile.referenceSha256 ||
                metadata.referenceProfileId !== profile.id)) ||
            !verifyTimedCaptions(
              metadata.captions,
              verifyAudio(wav, "audio/wav").durationMs,
            )
          )
            throw new Error(
              "Generated narration captions did not match source text or measured audio.",
            );
        }
        let encoding = await readCachedJson(encodingPath),
          audio;
        try {
          audio = new Uint8Array(await readFile(mp3Path));
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        if (
          !audio ||
          encoding?.version !== 1 ||
          encoding?.sourceSha256 !== hash(wav) ||
          encoding?.mp3Sha256 !== hash(audio) ||
          encoding?.gaplessDecodeVerified !== true
        ) {
          status("encoding");
          const temporary = `${mp3Path}.${randomUUID()}.mp3`;
          try {
            encoding = await runProcess(
              encoderPython,
              [bridge, "--encode", wavPath, temporary],
              { signal, timeoutMs: 60_000 },
            );
            audio = new Uint8Array(await readFile(temporary));
            const measured = verifyAudio(audio, "audio/mpeg");
            encoding = {
              ...encoding,
              sourceSha256: hash(wav),
              mp3Sha256: hash(audio),
              measuredDurationMs: measured.durationMs,
              version: 1,
            };
            await rename(temporary, mp3Path);
            await writeFile(
              encodingPath,
              `${JSON.stringify(encoding, null, 2)}\n`,
            );
          } finally {
            await rm(temporary, { force: true });
            await rm(temporary.replace(/\.mp3$/, ".encoding.mp3"), {
              force: true,
            });
          }
        }
        const measured = verifyAudio(audio, "audio/mpeg");
        if (
          !matchesText(metadata) ||
          (profile.custom &&
            (metadata.referenceSha256 !== profile.referenceSha256 ||
              metadata.referenceProfileId !== profile.id)) ||
          !verifyTimedCaptions(metadata.captions, measured.durationMs) ||
          Math.abs(encoding.pcmDurationMs - metadata.durationMs) > 1
        )
          throw new Error(
            "Encoded narration captions did not match measured audio.",
          );
        const webvtt = captionsToWebVtt(metadata.captions);
        await writeFile(path.join(audioDirectory, `${key}.vtt`), webvtt);
        const reference = profile.custom
          ? {
              profile: voice,
              id: profile.id,
              file: profile.referenceFile,
              sha256: profile.referenceSha256,
              kind: profile.kind,
              ...profile.provenance,
            }
          : profile.attribution;
        return {
          audio,
          captions: metadata.captions,
          webvtt,
          durationMs: measured.durationMs,
          voiceName: `Chatterbox ${voice} (${profile.displayName})`,
          provider: "local-chatterbox",
          license: {
            status: permitted ? "permitted" : "review_required",
            provider: "Local Chatterbox",
            modelLicense: "MIT",
            modelRevision: metadata.modelRevision,
            backend: metadata.backend,
            reference,
            evidence: permitted
              ? licensedStock
                ? profile.provenance.verification.evidence
                : reviews.profiles[voice].evidence
              : "VCTK CC-BY-4.0 copyright license verified; commercial synthetic voice/personality-rights review is pending. Draft local QA only.",
            approval: ownerReviewed ? reviews.profiles[voice] : null,
            technicalStockVoiceClearance: licensedStock
              ? profile.provenance.verification
              : null,
            administratorListeningApproved: false,
            synthetic: true,
            draft: !permitted,
          },
          metadata: {
            ...metadata,
            encoding,
            cacheKey: key,
            wavPath,
            mp3Path,
            vttPath: path.join(audioDirectory, `${key}.vtt`),
            voiceRightsApproved: permitted,
            voiceRightsSource: licensedStock
              ? "licensed-synthetic-stock"
              : ownerReviewed
                ? "administrator-reference-review"
                : "pending",
            referenceProfileId: profile.id,
            referenceSha256: profile.referenceSha256,
            inferenceRun,
            reusedWav: !inferenceRun,
            regenerateKey: regenerateKey || null,
          },
        };
      } finally {
        active = false;
        status(closed ? "closed" : "idle");
      }
    },
  };
}
