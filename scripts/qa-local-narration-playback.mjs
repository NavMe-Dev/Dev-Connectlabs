import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { createHash } from "node:crypto";
import { chromium } from "@playwright/test";

// Real stored C-3 recordings, real Chrome media decoding and the actual visitor
// narrator. This runner has no remote-origin, provider or credential option.
const root = process.cwd();
const directory = resolve(root, "artifacts/guided-tour-local-narration");
const samples = resolve(directory, "samples");
const output = resolve(directory, "c3-browser-playback-qa.json");
const languages = ["en-US", "es-US", "fr-FR", "ar", "zh-CN", "ja-JP", "pt-BR"];
const source = await readFile(
  resolve(root, "src/lib/recorded-tour-narrator.ts"),
  "utf8",
);
const visitorModule = stripTypeScriptTypes(source, { mode: "strip" });
const records = [];
for (let index = 0; index < languages.length; index++) {
  // Change one selector at a time; every transition requests only its new choice.
  const voices = index % 2 ? ["male", "female"] : ["female", "male"];
  for (const voice of voices) {
    const language = languages[index];
    const metadata = JSON.parse(
      await readFile(resolve(samples, language, `${voice}.json`), "utf8"),
    );
    const bytes = await readFile(resolve(samples, language, `${voice}.mp3`));
    records.push({
      language,
      voice,
      metadata,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
}
const requests = [];
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  response.setHeader("Cache-Control", "no-store");
  if (pathname === "/favicon.ico") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405);
    response.end();
    return;
  }
  try {
    const file = resolve(
      samples,
      "." + (pathname === "/" ? "/index.html" : pathname),
    );
    if (!file.startsWith(samples + sep)) throw new Error("Invalid path");
    const bytes =
      pathname === "/recorded-tour-narrator.js"
        ? Buffer.from(visitorModule)
        : await readFile(file);
    const mime =
      {
        ".html": "text/html; charset=utf-8",
        ".mp3": "audio/mpeg",
        ".vtt": "text/vtt; charset=utf-8",
        ".json": "application/json",
        ".js": "text/javascript; charset=utf-8",
      }[extname(file)] || "application/octet-stream";
    response.setHeader("Content-Type", mime);
    response.setHeader("Accept-Ranges", "bytes");
    let start = 0,
      end = bytes.length - 1,
      status = 200;
    const range = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), end) : end;
      if (start > end || start >= bytes.length) {
        response.writeHead(416);
        response.end();
        return;
      }
      status = 206;
      response.setHeader(
        "Content-Range",
        `bytes ${start}-${end}/${bytes.length}`,
      );
    }
    const body = bytes.subarray(start, end + 1);
    response.setHeader("Content-Length", body.length);
    requests.push({
      path: pathname,
      query: new URL(request.url, "http://127.0.0.1").search,
      method: request.method,
      status,
      bodyBytes: request.method === "HEAD" ? 0 : body.length,
      range: request.headers.range || null,
    });
    response.writeHead(status);
    response.end(request.method === "HEAD" ? undefined : body);
  } catch {
    response.writeHead(404);
    response.end();
  }
});
await new Promise((resolveReady) =>
  server.listen(0, "127.0.0.1", resolveReady),
);
const origin = `http://127.0.0.1:${server.address().port}`;
const report = {
  startedAt: new Date().toISOString(),
  scope:
    "Real local C-3 MP3/WebVTT files, actual Chrome media decoder and existing recorded-tour-narrator.ts over loopback HTTP. Gallery/audio-only, not hosted Supabase, full-app memory, physical mobile or Matterport rendering/camera QA.",
  sourceModule: "src/lib/recorded-tour-narrator.ts",
  sourceModuleSha256: createHash("sha256").update(source).digest("hex"),
  network: { remoteRequests: [], providerRequests: 0, generationRequests: 0 },
  startupSelection: null,
  recordings: [],
  scenarios: [],
  errors: [],
  humanListeningReview: false,
  translationAccuracyReviewed: false,
  productionWrites: 0,
  tourPublications: 0,
};
let browser;
async function save() {
  await mkdir(directory, { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
}
async function contextFor(mobile = false) {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin && !["blob:", "data:"].includes(url.protocol)) {
      report.network.remoteRequests.push(url.origin + url.pathname);
      return route.abort();
    }
    if (/generate|translate|synthesize|functions\/v1|api\//i.test(url.pathname))
      report.network.generationRequests++;
    return route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => report.errors.push(error.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  return { context, page, cdp };
}
async function load(page) {
  await page.goto(origin + "/", { waitUntil: "load" });
  await page.evaluate(async () => {
    const { createRecordedTourNarrator } =
      await import("/recorded-tour-narrator.js");
    const audio = document.querySelector("audio");
    audio.dataset.retained = "one-recorded-narrator";
    window.qaAudio = audio;
    window.qaNarrator = createRecordedTourNarrator(
      async (path) => new URL(path, location.href).href,
      audio,
    );
    window.qaEvents = [];
    window.qaPlayErrors = [];
    for (const kind of [
      "playing",
      "waiting",
      "stalled",
      "error",
      "ended",
      "seeking",
      "seeked",
    ])
      audio.addEventListener(kind, () => {
        window.qaEvents.push({
          kind,
          at: performance.now(),
          currentTime: audio.currentTime,
          code: audio.error?.code || null,
        });
      });
    const track = document.createElement("track");
    track.kind = "captions";
    track.srclang = "en";
    audio.append(track);
    track.track.mode = "hidden";
    window.qaTrack = track;
  });
}
async function selectAndPrepare(page, record) {
  if ((await page.inputValue("#language")) !== record.language)
    await page.selectOption("#language", record.language);
  if ((await page.inputValue("#voice")) !== record.voice)
    await page.selectOption("#voice", record.voice);
  await page.evaluate(async (record) => {
    const { metadata, language, voice } = record;
    window.qaFinished = false;
    window.qaEvents = [];
    window.qaPlayErrors = [];
    window.qaAudio.playbackRate = 1;
    window.qaAudio.muted = true;
    await window.qaNarrator.prepare(
      {
        title: "C-3",
        description: "",
        narration: metadata.narration,
        audioDescription: "",
        storagePath: `/${language}/${voice}.mp3`,
        durationMs: metadata.durationMs,
        captions: metadata.captions,
        cues: [],
      },
      language,
      {
        isCurrent: () => true,
        onCaption: (text) => {
          document.querySelector("#caption").textContent = text;
        },
        onProgress: (milliseconds) => {
          window.qaProgressMs = milliseconds;
        },
        onCue: async () => true,
      },
    );
    window.qaTrack.src = `/${language}/${voice}.vtt`;
    window.qaTrack.track.mode = "hidden";
  }, record);
  await page.waitForFunction(
    () =>
      Number.isFinite(window.qaAudio.duration) &&
      window.qaAudio.duration > 0 &&
      window.qaTrack.track.cues?.length > 0,
    null,
    { timeout: 30_000 },
  );
}
try {
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--autoplay-policy=no-user-gesture-required",
      "--enable-precise-memory-info",
    ],
  });
  report.browserVersion = browser.version();
  const desktop = await contextFor();
  let before = requests.length;
  await load(desktop.page);
  await desktop.page.waitForFunction(
    () => document.querySelector("audio").readyState >= 1,
  );
  await desktop.page.waitForTimeout(250);
  const initialPaths = [
    ...new Set(
      requests
        .slice(before)
        .filter((item) => item.path.endsWith(".mp3"))
        .map((item) => item.path),
    ),
  ];
  report.startupSelection = {
    audioElements: await desktop.page.locator("audio").count(),
    requestedMp3Paths: initialPaths,
    passed:
      initialPaths.length === 1 && initialPaths[0] === "/en-US/female.mp3",
  };
  assert.equal(report.startupSelection.passed, true);
  for (const record of records) {
    const row = {
      language: record.language,
      voice: record.voice,
      bytes: record.bytes,
      sha256: record.sha256,
      pass: false,
    };
    try {
      const recordingRequestStart = requests.length;
      await selectAndPrepare(desktop.page, record);
      const decoded = await desktop.page.evaluate(async (record) => {
        const audioContext = new AudioContext();
        const response = await fetch(
          `/${record.language}/${record.voice}.mp3`,
          { cache: "no-store" },
        );
        const bytes = await response.arrayBuffer();
        const decoded = await audioContext.decodeAudioData(bytes);
        const result = {
          htmlDurationMs: window.qaAudio.duration * 1000,
          decodedDurationMs: decoded.duration * 1000,
          decodedChannels: decoded.numberOfChannels,
          decodedSampleRate: decoded.sampleRate,
          decodedSamples: decoded.length,
          browserVttCues: [...window.qaTrack.track.cues].map((cue) => ({
            startMs: Math.round(cue.startTime * 1000),
            endMs: Math.round(cue.endTime * 1000),
            text: cue.getCueAsHTML().textContent,
          })),
          audioElements: document.querySelectorAll("audio").length,
          sameAudioElement:
            document.querySelector("audio") === window.qaAudio &&
            window.qaAudio.dataset.retained === "one-recorded-narrator",
        };
        await audioContext.close();
        return result;
      }, record);
      Object.assign(row, decoded);
      assert.equal(decoded.audioElements, 1);
      assert.equal(decoded.sameAudioElement, true);
      assert.equal(decoded.decodedChannels, 1);
      assert.ok(
        Math.abs(decoded.htmlDurationMs - record.metadata.durationMs) <= 120,
        "HTML duration must match MP3 frame duration within codec padding tolerance",
      );
      assert.ok(
        Math.abs(
          decoded.decodedDurationMs - record.metadata.metadata.durationMs,
        ) <= 5,
        "Gapless WebAudio duration must match the PCM timeline",
      );
      assert.deepEqual(decoded.browserVttCues, record.metadata.captions);
      row.captionTimelineChecks = [];
      for (const cue of record.metadata.captions) {
        const atMs = Math.min(
          (cue.startMs + cue.endMs) / 2,
          decoded.htmlDurationMs - 100,
        );
        await desktop.page.evaluate((ms) => {
          window.qaAudio.currentTime = ms / 1000;
        }, atMs);
        await desktop.page.waitForFunction(
          (text) =>
            document.querySelector("#caption").textContent === text &&
            [...(window.qaTrack.track.activeCues || [])].some(
              (cue) => cue.getCueAsHTML().textContent === text,
            ),
          cue.text,
          { timeout: 5000 },
        );
        row.captionTimelineChecks.push({
          atMs,
          browserOverlayAndVttMatch: true,
        });
      }
      await desktop.page.evaluate(() => {
        window.qaAudio.currentTime = 0;
        window.qaAudio.playbackRate = 4;
        window.qaNarrator
          .play()
          .then(() => {
            window.qaFinished = true;
          })
          .catch((error) => {
            window.qaPlayErrors.push(error.message);
          });
      });
      await desktop.page.waitForFunction(
        () =>
          window.qaFinished ||
          window.qaPlayErrors.length ||
          window.qaAudio.error,
        null,
        { timeout: 20_000 },
      );
      Object.assign(
        row,
        await desktop.page.evaluate(() => ({
          ended: window.qaAudio.ended,
          playbackRate: window.qaAudio.playbackRate,
          playErrors: window.qaPlayErrors,
          mediaErrors: window.qaEvents.filter((item) => item.kind === "error"),
          finalProgressMs: window.qaProgressMs,
        })),
      );
      assert.equal(row.ended, true);
      assert.equal(row.playErrors.length, 0);
      assert.equal(row.mediaErrors.length, 0);
      row.requestedMp3Paths = [
        ...new Set(
          requests
            .slice(recordingRequestStart)
            .filter((item) => item.path.endsWith(".mp3"))
            .map((item) => item.path),
        ),
      ];
      assert.deepEqual(row.requestedMp3Paths, [
        `/${record.language}/${record.voice}.mp3`,
      ]);
      row.pass = true;
    } catch (error) {
      row.error = error.message;
    }
    report.recordings.push(row);
    await save();
    console.log(
      JSON.stringify({
        recording: `${record.language}:${record.voice}`,
        passed: row.pass,
        ...(row.error ? { error: row.error } : {}),
      }),
    );
  }
  await desktop.page.screenshot({
    path: resolve(directory, "c3-gallery-desktop.png"),
    fullPage: true,
  });
  await desktop.context.close();
  for (const scenario of [
    { name: "desktop-unthrottled", mobile: false },
    {
      name: "mobile390-slow3g",
      mobile: true,
      network: {
        offline: false,
        downloadThroughput: 50_000,
        uploadThroughput: 50_000,
        latency: 400,
        connectionType: "cellular3g",
      },
    },
  ]) {
    const run = await contextFor(scenario.mobile);
    await load(run.page);
    if (scenario.network)
      await run.cdp.send("Network.emulateNetworkConditions", scenario.network);
    await run.page.evaluate(() => window.qaNarrator.stop());
    await run.cdp.send("HeapProfiler.collectGarbage");
    const heapBefore = await run.cdp.send("Runtime.getHeapUsage");
    before = requests.length;
    const record = records.find(
      (item) => item.language === "en-US" && item.voice === "female",
    );
    const started = await run.page.evaluate(async (record) => {
      window.qaStartedAt = performance.now();
      window.qaFirstPlayingAt = null;
      window.qaWaitingStart = null;
      window.qaBuffering = [];
      window.qaEvents = [];
      window.qaPlayErrors = [];
      const audio = window.qaAudio;
      audio.playbackRate = 1;
      audio.muted = true;
      audio.addEventListener("playing", () => {
        window.qaFirstPlayingAt ??= performance.now();
        if (window.qaWaitingStart !== null) {
          window.qaBuffering.push({
            durationMs: performance.now() - window.qaWaitingStart,
          });
          window.qaWaitingStart = null;
        }
      });
      audio.addEventListener("waiting", () => {
        if (window.qaFirstPlayingAt !== null)
          window.qaWaitingStart ??= performance.now();
      });
      await window.qaNarrator.prepare(
        {
          title: "C-3",
          description: "",
          narration: record.metadata.narration,
          audioDescription: "",
          storagePath: `/${record.language}/${record.voice}.mp3?qa_cold=${Date.now()}`,
          durationMs: record.metadata.durationMs,
          captions: record.metadata.captions,
          cues: [],
        },
        record.language,
        {
          isCurrent: () => true,
          onCaption: (text) =>
            (document.querySelector("#caption").textContent = text),
          onProgress: (ms) => {
            window.qaProgressMs = ms;
          },
          onCue: async () => true,
        },
      );
      window.qaNarrator
        .play()
        .catch((error) => window.qaPlayErrors.push(error.message));
      return window.qaStartedAt;
    }, record);
    await run.page.waitForFunction(
      () =>
        window.qaFirstPlayingAt !== null ||
        window.qaPlayErrors.length ||
        window.qaAudio.error,
      null,
      { timeout: 30_000 },
    );
    const heaps = [heapBefore.usedSize];
    for (let index = 0; index < 6; index++) {
      await run.page.waitForTimeout(1000);
      heaps.push((await run.cdp.send("Runtime.getHeapUsage")).usedSize);
    }
    const measured = await run.page.evaluate(() => ({
      startupMs: window.qaFirstPlayingAt - window.qaStartedAt,
      observationAfterFirstPlayingMs:
        performance.now() - window.qaFirstPlayingAt,
      currentTimeMs: window.qaAudio.currentTime * 1000,
      bufferedRanges: Array.from(
        { length: window.qaAudio.buffered.length },
        (_, index) => ({
          startSeconds: window.qaAudio.buffered.start(index),
          endSeconds: window.qaAudio.buffered.end(index),
        }),
      ),
      rebufferEvents: window.qaBuffering,
      ongoingRebufferMs:
        window.qaWaitingStart === null
          ? 0
          : performance.now() - window.qaWaitingStart,
      mediaErrors: window.qaEvents.filter((event) => event.kind === "error"),
      playErrors: window.qaPlayErrors,
      audioElements: document.querySelectorAll("audio").length,
      sameAudioElement: document.querySelector("audio") === window.qaAudio,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      viewport: { width: innerWidth, height: innerHeight },
    }));
    const bodyRequests = requests.slice(before);
    const row = {
      name: scenario.name,
      network: scenario.network || "Loopback without throttling",
      ...measured,
      audioRequests: bodyRequests.filter((item) => item.path.endsWith(".mp3")),
      requestedMp3Paths: [
        ...new Set(
          bodyRequests
            .filter((item) => item.path.endsWith(".mp3"))
            .map((item) => item.path),
        ),
      ],
      heap: {
        metric:
          "Chrome Runtime.getHeapUsage JS heap; excludes native media decoder/GPU/full app/Matterport memory",
        beforeBytes: heapBefore.usedSize,
        peakObservedBytes: Math.max(...heaps),
        afterBytes: heaps.at(-1),
        deltaBytes: heaps.at(-1) - heapBefore.usedSize,
      },
      targetStartupMs: 3000,
      startupTargetMet: measured.startupMs <= 3000,
      coldMediaResource:
        "Unique qa_cold URL query plus HTTP cache disabled; avoids reusing the gallery's initial media resource.",
    };
    row.pass =
      measured.mediaErrors.length === 0 &&
      measured.playErrors.length === 0 &&
      measured.audioElements === 1 &&
      measured.sameAudioElement &&
      !measured.horizontalOverflow &&
      row.requestedMp3Paths.length === 1 &&
      row.requestedMp3Paths[0] === "/en-US/female.mp3";
    report.scenarios.push(row);
    await run.page.screenshot({
      path: resolve(directory, `c3-playback-${scenario.name}.png`),
      fullPage: true,
    });
    await run.context.close();
    await save();
    console.log(
      JSON.stringify({
        scenario: row.name,
        startupMs: row.startupMs,
        rebufferEvents: row.rebufferEvents.length,
        heapDeltaBytes: row.heap.deltaBytes,
        passed: row.pass,
      }),
    );
  }
  report.completedAt = new Date().toISOString();
  report.localHttp = {
    requests: requests.length,
    responseBodyBytes: requests.reduce((sum, item) => sum + item.bodyBytes, 0),
    note: "Includes QA-only decode fetches, cue seeks, and repeated cold scenarios. This is loopback response traffic, not measured Supabase bandwidth or a visitor startup total.",
  };
  report.network.providerRequests = report.network.generationRequests;
  report.pass =
    report.startupSelection.passed &&
    report.recordings.length === 14 &&
    report.recordings.every((row) => row.pass) &&
    report.scenarios.every((row) => row.pass) &&
    report.errors.length === 0 &&
    report.network.remoteRequests.length === 0 &&
    report.network.generationRequests === 0;
  await save();
  assert.equal(
    report.pass,
    true,
    "Actual browser playback QA has failed checks; inspect report.",
  );
} catch (error) {
  report.error = error.message;
  report.pass = false;
  await save();
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolveClosed) => server.close(resolveClosed));
}
