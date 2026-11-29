import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { productionSupabase } from "./lib/production-supabase.mjs";
import {
  captionsToWebVtt,
  stockProfilePermitsGeneration,
} from "./lib/local-narration-speech.mjs";
import {
  verifyAudio,
  verifyTimedCaptions,
} from "../supabase/functions/_shared/guided-tour-media-core.ts";

if (process.argv.includes("--help")) {
  console.log(
    "node scripts/verify-automatic-narration-production.mjs [--browser] [--after 2026-11-27T18:32:00Z]\nRead-only verification of existing C-3, paintaing and R705 saved English female narration. Downloads review copies and checks private Storage, exact scripts, captions, rights, pending approval, unchanged drafts, and worker heartbeat/gate. --after requires every selected media record to have been created after that ISO timestamp, so historical uploads cannot satisfy a fresh generation check. --browser plays downloaded real production bytes locally; it does not simulate an administrator session or certify deployed viewer playback.",
  );
  process.exit(0);
}
const afterArgument =
  process.argv
    .find((value) => value.startsWith("--after="))
    ?.slice("--after=".length) ??
  (process.argv.includes("--after")
    ? process.argv[process.argv.indexOf("--after") + 1]
    : undefined);
const afterTimestamp =
  afterArgument === undefined ? null : Date.parse(afterArgument);
assert.ok(
  !process.argv.includes("--after") || afterArgument !== undefined,
  "--after requires a valid ISO date and time.",
);
assert.ok(
  afterArgument === undefined ||
    (/^\d{4}-\d{2}-\d{2}T/.test(afterArgument) &&
      Number.isFinite(afterTimestamp)),
  "--after requires a valid ISO date and time.",
);
const root = process.cwd();
const directory = path.join(root, "artifacts/guided-tour-autospeech");
const environmentFile = path.join(
  root,
  ".cache/local-narration/production.env",
);
const environmentStat = await stat(environmentFile);
assert.equal(
  environmentStat.mode & 0o077,
  0,
  "Worker credentials must remain owner-only (mode 600).",
);
process.loadEnvFile(environmentFile);
assert.equal(
  process.env.SUPABASE_URL,
  "https://mrlljcfrybwwhdcbouqr.supabase.co",
  "Unexpected production project.",
);
const sourceBytes = await readFile(
  path.join(directory, "source-snapshot.json"),
);
const baseline = JSON.parse(sourceBytes.toString("utf8"));
assert.ok(
  Array.isArray(baseline),
  "A saved read-only source snapshot is required.",
);
const tourId = "3fbdff56-d7fc-4324-a69c-03b4562c2be5";
const sha = (value) => createHash("sha256").update(value).digest("hex");
// PostgreSQL jsonb orders object keys by UTF-8 byte length, then byte value.
// Its text representation is the existing database's caption-hash input.
const jsonbText = (value) =>
  Array.isArray(value)
    ? `[${value.map(jsonbText).join(", ")}]`
    : value !== null && typeof value === "object"
      ? `{${Object.keys(value)
          .sort(
            (a, b) =>
              Buffer.byteLength(a) - Buffer.byteLength(b) ||
              Buffer.compare(Buffer.from(a), Buffer.from(b)),
          )
          .map((key) => `${JSON.stringify(key)}: ${jsonbText(value[key])}`)
          .join(", ")}}`
      : JSON.stringify(value);
const contentHash = (track) =>
  sha(
    `[${[track.title, track.description, track.narration, track.audioDescription].map((value) => JSON.stringify(value || "")).join(", ")}]`,
  );
// The read-only baseline deliberately omits large thumbnail data URLs. Its
// authoritative document_sha256 still covers them; compare all authored fields
// directly after applying that same single-field redaction to both documents.
const authoredDocument = (document) =>
  JSON.parse(
    JSON.stringify(document, (key, value) =>
      key === "thumbnailDataUrl" ? undefined : value,
    ),
  );
const report = {
  checkedAt: new Date().toISOString(),
  projectId: "mrlljcfrybwwhdcbouqr",
  tourId,
  scope:
    "Read-only hosted database and private Storage verification; real generated audio downloads. Human listening, approval and publication are separate.",
  sourceSnapshotSha256: sha(sourceBytes),
  mediaCreatedAfter:
    afterTimestamp === null ? null : new Date(afterTimestamp).toISOString(),
  productionWrites: 0,
  generationInvocations: 0,
  approvalActions: 0,
  publicationActions: 0,
  checks: [],
  recordings: [],
};
const check = async (name, fn) => {
  try {
    const details = await fn();
    report.checks.push({ name, passed: true, ...details });
    return details;
  } catch (error) {
    // Our assertions describe the failed invariant without serializing SDK
    // request objects, environment values, tokens, or response bodies.
    const message =
      error instanceof assert.AssertionError
        ? error.message.split("\n")[0]
        : "The read-only production request could not be completed.";
    report.checks.push({ name, passed: false, error: message });
    return null;
  }
};
const admin = await productionSupabase();
const unwrap = (result, message) => {
  assert.ok(!result.error && result.data, message);
  return result.data;
};
const readTours = async () =>
  unwrap(
    await admin
      .from("guided_tours")
      .select(
        "id,title,building_id,draft_revision,draft_version_id,published_version_id",
      )
      .in(
        "id",
        baseline.map((tour) => tour.id),
      ),
    "Existing saved tours are unavailable.",
  );
const readVersions = async (tours) =>
  unwrap(
    await admin
      .from("guided_tour_versions")
      .select("id,tour_id,document,document_sha256")
      .in(
        "id",
        tours.map((tour) => tour.draft_version_id),
      ),
    "Existing draft versions are unavailable.",
  );
const compareDrafts = async () => {
  const tours = await readTours(),
    versions = await readVersions(tours);
  for (const before of baseline) {
    const current = tours.find((tour) => tour.id === before.id);
    assert.ok(current, "A pre-existing tour is missing.");
    assert.equal(
      current.draft_revision,
      before.draft_revision,
      "The saved draft revision changed during generation verification.",
    );
    assert.equal(
      current.draft_version_id,
      before.draft_version_id,
      "The saved draft version changed during generation verification.",
    );
    const version = versions.find(
      (value) => value.id === current.draft_version_id,
    );
    assert.ok(version, "The current draft version is missing.");
    assert.equal(
      version.document_sha256,
      before.version.document_sha256,
      "The saved document fingerprint changed.",
    );
    assert.deepEqual(
      authoredDocument(version.document),
      authoredDocument(before.version.document),
      "The saved scripts, stop order, viewpoints or camera configuration changed.",
    );
  }
  return { tours, versions };
};
const state = await check(
  "All pre-existing saved draft fingerprints are preserved",
  async () => {
    const value = await compareDrafts();
    const current = value.tours.find((tour) => tour.id === tourId);
    assert.equal(
      current.published_version_id,
      null,
      "The QA tour must remain unpublished pending administrator review.",
    );
    return value;
  },
);
// Keep full documents in the existing baseline artifact, not repeated in report.
if (report.checks[0].passed) {
  report.checks[0] = {
    name: report.checks[0].name,
    passed: true,
    preservedTours: state.tours.map((tour) => ({
      id: tour.id,
      draftRevision: tour.draft_revision,
      draftVersionId: tour.draft_version_id,
    })),
  };
}
await check("Existing narration buckets remain private", async () => {
  for (const bucket of ["guided-tour-drafts", "guided-tour-published"]) {
    const value = unwrap(
      await admin.storage.getBucket(bucket),
      "The existing narration bucket is unavailable.",
    );
    assert.equal(value.public, false, "A narration bucket became public.");
  }
  return {
    buckets: ["guided-tour-drafts", "guided-tour-published"],
    private: true,
  };
});
await check(
  "Real Chatterbox worker heartbeat is fresh and online",
  async () => {
    const file = unwrap(
      await admin.storage
        .from("guided-tour-drafts")
        .download("_workers/local-narration.json"),
      "No worker heartbeat is stored.",
    );
    assert.ok(file.size < 4096, "Worker heartbeat is unexpectedly large.");
    const value = JSON.parse(await file.text());
    const ageMs = Date.now() - Date.parse(value.lastSeenAt);
    assert.equal(
      value.provider,
      "local-chatterbox",
      "Unexpected worker provider.",
    );
    assert.ok(
      value.online === true && ageMs >= -5000 && ageMs < 45000,
      "The Chatterbox worker is offline or its heartbeat is stale.",
    );
    return {
      online: true,
      lastSeenAt: value.lastSeenAt,
      heartbeatAgeMs: ageMs,
      provider: value.provider,
    };
  },
);
await check(
  "Authenticated worker gate enables only the local Chatterbox provider",
  async () => {
    assert.ok(
      process.env.GUIDED_TOUR_WORKER_SECRET?.length >= 32,
      "Worker control secret is unavailable.",
    );
    const response = await fetch(
      `${process.env.SUPABASE_URL}/functions/v1/guided-tour-generation-worker`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-guided-tour-worker": process.env.GUIDED_TOUR_WORKER_SECRET,
        },
        body: JSON.stringify({ action: "worker-gate" }),
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      },
    );
    assert.equal(
      response.status,
      200,
      "Worker Edge Function connectivity failed.",
    );
    const value = await response.json();
    assert.equal(
      value.enabled,
      true,
      "The production local generation gate is disabled.",
    );
    assert.equal(
      value.provider,
      "local-chatterbox",
      "The production worker selected an unexpected provider.",
    );
    return { enabled: true, provider: value.provider };
  },
);

const download = async (bucket, objectPath, label) => {
  const file = unwrap(
    await admin.storage.from(bucket).download(objectPath),
    `${label} is missing from private production Storage.`,
  );
  return new Uint8Array(await file.arrayBuffer());
};
const stored = [];
for (const title of ["C-3", "paintaing", "R705"]) {
  await check(
    `${title}: saved English female MP3 and matching captions`,
    async () => {
      assert.ok(state, "The current saved draft could not be verified.");
      const tour = state.tours.find((value) => value.id === tourId);
      const document = state.versions.find(
        (value) => value.id === tour.draft_version_id,
      ).document;
      const stop = document.resolved_stops.find(
        (value) => value.tracks?.["en-US"]?.title === title,
      );
      assert.ok(stop, `The saved ${title} stop is missing.`);
      const track = stop.tracks["en-US"],
        scriptSha256 = sha(track.narration);
      const media = unwrap(
        await admin
          .from("guided_tour_media")
          .select("*")
          .eq("tour_id", tourId)
          .eq("stable_stop_id", stop.id)
          .eq("language_code", "en-US")
          .eq("voice_profile", "female")
          .eq("provider", "local-chatterbox")
          .eq("script_sha256", scriptSha256)
          .is("revoked_at", null)
          .order("created_at", { ascending: false }),
        "Saved narration media could not be read.",
      );
      const asset = media.find(
        (value) =>
          value.approval_status !== "rejected" &&
          value.content_sha256 === contentHash(track),
      );
      assert.ok(
        asset,
        `No generated ${title} recording matches the current saved description yet.`,
      );
      assert.ok(
        Number.isFinite(Date.parse(asset.created_at)),
        "The generated recording creation timestamp is missing.",
      );
      if (afterTimestamp !== null)
        assert.ok(
          Date.parse(asset.created_at) > afterTimestamp,
          `${title} has no fresh generation after ${new Date(afterTimestamp).toISOString()} yet; historical matching audio cannot satisfy this check.`,
        );
      assert.equal(
        asset.approval_status,
        "draft",
        "Administrator approval must remain pending until actual listening review.",
      );
      assert.equal(
        asset.approved_by,
        null,
        "No administrator approval should be invented.",
      );
      assert.equal(
        asset.approved_at,
        null,
        "No listening approval timestamp should be invented.",
      );
      assert.equal(
        asset.media_type,
        "audio/mpeg",
        "The generated recording must be an MP3.",
      );
      assert.equal(asset.storage_bucket, "guided-tour-drafts");
      assert.equal(
        asset.license.status,
        "permitted",
        "Commercial voice permission is missing.",
      );
      const reference = asset.license.reference;
      assert.equal(
        reference?.id,
        "flite-cmu-us-slt-stock-v1",
        "Unexpected female reference profile.",
      );
      assert.ok(
        stockProfilePermitsGeneration(
          {
            kind: reference.kind,
            referenceSha256: reference.sha256,
            provenance: reference,
          },
          reference.sha256,
        ),
        "Stock voice provenance failed commercial-use verification.",
      );
      assert.ok(
        asset.file_verified_at && asset.playback_validated_at,
        "The worker has not completed file/playback verification yet.",
      );
      assert.equal(
        asset.published_storage_bucket,
        "guided-tour-published",
        "The immutable verified playback copy is missing.",
      );
      assert.ok(
        asset.published_storage_path,
        "The immutable playback path is missing.",
      );
      assert.equal(
        asset.captions_sha256,
        sha(jsonbText(asset.captions)),
        "Saved caption checksum differs from the registered captions.",
      );
      const audio = await download(
        asset.storage_bucket,
        asset.storage_path,
        `${title} MP3`,
      );
      const measured = verifyAudio(audio, "audio/mpeg");
      assert.equal(
        sha(audio),
        asset.checksum,
        "Downloaded MP3 checksum differs from registered media.",
      );
      assert.equal(
        audio.byteLength,
        Number(asset.byte_length),
        "Downloaded MP3 byte length differs from verified media.",
      );
      assert.equal(
        measured.durationMs,
        asset.duration_ms,
        "Measured MP3 duration differs from saved duration.",
      );
      assert.ok(
        verifyTimedCaptions(asset.captions, measured.durationMs),
        "Captions lie outside the measured MP3 timeline.",
      );
      assert.equal(
        asset.captions
          .map((cue) => cue.text)
          .join("")
          .replace(/\s/gu, ""),
        track.narration.replace(/\s/gu, ""),
        "Caption text does not match the saved narration.",
      );
      const vttPath = asset.license.captions_storage_path;
      const jsonPath = asset.license.captions_json_storage_path;
      assert.ok(
        vttPath?.endsWith(".vtt") && jsonPath?.endsWith(".captions.json"),
        "Both caption storage paths must be saved automatically.",
      );
      const vtt = await download(
        asset.storage_bucket,
        vttPath,
        `${title} WebVTT`,
      );
      const captionsJson = await download(
        asset.storage_bucket,
        jsonPath,
        `${title} caption JSON`,
      );
      assert.equal(
        new TextDecoder().decode(vtt),
        captionsToWebVtt(asset.captions),
        "Stored WebVTT differs from registered measured captions.",
      );
      assert.deepEqual(
        JSON.parse(new TextDecoder().decode(captionsJson)),
        asset.captions,
        "Stored caption JSON differs from registered measured captions.",
      );
      const playback = await download(
        asset.published_storage_bucket,
        asset.published_storage_path,
        `${title} immutable playback MP3`,
      );
      assert.equal(
        sha(playback),
        asset.checksum,
        "Immutable playback bytes differ from verified draft MP3.",
      );
      const materializedStop = unwrap(
        await admin
          .from("guided_tour_stops")
          .select("id")
          .eq("version_id", tour.draft_version_id)
          .eq("stable_stop_id", stop.id)
          .single(),
        "The saved materialized stop is unavailable.",
      );
      const translation = unwrap(
        await admin
          .from("guided_tour_translations")
          .select("script_sha256,content_revision,narration_script")
          .eq("stop_id", materializedStop.id)
          .eq("language_code", "en-US")
          .single(),
        "The saved script version is unavailable.",
      );
      assert.equal(
        translation.script_sha256,
        scriptSha256,
        "The materialized script hash differs from the current saved description.",
      );
      assert.equal(
        translation.narration_script,
        track.narration,
        "The materialized script text differs from the current saved description.",
      );
      assert.equal(
        Number(translation.content_revision),
        Number(tour.draft_revision),
        "The materialized script version differs from the saved revision.",
      );
      const slug = title === "C-3" ? "c-3" : title.toLowerCase();
      const local = path.join(directory, "recordings", slug);
      await mkdir(local, { recursive: true });
      await writeFile(path.join(local, "female.mp3"), audio);
      await writeFile(path.join(local, "female.vtt"), vtt);
      await writeFile(path.join(local, "female.captions.json"), captionsJson);
      const result = {
        title,
        stopId: stop.id,
        assetId: asset.id,
        createdAt: asset.created_at,
        generationJobId: asset.storage_path.split("/")[2],
        language: "en-US",
        voice: "female",
        provider: asset.provider,
        scriptSha256,
        contentSha256: asset.content_sha256,
        captionSha256: asset.captions_sha256,
        scriptVersion: {
          draftVersionId: tour.draft_version_id,
          draftRevision: tour.draft_revision,
          contentRevision: translation.content_revision,
        },
        durationMs: measured.durationMs,
        bytes: audio.byteLength,
        checksum: asset.checksum,
        captionCues: asset.captions.length,
        licenseStatus: asset.license.status,
        referenceId: reference.id,
        approvalStatus: asset.approval_status,
        administratorListeningApproved: false,
        storage: {
          bucket: asset.storage_bucket,
          audioPath: asset.storage_path,
          vttPath,
          jsonPath,
          playbackBucket: asset.published_storage_bucket,
          playbackPath: asset.published_storage_path,
        },
        downloads: {
          mp3: path.relative(root, path.join(local, "female.mp3")),
          webvttSha256: sha(vtt),
          captionJsonSha256: sha(captionsJson),
        },
      };
      await writeFile(
        path.join(local, "verification.json"),
        JSON.stringify(result, null, 2) + "\n",
      );
      report.recordings.push(result);
      stored.push({
        title,
        audio,
        captions: asset.captions,
        durationMs: measured.durationMs,
      });
      return {
        assetId: asset.id,
        createdAt: asset.created_at,
        durationMs: measured.durationMs,
        bytes: audio.byteLength,
        scriptSha256,
        captions: asset.captions.length,
        approvalStatus: asset.approval_status,
      };
    },
  );
}
if (process.argv.includes("--browser"))
  await check(
    "Chrome decodes and plays downloaded real production MP3s",
    async () => {
      assert.equal(
        stored.length,
        3,
        "All three production recordings must verify before browser playback.",
      );
      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch({
        channel: "chrome",
        headless: true,
      });
      const results = [];
      try {
        const page = await browser.newPage();
        await page.setContent(
          '<audio controls></audio><button type="button">Play downloaded recording</button>',
        );
        for (const item of stored) {
          const base64 = Buffer.from(item.audio).toString("base64");
          const decoded = await page.evaluate(
            async ({ base64, captions }) => {
              const bytes = Uint8Array.from(atob(base64), (value) =>
                value.charCodeAt(0),
              );
              const context = new AudioContext();
              try {
                const buffer = await context.decodeAudioData(bytes.buffer);
                const durationMs = Math.round(buffer.duration * 1000);
                let peak = 0;
                for (const sample of buffer.getChannelData(0)) {
                  if (!Number.isFinite(sample))
                    throw new Error("Nonfinite decoded sample.");
                  peak = Math.max(peak, Math.abs(sample));
                }
                const audio = document.querySelector("audio");
                audio.src = `data:audio/mpeg;base64,${base64}`;
                document.querySelector("button").onclick = () => audio.play();
                return {
                  durationMs,
                  peak,
                  channels: buffer.numberOfChannels,
                  captionsWithinDecodedAudio: captions.every(
                    (cue) => cue.endMs <= durationMs + 2,
                  ),
                };
              } finally {
                await context.close();
              }
            },
            { base64, captions: item.captions },
          );
          assert.ok(
            decoded.peak > 0.001 && decoded.captionsWithinDecodedAudio,
            "Chrome decoded invalid/silent audio or out-of-bounds captions.",
          );
          assert.ok(
            Math.abs(decoded.durationMs - item.durationMs) < 150,
            "Chrome duration differs materially from verified MP3 metadata.",
          );
          await page
            .getByRole("button", { name: "Play downloaded recording" })
            .click();
          await page.waitForFunction(
            () => {
              const audio = document.querySelector("audio");
              return audio && !audio.paused && audio.currentTime > 0.25;
            },
            undefined,
            { timeout: 10000 },
          );
          const playback = await page.evaluate(() => {
            const audio = document.querySelector("audio");
            const state = {
              currentTime: audio.currentTime,
              paused: audio.paused,
              readyState: audio.readyState,
            };
            audio.pause();
            return state;
          });
          results.push({ title: item.title, ...decoded, playback });
        }
        return {
          source: "Actual private production Storage downloads",
          playbackTransport:
            "Local data URLs; no simulated owner session or deployed viewer claim",
          browser: await browser.version(),
          results,
        };
      } finally {
        await browser.close();
      }
    },
  );
await check(
  "Draft fingerprints and unpublished state remain unchanged after verification",
  async () => {
    const { tours } = await compareDrafts();
    assert.equal(
      tours.find((tour) => tour.id === tourId).published_version_id,
      null,
      "The tour must remain unpublished pending administrator review.",
    );
    const reviews = unwrap(
      await admin
        .from("guided_tour_reviews")
        .select("id,approved")
        .eq("tour_id", tourId),
      "Narration review state could not be read.",
    );
    assert.equal(
      reviews.filter((review) => review.approved).length,
      0,
      "No listening approval should be fabricated by generation.",
    );
    return { published: false, approvedReviews: 0, sourceUnchanged: true };
  },
);
report.summary = {
  passed: report.checks.filter((value) => value.passed).length,
  failed: report.checks.filter((value) => !value.passed).length,
  verifiedRecordings: report.recordings.length,
};
report.complete = report.summary.failed === 0 && report.recordings.length === 3;
await mkdir(directory, { recursive: true });
const output = path.join(directory, "production-audio-verification.json");
await writeFile(output, JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      report: path.relative(root, output),
      complete: report.complete,
      ...report.summary,
      failures: report.checks
        .filter((value) => !value.passed)
        .map(({ name, error }) => ({ name, error })),
    },
    null,
    2,
  ),
);
if (!report.complete) process.exitCode = 1;
