import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

export const PREVIEW_SPEECH_PREFIX = "/__guided-tour-speech";
export const PREVIEW_SPEECH_MAX_TEXT = 5000;
const MAX_BODY_BYTES = 16 * 1024;
const MAX_CONCURRENT = 1;
const SPEECH_TIMEOUT_MS = 120_000;
const ENGINE_VERSION = "local-chatterbox-v1";

export const PREVIEW_SPEECH_VOICES = Object.freeze({
  "en-US": { female: "en:female", male: "en:male" },
  "es-US": { female: "es:female", male: "es:male" },
  "fr-FR": { female: "fr:female", male: "fr:male" },
  ar: { female: "ar:female", male: "ar:male" },
  "zh-CN": { female: "zh:female", male: "zh:male" },
  "ja-JP": { female: "ja:female", male: "ja:male" },
  "pt-BR": { female: "pt:female", male: "pt:male" },
});

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function validMetadata(value) {
  return (
    value &&
    Number.isFinite(value.durationMs) &&
    value.durationMs > 0 &&
    Array.isArray(value.captions) &&
    value.captions.length > 0 &&
    value.captions.every(
      (caption) =>
        caption &&
        typeof caption.text === "string" &&
        caption.text.trim() &&
        Number.isFinite(caption.startMs) &&
        Number.isFinite(caption.endMs) &&
        caption.startMs >= 0 &&
        caption.endMs > caption.startMs &&
        caption.endMs <= value.durationMs,
    )
  );
}

export function validatePreviewSpeechRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw failure(400, "A narration request is required.");
  const { language, profile, text } = value;
  if (
    !Object.hasOwn(PREVIEW_SPEECH_VOICES, language) ||
    (profile !== "female" && profile !== "male")
  )
    throw failure(400, "Choose a supported language and voice.");
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > PREVIEW_SPEECH_MAX_TEXT ||
    text.includes("\0")
  )
    throw failure(400, "Narration must contain 1 to 5000 text characters.");
  return {
    language,
    profile,
    text: text.trim(),
    voice: PREVIEW_SPEECH_VOICES[language][profile],
  };
}

export function previewSpeechCacheKey(request, cacheVersion = "1") {
  return createHash("sha256")
    .update(
      JSON.stringify({
        text: request.text,
        voice: request.voice,
        engine: ENGINE_VERSION,
        cacheVersion,
        captions: "sentence-boundary-v1",
      }),
    )
    .digest("hex");
}

export function isAllowedSpeechOrigin({ host, origin, configuredHost }) {
  if (typeof host !== "string") return false;
  try {
    const target = new URL(`http://${host}`);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(
      target.hostname.toLowerCase(),
    );
    const configured =
      typeof configuredHost === "string" &&
      !["0.0.0.0", "::"].includes(configuredHost) &&
      target.hostname.toLowerCase() === configuredHost.toLowerCase();
    if (
      (!loopback && !configured) ||
      target.username ||
      target.password ||
      target.pathname !== "/" ||
      target.search ||
      target.hash
    )
      return false;
    if (origin === undefined) return true;
    if (typeof origin !== "string") return false;
    return new URL(origin).origin === target.origin;
  } catch {
    return false;
  }
}

async function readConfiguration(root) {
  try {
    const config = JSON.parse(
      await readFile(
        path.join(root, ".cache/preview-speech/config.json"),
        "utf8",
      ),
    );
    if (
      config.enabled !== true ||
      config.provider !== "local-chatterbox" ||
      typeof config.python !== "string" ||
      !path.isAbsolute(config.python)
    )
      return null;
    await access(config.python, constants.X_OK);
    const script =
      config.script || path.join(root, "scripts/preview-speech.py");
    if (typeof script !== "string" || !path.isAbsolute(script)) return null;
    await access(script, constants.R_OK);
    return {
      python: config.python,
      script,
      cacheVersion:
        typeof config.cacheVersion === "string"
          ? config.cacheVersion.slice(0, 200)
          : "1",
      timeoutMs: Number.isFinite(config.timeoutMs)
        ? Math.min(600_000, Math.max(1000, config.timeoutMs))
        : SPEECH_TIMEOUT_MS,
    };
  } catch {
    return null;
  }
}

function json(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(value));
}

function readJson(req) {
  if (
    !req.headers["content-type"]
      ?.split(";")[0]
      .trim()
      .match(/^application\/json$/i)
  )
    return Promise.reject(failure(415, "Send JSON narration data."));
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    req.resume();
    return Promise.reject(failure(413, "The narration request is too large."));
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    const cleanup = () => {
      clearTimeout(timer);
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("aborted", onAborted);
      req.removeListener("error", onAborted);
    };
    const stop = (error) => {
      cleanup();
      req.resume();
      reject(error);
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES)
        return stop(failure(413, "The narration request is too large."));
      chunks.push(chunk);
    };
    const onEnd = () => {
      cleanup();
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(failure(400, "The narration request is not valid JSON."));
      }
    };
    const onAborted = () => stop(failure(499, "The narration request ended."));
    const timer = setTimeout(
      () => stop(failure(408, "The narration request timed out.")),
      10_000,
    );
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("aborted", onAborted);
    req.on("error", onAborted);
  });
}

export function runPreviewSpeech({
  python,
  script,
  target,
  request,
  signal,
  timeoutMs = SPEECH_TIMEOUT_MS,
}) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script, target], {
      stdio: ["pipe", "ignore", "pipe"],
      shell: false,
    });
    let timedOut = false;
    let killTimer;
    const abort = () => {
      child.kill("SIGTERM");
      killTimer ??= setTimeout(() => child.kill("SIGKILL"), 1000);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      abort();
    }, timeoutMs);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    // Consume errors without logging text or remote service response bodies.
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.on("error", () => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal.removeEventListener("abort", abort);
      reject(failure(503, "The local speech helper could not start."));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(failure(499, "The narration request ended."));
      else if (timedOut)
        reject(failure(504, "The speech service took too long. Try again."));
      else if (code === 75)
        reject(
          failure(
            429,
            "Narration is being prepared. Please try again shortly.",
          ),
        );
      else if (code !== 0)
        reject(
          failure(
            502,
            "The speech service could not generate narration. Try again.",
          ),
        );
      else resolve();
    });
    child.stdin.end(
      JSON.stringify({
        text: request.text,
        language: request.language,
        profile: request.profile,
      }),
    );
  });
}

export function createPreviewSpeechMiddleware({
  root,
  configuredHost,
  synthesize = runPreviewSpeech,
}) {
  let active = 0;
  return async (req, res, next) => {
    const route = req.url?.split("?")[0];
    if (!route?.startsWith(`${PREVIEW_SPEECH_PREFIX}/`)) return next();
    if (
      !isAllowedSpeechOrigin({
        host: req.headers.host,
        origin: req.headers.origin,
        configuredHost,
      })
    )
      return json(res, 403, {
        error: "Speech preview requires the local development origin.",
      });
    if (route === `${PREVIEW_SPEECH_PREFIX}/status` && req.method === "GET")
      return json(res, 200, {
        available: Boolean(await readConfiguration(root)),
      });
    const audioKey = route.match(
      /^\/__guided-tour-speech\/audio\/([a-f0-9]{64})\.wav$/,
    )?.[1];
    if (audioKey && req.method === "GET") {
      if (!(await readConfiguration(root)))
        return json(res, 503, {
          error: "Local speech preview has not been enabled.",
        });
      try {
        const audio = await readFile(
          path.join(root, ".cache/preview-speech/audio", `${audioKey}.wav`),
        );
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(200, {
          "Content-Type": "audio/wav",
          "Content-Length": audio.length,
          "Cache-Control": "private, max-age=86400",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(audio);
      } catch {
        json(res, 404, { error: "The local narration audio is unavailable." });
      }
      return;
    }
    if (
      route !== `${PREVIEW_SPEECH_PREFIX}/synthesize` ||
      req.method !== "POST"
    )
      return json(res, 404, { error: "Speech preview route not found." });
    const controller = new AbortController();
    const closed = () => controller.abort();
    res.once("close", closed);
    let target;
    let running = false;
    try {
      const config = await readConfiguration(root);
      if (!config)
        throw failure(503, "Local speech preview has not been enabled.");
      const request = validatePreviewSpeechRequest(await readJson(req));
      if (controller.signal.aborted) return;
      const directory = path.join(root, ".cache/preview-speech/audio");
      const key = previewSpeechCacheKey(request, config.cacheVersion);
      const cachePath = path.join(directory, `${key}.wav`);
      const metadataPath = path.join(directory, `${key}.json`);
      let metadata;
      try {
        const audio = await readFile(cachePath);
        if (audio.length < 128) throw new Error("Empty audio");
        metadata = JSON.parse(await readFile(metadataPath, "utf8"));
        if (!validMetadata(metadata))
          throw new Error("Invalid cached narration timing");
      } catch {
        if (active >= MAX_CONCURRENT)
          throw failure(
            429,
            "A voice preview is already loading. Try again shortly.",
          );
        active++;
        running = true;
        await mkdir(directory, { recursive: true });
        target = path.join(directory, `${randomUUID()}.tmp.wav`);
        await synthesize({
          python: config.python,
          script: config.script,
          target,
          request,
          signal: controller.signal,
          timeoutMs: config.timeoutMs,
        });
        if (controller.signal.aborted) return;
        const audio = await readFile(target);
        if (audio.length < 128)
          throw failure(502, "The speech service returned no playable audio.");
        metadata = JSON.parse(
          await readFile(target.replace(/\.wav$/, ".json"), "utf8"),
        );
        if (!validMetadata(metadata))
          throw failure(
            502,
            "The speech service returned no narration timing.",
          );
        await rename(target, cachePath);
        await rename(target.replace(/\.wav$/, ".json"), metadataPath);
      }
      json(res, 200, {
        url: `${PREVIEW_SPEECH_PREFIX}/audio/${key}.wav`,
        captions: metadata.captions,
        durationMs: metadata.durationMs,
      });
    } catch (error) {
      if (!controller.signal.aborted)
        json(res, error.status || 500, {
          error: error.status
            ? error.message
            : "The local speech preview could not finish.",
        });
    } finally {
      res.removeListener("close", closed);
      if (running) active--;
      if (target) {
        await rm(target, { force: true }).catch(() => {});
        await rm(target.replace(/\.wav$/, ".json"), { force: true }).catch(
          () => {},
        );
      }
    }
  };
}

/** Development middleware only: no preview-server or production route exists. */
export function previewSpeechPlugin() {
  return {
    name: "connectlabs-local-speech-preview",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(
        createPreviewSpeechMiddleware({
          root: server.config.root,
          configuredHost: server.config.server.host,
        }),
      );
    },
  };
}
