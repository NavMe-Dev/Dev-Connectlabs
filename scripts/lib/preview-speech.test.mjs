import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import {
  createPreviewSpeechMiddleware,
  isAllowedSpeechOrigin,
  previewSpeechCacheKey,
  PREVIEW_SPEECH_VOICES,
  runPreviewSpeech,
  validatePreviewSpeechRequest,
} from "./preview-speech.mjs";

const narration = {
  language: "ar",
  profile: "female",
  text: "مسودة للمعاينة المحلية",
};
const timing = {
  captions: [{ startMs: 0, endMs: 1400, text: narration.text }],
  durationMs: 1400,
};

function request(
  value = narration,
  route = "/__guided-tour-speech/synthesize",
  method = "POST",
  extra = {},
) {
  const body = Buffer.from(JSON.stringify(value));
  return Object.assign(Readable.from([body]), {
    url: route,
    method,
    headers: {
      host: "127.0.0.1:5173",
      origin: "http://127.0.0.1:5173",
      "content-type": "application/json",
      "content-length": String(body.length),
      ...extra,
    },
  });
}

function response() {
  return Object.assign(new EventEmitter(), {
    status: 0,
    headers: {},
    body: Buffer.alloc(0),
    destroyed: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(value) {
      this.body = Buffer.from(value || "");
      this.writableEnded = true;
    },
  });
}

async function fixture(t, synthesize) {
  const root = await mkdtemp(
    path.join(os.tmpdir(), "connectlabs-preview-speech-test-"),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = path.join(root, ".cache/preview-speech");
  await mkdir(directory, { recursive: true });
  const script = path.join(directory, "local-test-helper.py");
  await writeFile(
    script,
    "# Tests inject synthesis without running this helper.\n",
  );
  const enable = () =>
    writeFile(
      path.join(directory, "config.json"),
      JSON.stringify({
        enabled: true,
        provider: "local-chatterbox",
        python: process.execPath,
        script,
      }),
    );
  return {
    root,
    enable,
    middleware: createPreviewSpeechMiddleware({ root, synthesize }),
  };
}

async function generatedAudio({ target, request: value }) {
  await writeFile(target, Buffer.alloc(256, 1));
  await writeFile(
    target.replace(/\.wav$/, ".json"),
    JSON.stringify({
      ...timing,
      captions: [{ ...timing.captions[0], text: value.text }],
    }),
  );
}

test("has male and female voices for exactly the seven tour languages", () => {
  assert.deepEqual(Object.keys(PREVIEW_SPEECH_VOICES), [
    "en-US",
    "es-US",
    "fr-FR",
    "ar",
    "zh-CN",
    "ja-JP",
    "pt-BR",
  ]);
  for (const language of Object.keys(PREVIEW_SPEECH_VOICES))
    for (const profile of ["female", "male"])
      assert.match(
        validatePreviewSpeechRequest({ ...narration, language, profile }).voice,
        /:(female|male)$/,
      );
  for (const invalid of [
    null,
    [],
    {},
    { ...narration, language: "__proto__" },
    { ...narration, profile: "other" },
    { ...narration, text: " " },
    { ...narration, text: "x".repeat(5001) },
    { ...narration, text: "bad\0text" },
  ])
    assert.throws(() => validatePreviewSpeechRequest(invalid), { status: 400 });
});

test("cache key changes with script and voice and contains no draft content", () => {
  const value = validatePreviewSpeechRequest(narration);
  const key = previewSpeechCacheKey(value);
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(
    previewSpeechCacheKey(
      validatePreviewSpeechRequest({
        ...narration,
        text: ` ${narration.text} `,
      }),
    ),
    key,
  );
  assert.notEqual(
    previewSpeechCacheKey(
      validatePreviewSpeechRequest({ ...narration, profile: "male" }),
    ),
    key,
  );
  assert.notEqual(
    previewSpeechCacheKey(
      validatePreviewSpeechRequest({
        ...narration,
        text: `${narration.text}.`,
      }),
    ),
    key,
  );
  assert.notEqual(previewSpeechCacheKey(value, "new-reference-voices"), key);
});

test("allows same-origin local requests and rejects foreign origin and Host input", () => {
  assert.equal(
    isAllowedSpeechOrigin({
      host: "127.0.0.1:5173",
      origin: "http://127.0.0.1:5173",
    }),
    true,
  );
  assert.equal(isAllowedSpeechOrigin({ host: "localhost:5173" }), true);
  assert.equal(isAllowedSpeechOrigin({ host: "[::1]:5173" }), true);
  assert.equal(
    isAllowedSpeechOrigin({
      host: "preview.local:5173",
      origin: "http://preview.local:5173",
      configuredHost: "preview.local",
    }),
    true,
  );
  for (const value of [
    { host: "127.0.0.1:5173", origin: "https://other.example" },
    { host: "127.0.0.1:5173", origin: "null" },
    { host: "other.example" },
    { host: "127.0.0.1/something" },
    { host: "0.0.0.0:5173", configuredHost: "0.0.0.0" },
  ])
    assert.equal(isAllowedSpeechOrigin(value), false);
});

test("is disabled without explicit local configuration and status never synthesizes", async (t) => {
  let calls = 0;
  const fixtureValue = await fixture(t, () => {
    calls++;
    throw new Error("Should not generate");
  });
  const status = response();
  await fixtureValue.middleware(
    request(null, "/__guided-tour-speech/status", "GET"),
    status,
    () => {},
  );
  assert.deepEqual(JSON.parse(status.body), { available: false });
  const disabled = response();
  await fixtureValue.middleware(request(), disabled, () => {});
  assert.equal(disabled.status, 503);
  await fixtureValue.enable();
  const enabled = response();
  await fixtureValue.middleware(
    request(null, "/__guided-tour-speech/status", "GET"),
    enabled,
    () => {},
  );
  assert.deepEqual(JSON.parse(enabled.body), { available: true });
  assert.equal(calls, 0);
});

test("returns timed audio manifest, caches generation, and serves only hashed audio paths", async (t) => {
  let calls = 0;
  const fixtureValue = await fixture(t, async (input) => {
    calls++;
    await generatedAudio(input);
  });
  await fixtureValue.enable();
  const first = response();
  await fixtureValue.middleware(request(), first, () => {});
  assert.equal(first.status, 200);
  const manifest = JSON.parse(first.body);
  assert.match(
    manifest.url,
    /^\/__guided-tour-speech\/audio\/[a-f0-9]{64}\.wav$/,
  );
  assert.deepEqual(manifest.captions, timing.captions);
  assert.equal(manifest.durationMs, 1400);
  const cached = response();
  await fixtureValue.middleware(request(), cached, () => {});
  assert.deepEqual(JSON.parse(cached.body), manifest);
  assert.equal(calls, 1);
  const audio = response();
  await fixtureValue.middleware(
    request(null, manifest.url, "GET"),
    audio,
    () => {},
  );
  assert.equal(audio.status, 200);
  assert.equal(audio.headers["Content-Type"], "audio/wav");
  assert.equal(audio.body.length, 256);
  const pathAttempt = response();
  await fixtureValue.middleware(
    request(null, "/__guided-tour-speech/audio/../../config.json", "GET"),
    pathAttempt,
    () => {},
  );
  assert.equal(pathAttempt.status, 404);
  assert.equal(calls, 1);
});

test("rejects oversized input and foreign origins before generation", async (t) => {
  let calls = 0;
  const fixtureValue = await fixture(t, () => {
    calls++;
  });
  await fixtureValue.enable();
  const oversized = response();
  await fixtureValue.middleware(
    request({ ...narration, text: "x".repeat(20_000) }),
    oversized,
    () => {},
  );
  assert.equal(oversized.status, 413);
  const foreign = response();
  await fixtureValue.middleware(
    request(narration, undefined, undefined, {
      origin: "https://other.example",
    }),
    foreign,
    () => {},
  );
  assert.equal(foreign.status, 403);
  assert.equal(calls, 0);
});

test("regenerates corrupted cached timing instead of returning unusable captions", async (t) => {
  let calls = 0;
  const value = await fixture(t, async (input) => {
    calls++;
    await generatedAudio(input);
  });
  await value.enable();
  const initial = response();
  await value.middleware(request(), initial, () => {});
  assert.equal(initial.status, 200);
  const key = previewSpeechCacheKey(validatePreviewSpeechRequest(narration));
  const metadataPath = path.join(
    value.root,
    ".cache/preview-speech/audio",
    `${key}.json`,
  );
  for (const invalid of [
    { captions: [], durationMs: 1400 },
    { captions: [null], durationMs: 1400 },
    {
      captions: [{ startMs: 0, endMs: 1401, text: "invalid timing" }],
      durationMs: 1400,
    },
  ]) {
    await writeFile(metadataPath, JSON.stringify(invalid));
    const regenerated = response();
    await value.middleware(request(), regenerated, () => {});
    assert.equal(regenerated.status, 200);
    assert.deepEqual(JSON.parse(regenerated.body).captions, timing.captions);
  }
  assert.equal(calls, 4);
});

test("reports a cross-process model lock as a retryable busy response", async (t) => {
  const value = await fixture(t);
  const helper = path.join(value.root, "busy-helper.mjs");
  await writeFile(helper, "process.exit(75);\n");
  await assert.rejects(
    runPreviewSpeech({
      python: process.execPath,
      script: helper,
      target: path.join(value.root, "unused.wav"),
      request: validatePreviewSpeechRequest(narration),
      signal: new AbortController().signal,
    }),
    {
      status: 429,
      message: "Narration is being prepared. Please try again shortly.",
    },
  );
});

test("limits active generation and cancels generation when a client leaves", async (t) => {
  const held = [];
  let allStarted;
  let replacementStarted;
  const started = new Promise((resolve) => {
    allStarted = resolve;
  });
  const replacing = new Promise((resolve) => {
    replacementStarted = resolve;
  });
  const fixtureValue = await fixture(
    t,
    (input) =>
      new Promise((resolve, reject) => {
        held.push({ input, resolve, reject });
        input.signal.addEventListener(
          "abort",
          () => reject(Object.assign(new Error("aborted"), { status: 499 })),
          { once: true },
        );
        if (held.length === 1) allStarted();
        if (held.length === 2) replacementStarted();
      }),
  );
  await fixtureValue.enable();
  const first = response();
  const pendingFirst = fixtureValue.middleware(request(), first, () => {});
  await started;
  const second = response();
  await fixtureValue.middleware(
    request({ ...narration, text: `${narration.text}!` }),
    second,
    () => {},
  );
  assert.equal(second.status, 429);
  first.destroyed = true;
  first.emit("close");
  await pendingFirst;
  assert.equal(held[0].input.signal.aborted, true);
  const replacement = response();
  const pendingReplacement = fixtureValue.middleware(
    request({ ...narration, profile: "male" }),
    replacement,
    () => {},
  );
  await replacing;
  await generatedAudio(held[1].input);
  held[1].resolve();
  await pendingReplacement;
  assert.equal(replacement.status, 200);
});
