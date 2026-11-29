import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { openLocalNarrationStaging } from "./lib/local-narration-staging.mjs";
import { createLocalNarrationQueue } from "./lib/local-narration-queue.mjs";
import { createDiskNarrationStorage } from "./lib/local-narration-storage.mjs";
import { createLocalNarrationService } from "./lib/local-narration-service.mjs";
import { createNarrationTranslator } from "./lib/spatial-narration-translation.mjs";
import { createLocalNarrationSpeech } from "./lib/local-narration-speech.mjs";
import {
  previewSpeechCacheKey,
  validatePreviewSpeechRequest,
} from "./lib/preview-speech.mjs";

// One actual UI click -> real loopback LocalNarrationService -> existing SQL ->
// real previously generated MP3/VTT bytes. Auth identity is explicitly a fixture.
const root = process.cwd();
const directory = resolve(root, "artifacts/guided-tour-local-narration");
const dataDirectory = resolve(
  root,
  ".cache/local-narration",
  `admin-ui-${randomUUID()}`,
);
const viteOrigin = "http://127.0.0.1:5173";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const source = JSON.parse(
  await readFile(resolve(directory, "c3-source.json"), "utf8"),
);
const original = JSON.parse(
  await readFile(resolve(directory, "c3-stop.json"), "utf8"),
);
const expected = JSON.parse(
  await readFile(resolve(directory, "c3-translations.json"), "utf8"),
);
const config = JSON.parse(
  await readFile(resolve(root, ".cache/preview-speech/config.json"), "utf8"),
);
assert.equal(expected.provider, "existing-authored-draft");
await mkdir(dataDirectory, { recursive: true });
const staging = await openLocalNarrationStaging({
  dataDir: resolve(dataDirectory, "database"),
});
const { db, tourId, stopId, owner, buildingId } = staging;
const storage = createDiskNarrationStorage({
  db,
  root: resolve(dataDirectory, "storage"),
});
let service,
  browser,
  server,
  lastPage,
  speechCalls = 0,
  translationModelCalls = 0,
  pausedAtFirstAsset = false;
const apiActions = [],
  progress = [],
  workerErrors = [],
  browserErrors = [],
  blockedRequests = [],
  storageDownloads = [];
const transportResponses = [];
const queue = createLocalNarrationQueue({
  db,
  onCancel: (id) => service?.cancelActive(id),
});
const initialVersions = (
  await db.query(
    "select id,document from public.guided_tour_versions order by id",
  )
).rows;
const translator = createNarrationTranslator({
  backend: {
    async translate() {
      translationModelCalls++;
      throw new Error(
        "Admin UI QA requires the already prepared translation cache; new inference is disabled.",
      );
    },
    close() {},
  },
});
const speech = await createLocalNarrationSpeech({
  allowUnreviewedDraftVoices: true,
});
const queueForService = {
  ...queue,
  rpc: async (action, payload) => {
    const result = await queue.rpc(action, payload);
    if (["translations", "asset"].includes(action)) {
      const job = (await queue.status(tourId, owner))[0];
      progress.push({
        action,
        status: job.status,
        completed: job.completed_units,
        total: job.total_units,
      });
      if (action === "asset" && !pausedAtFirstAsset) {
        pausedAtFirstAsset = true;
        service.pause();
      }
    }
    return result;
  },
};
const speechForService = {
  ...speech,
  synthesize: async (script, language, voice, options) => {
    const regenerateKey = `c3-authored-local-v1:${language}:${voice}`;
    const request = validatePreviewSpeechRequest({
      text: script,
      language,
      profile: voice,
    });
    request.seed = parseInt(sha(regenerateKey).slice(0, 7), 16);
    const key = previewSpeechCacheKey(
      request,
      `${config.cacheVersion}:regenerate:${regenerateKey}`,
    );
    // Fail before entering the adapter if a prepared recording is absent.
    for (const suffix of ["wav", "json", "mp3", "mp3.json"])
      await readFile(
        resolve(root, ".cache/preview-speech/audio", `${key}.${suffix}`),
      );
    speechCalls++;
    const result = await speech.synthesize(script, language, voice, {
      ...options,
      regenerateKey,
    });
    assert.equal(result.metadata.inferenceRun, false);
    return result;
  },
};
service = createLocalNarrationService({
  queue: queueForService,
  translator,
  speech: speechForService,
  storage,
  authorize: async (requestedTour, token) =>
    requestedTour === tourId && token === "isolated-owner" ? owner : null,
  workerEnabled: false,
  allowDraftVoices: true,
  onError: (error) => workerErrors.push(error.message),
});
async function ownerTransaction(fn) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      owner,
    ]);
    return fn(tx);
  });
}
async function snapshot() {
  const row = (
    await db.query(
      "select t.draft_revision,v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
      [tourId],
    )
  ).rows[0];
  const stop = row.document.resolved_stops.find((item) => item.id === stopId);
  const media = (
    await db.query(
      "select id from public.guided_tour_media where tour_id=$1 order by created_at",
      [tourId],
    )
  ).rows;
  return {
    tourId,
    stopId,
    buildingId,
    revision: row.draft_revision,
    tracks: stop.tracks,
    generationVoice: row.document.draft.stops[stopId].generationVoice || "both",
    mediaIds: media.map((item) => item.id),
  };
}
async function bodyOf(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}
server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  response.setHeader("Access-Control-Allow-Origin", viteOrigin);
  response.setHeader("Cache-Control", "no-store");
  const json = (value, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(value));
  };
  try {
    if (request.headers.authorization !== "Bearer isolated-owner")
      return json({ error: "Local fixture owner required." }, 401);
    if (url.pathname === "/snapshot") return json(await snapshot());
    if (url.pathname === "/save") {
      const value = JSON.parse((await bodyOf(request)).toString());
      assert.equal(value.script, source.source_track.narration);
      assert.ok(["female", "male", "both"].includes(value.voice));
      await ownerTransaction(async (tx) => {
        const row = (
          await tx.query(
            "select t.draft_revision,v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
            [tourId],
          )
        ).rows[0];
        const document = row.document;
        document.draft.stops[stopId].scripts["en-US"] = value.script;
        document.draft.stops[stopId].generationVoice = value.voice;
        document.resolved_stops.find((item) => item.id === stopId).tracks[
          "en-US"
        ].narration = value.script;
        const saved = (
          await tx.query(
            "select public.guided_tour_save_draft($1,$2,$3::jsonb,$4) as result",
            [
              tourId,
              row.draft_revision,
              JSON.stringify(document),
              randomUUID(),
            ],
          )
        ).rows[0].result;
        assert.equal(saved.status, "saved");
      });
      return json(await snapshot());
    }
    if (url.pathname === "/api/local-narration") {
      const body = await bodyOf(request);
      const parsed = JSON.parse(body.toString());
      apiActions.push(parsed.action);
      const actual = await service.handler(
        new Request("http://127.0.0.1/api/local-narration", {
          method: "POST",
          headers: {
            Authorization: "Bearer isolated-owner",
            Origin: viteOrigin,
            "Content-Type": "application/json",
          },
          body,
        }),
      );
      response.writeHead(actual.status, Object.fromEntries(actual.headers));
      response.end(Buffer.from(await actual.arrayBuffer()));
      return;
    }
    if (url.pathname === "/rpc/guided_tour_list_media") {
      const value = JSON.parse((await bodyOf(request)).toString());
      assert.equal(value.p_tour_id, tourId);
      const rows = await ownerTransaction(
        async (tx) =>
          (
            await tx.query(
              "select public.guided_tour_list_media($1) as result",
              [tourId],
            )
          ).rows[0].result,
      );
      return json(rows);
    }
    if (url.pathname.startsWith("/storage/")) {
      const rest = decodeURIComponent(url.pathname.slice("/storage/".length));
      const slash = rest.indexOf("/"),
        bucket = rest.slice(0, slash),
        path = rest.slice(slash + 1);
      const allowed = await ownerTransaction(
        async (tx) =>
          (
            await tx.query(
              "select id from storage.objects where bucket_id=$1 and name=$2",
              [bucket, path],
            )
          ).rows.length > 0,
      );
      if (!allowed)
        return json(
          { error: "Stored file unavailable to fixture owner." },
          403,
        );
      const bytes = await storage.read(bucket, path);
      storageDownloads.push({ bucket, path, bytes: bytes.length });
      response.writeHead(200, {
        "Content-Type": path.endsWith(".mp3")
          ? "audio/mpeg"
          : path.endsWith(".vtt")
            ? "text/vtt"
            : "application/json",
      });
      response.end(bytes);
      return;
    }
    return json({ error: "Unsupported local QA endpoint." }, 404);
  } catch (error) {
    json({ error: error.message }, 422);
  }
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const origin = `http://127.0.0.1:${server.address().port}`;
const html =
  '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>C-3 actual local admin QA</title><style>body{font-family:system-ui,sans-serif;margin:0;padding:16px;background:#f6f5f1;color:#26332e}main{max-width:720px;margin:auto}label{display:grid;gap:6px}textarea,select,input,button{font:inherit;box-sizing:border-box;max-width:100%}button{padding:9px 12px;border-radius:7px;border:1px solid #b6c2bd;background:#f8fcfa}button:disabled{opacity:.55}textarea{width:100%;padding:10px}h1{font-size:1.35rem}p{line-height:1.45}output{font-weight:700}</style><div id="root"></div><script type="module">import RefreshRuntime from "/@react-refresh";RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script>';
async function open(context) {
  await context.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (
      url.origin === viteOrigin &&
      url.pathname === "/__local-narration-admin"
    )
      return route.fulfill({ contentType: "text/html", body: html });
    let target;
    if (url.pathname === "/__local-narration-admin/snapshot")
      target = "/snapshot";
    else if (url.pathname === "/__local-narration-admin/save") target = "/save";
    else if (
      url.pathname.endsWith("/functions/v1/guided-tour-generation") ||
      url.pathname === "/api/local-narration"
    )
      target = "/api/local-narration";
    else if (url.pathname === "/rest/v1/rpc/guided_tour_list_media")
      target = "/rpc/guided_tour_list_media";
    else if (url.pathname.startsWith("/storage/v1/object/"))
      target =
        "/storage/" +
        url.pathname
          .split("/storage/v1/object/")[1]
          .replace(/^(authenticated|public)\//, "");
    if (target) {
      const result = await fetch(origin + target, {
        method: request.method(),
        headers: {
          Authorization: "Bearer isolated-owner",
          "Content-Type": "application/json",
        },
        ...(!["GET", "HEAD"].includes(request.method())
          ? { body: request.postData() || "{}" }
          : {}),
      });
      transportResponses.push({ target, status: result.status });
      return route.fulfill({
        status: result.status,
        headers: Object.fromEntries(result.headers),
        body: Buffer.from(await result.arrayBuffer()),
      });
    }
    if (url.origin === viteOrigin || ["blob:", "data:"].includes(url.protocol))
      return route.continue();
    blockedRequests.push(url.origin + url.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  lastPage = page;
  page.on("pageerror", (error) => browserErrors.push(error.message));
  await page.goto(viteOrigin + "/__local-narration-admin");
  await page.evaluate(async () => {
    const module = "/tests/fixtures/local-narration-admin-harness.tsx";
    (await import(module)).mountLocalNarrationAdminHarness();
  });
  await page
    .getByRole("textbox", { name: "English narration script", exact: true })
    .waitFor();
  return page;
}
async function reload(page) {
  await page.reload();
  await page.evaluate(async () => {
    const module = "/tests/fixtures/local-narration-admin-harness.tsx";
    (await import(module)).mountLocalNarrationAdminHarness();
  });
  await page
    .getByRole("textbox", { name: "English narration script", exact: true })
    .waitFor();
}
async function waitFor(predicate, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((ready) => setTimeout(ready, 100));
  }
  throw new Error("Timed out waiting for actual local SQL progress.");
}
const report = {
  startedAt: new Date().toISOString(),
  scope:
    "Actual narration components -> real loopback LocalNarrationService -> fresh isolated existing SQL/RLS -> real cached Chatterbox MP3/WebVTT FileStorage. HTTP browser transport is rerouted locally; owner identity is fixture-only, not a hosted owner session. No synthetic translations/audio or mocked SQL/API result data are supplied.",
  tourId,
  stopId,
  dataDirectory,
  checks: [],
  progress,
  browserErrors,
  workerErrors,
  blockedRequests,
  transportResponses,
  passed: false,
  productionWrites: 0,
  paidApiRequests: 0,
};
try {
  const initial = await snapshot();
  assert.deepEqual(Object.keys(initial.tracks), ["en-US"]);
  assert.equal(initial.mediaIds.length, 0);
  assert.equal((await queue.status(tourId, owner)).length, 0);
  report.initial = { scripts: 1, media: 0, jobs: 0 };
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1000 },
  });
  let page = await open(context);
  await page
    .getByRole("textbox", { name: "English narration script", exact: true })
    .fill(source.source_track.narration + " ");
  await page
    .getByRole("textbox", { name: "English narration script", exact: true })
    .fill(source.source_track.narration);
  await page
    .getByRole("combobox", { name: "Generated voices", exact: true })
    .selectOption("male");
  await page
    .getByRole("combobox", { name: "Generated voices", exact: true })
    .selectOption("both");
  await page
    .getByRole("button", { name: "Save English script and voice", exact: true })
    .click();
  await waitFor(async () => (await snapshot()).generationVoice === "both");
  const generate = page.getByRole("button", {
    name: "Translate & Generate All Languages",
    exact: true,
  });
  await generate.waitFor();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll("button")].find(
        (button) => button.textContent === "Translate & Generate All Languages",
      )?.disabled,
  );
  await generate.click();
  await page.getByText("Waiting for local worker", { exact: true }).waitFor();
  const queued = (await queue.status(tourId, owner))[0];
  assert.equal(queued.status, "queued");
  assert.equal(queued.total_units, 15);
  await reload(page);
  await page.getByText("Waiting for local worker", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("textbox", { name: "English narration script", exact: true })
      .inputValue(),
    source.source_track.narration,
  );
  report.checks.push(
    "One saved original English script and Both selection create exactly one durable fifteen-unit job while the worker is offline; reload retains the same queued job/settings.",
  );
  service.resume();
  await waitFor(
    async () => (await queue.status(tourId, owner))[0]?.completed_units === 2,
  );
  await page
    .getByText("2 of 15 steps saved", { exact: true })
    .waitFor({ timeout: 15_000 });
  await reload(page);
  await page.getByText("2 of 15 steps saved", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("Saved language count").textContent(),
    "7",
  );
  assert.equal(
    await page.getByLabel("Saved recording count").textContent(),
    "1",
  );
  const review = page.getByRole("region", {
    name: "Permanent narration approval",
  });
  assert.equal(
    await review
      .getByRole("combobox", { name: "Language", exact: true })
      .locator("option")
      .count(),
    7,
  );
  await review
    .getByRole("button", { name: "Listen to uploaded audio", exact: true })
    .click();
  await page.locator("audio").evaluate((audio) => {
    audio.playbackRate = 4;
    return audio.play();
  });
  await page.waitForFunction(
    () => document.querySelector("audio")?.ended,
    null,
    { timeout: 10_000 },
  );
  await review
    .getByRole("checkbox", { name: /I reviewed the usage rights/ })
    .check();
  await review
    .getByRole("checkbox", { name: /I reviewed this script, translation/ })
    .check();
  assert.equal(
    await review
      .getByRole("button", { name: "Approve narration", exact: true })
      .isDisabled(),
    true,
  );
  report.checks.push(
    "Background processing saves seven genuine authored/cache-reused translations and the first real MP3/WebVTT. A controlled checkpoint pause and browser reload retain 2/15 progress; actual private-file playback works and commercial-rights approval remains blocked after listening.",
  );
  service.resume();
  await waitFor(
    async () => (await queue.status(tourId, owner))[0]?.status === "completed",
    60_000,
  );
  await page
    .getByText("15 of 15 steps saved", { exact: true })
    .waitFor({ timeout: 15_000 });
  await page.getByText("Ready for review", { exact: true }).waitFor();
  await waitFor(
    async () =>
      (await page.getByLabel("Saved recording count").textContent()) === "14",
  );
  assert.equal(apiActions.filter((action) => action === "enqueue").length, 1);
  assert.equal(speechCalls, 14);
  assert.equal(speech.status().modelLoads, 0);
  assert.equal(translationModelCalls, 0);
  const media = (
    await db.query(
      "select * from public.guided_tour_media where tour_id=$1 order by language_code,voice_profile",
      [tourId],
    )
  ).rows;
  const translations = (
    await db.query(
      "select tr.* from public.guided_tour_translations tr join public.guided_tour_stops s on s.id=tr.stop_id join public.guided_tours t on t.draft_version_id=s.version_id where t.id=$1",
      [tourId],
    )
  ).rows;
  assert.equal(media.length, 14);
  assert.equal(translations.length, 7);
  for (const translation of translations)
    assert.equal(
      translation.narration_script,
      expected.tracks[translation.language_code].narration,
    );
  for (const asset of media) {
    assert.equal(
      asset.checksum,
      sha(await storage.read(asset.storage_bucket, asset.storage_path)),
    );
    assert.match(
      (
        await storage.read(
          asset.storage_bucket,
          asset.license.captions_storage_path,
        )
      ).toString(),
      /^WEBVTT/,
    );
    assert.equal(asset.license.status, "review_required");
    assert.equal(
      asset.checksum,
      sha(
        await readFile(
          resolve(
            directory,
            "samples",
            asset.language_code,
            `${asset.voice_profile}.mp3`,
          ),
        ),
      ),
    );
  }
  const finalDocument = (
    await db.query(
      "select v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
      [tourId],
    )
  ).rows[0].document;
  assert.deepEqual(
    finalDocument.resolved_stops[0].viewpoint,
    original.viewpoint,
  );
  assert.deepEqual(
    finalDocument.resolved_stops[0].cameraSequence,
    original.cameraSequence,
  );
  for (const version of initialVersions)
    assert.deepEqual(
      (
        await db.query(
          "select document from public.guided_tour_versions where id=$1",
          [version.id],
        )
      ).rows[0].document,
      version.document,
    );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.guided_tour_reviews",
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select published_version_id from public.guided_tours where id=$1",
        [tourId],
      )
    ).rows[0].published_version_id,
    null,
  );
  await page.screenshot({
    path: resolve(directory, "c3-admin-real-pipeline-desktop.png"),
    fullPage: true,
  });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const secondPage = await open(mobile);
  await secondPage.getByText("15 of 15 steps saved", { exact: true }).waitFor();
  assert.equal(
    await secondPage.getByLabel("Saved recording count").textContent(),
    "14",
  );
  assert.equal(
    await secondPage
      .getByRole("combobox", { name: "Generated voices", exact: true })
      .inputValue(),
    "both",
  );
  assert.equal(
    await secondPage
      .getByRole("textbox", { name: "English narration script", exact: true })
      .inputValue(),
    source.source_track.narration,
  );
  const secondReview = secondPage.getByRole("region", {
    name: "Permanent narration approval",
  });
  await secondReview
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("ja-JP");
  await secondReview
    .getByRole("combobox", { name: "Voice", exact: true })
    .selectOption("male");
  await secondReview
    .getByRole("button", { name: "Listen to uploaded audio", exact: true })
    .click();
  await secondPage.locator("audio").evaluate((audio) => {
    audio.playbackRate = 4;
    return audio.play();
  });
  await secondPage.waitForFunction(
    () => document.querySelector("audio")?.ended,
    null,
    { timeout: 10_000 },
  );
  assert.equal(await secondPage.locator("audio").count(), 1);
  assert.equal(
    await secondPage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await secondReview.screenshot({
    path: resolve(directory, "c3-admin-real-pipeline-mobile.png"),
  });
  assert.equal(speechCalls, 14);
  report.checks.push(
    "The single enqueue completes all fifteen real queue units and automatically stores fourteen MP3s plus fourteen WebVTT files and JSON captions. A fresh mobile browser reads the same scripts/settings/progress and plays selected Japanese male audio without another synthesis call.",
  );
  report.checks.push(
    "Original C-3 viewpoints/camera sequence and previous version documents remain unchanged; no narration approval or tour publication occurs.",
  );
  report.completedAt = new Date().toISOString();
  report.passed = true;
  Object.assign(report, {
    enqueueClicks: 1,
    jobs: (await queue.status(tourId, owner)).length,
    translationRows: translations.length,
    mediaRows: media.length,
    rawVttFiles: 14,
    jsonCaptionFiles: 14,
    speechAdapterCalls: speechCalls,
    speechModelLoads: speech.status().modelLoads,
    allStoredAudioMatchesReviewSamples: true,
    translationModelCalls,
    translationStatus: translator.status(),
    workerPausedAtCompletedUnits: 2,
    browserContexts: 2,
    manualUploadActions: 0,
    approvedReviews: 0,
    publishedTours: 0,
    storageDownloads,
    recordings: media.map((asset) => ({
      language: asset.language_code,
      voice: asset.voice_profile,
      checksum: asset.checksum,
      bytes: asset.byte_length,
      durationMs: asset.duration_ms,
      storagePath: asset.storage_path,
      vttPath: asset.license.captions_storage_path,
    })),
  });
  assert.equal(workerErrors.length, 0);
  assert.equal(browserErrors.length, 0);
  assert.equal(blockedRequests.length, 0);
  console.log(
    JSON.stringify({
      passed: true,
      enqueueClicks: 1,
      translationRows: 7,
      mediaRows: 14,
      speechAdapterCalls: speechCalls,
      speechModelLoads: 0,
      translationModelCalls: 0,
      browserContexts: 2,
      progress: progress.map((item) => item.completed),
    }),
  );
} catch (error) {
  report.error = error.message;
  report.passed = false;
  report.pageTextAtFailure = await lastPage
    ?.locator("body")
    .innerText()
    .catch(() => "Unavailable");
  console.error(error.stack);
  process.exitCode = 1;
} finally {
  await writeFile(
    resolve(directory, "c3-admin-real-pipeline-qa.json"),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  await service.close();
  await new Promise((closed) => server.close(closed));
  await db.close();
}
