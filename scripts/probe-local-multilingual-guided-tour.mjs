import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { localMultilingualTourManifest } from "./lib/local-multilingual-tour-review.mjs";

const candidates = JSON.parse(
  await readFile(
    new URL(
      "../artifacts/guided-tour-multilingual-review/production-candidates.json",
      import.meta.url,
    ),
  ),
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext();
  let overlays = 0;
  let blockedWrites = 0;
  const readOnlyRpc = new Set([
    "spatial_public_experience",
    "guided_tour_published",
    "guided_tour_public_list",
    "guided_tour_public_status",
  ]);
  await context.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (
      !["GET", "HEAD"].includes(request.method()) &&
      !(request.method() === "POST" && readOnlyRpc.has(path.split("/rpc/")[1]))
    ) {
      blockedWrites++;
      return route.abort("blockedbyclient");
    }
    if (!path.endsWith("/rpc/guided_tour_published")) return route.continue();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const manifest = await response.json();
    if (!manifest) return route.fulfill({ response });
    const local = localMultilingualTourManifest(manifest, candidates);
    if (local !== manifest) overlays++;
    return route.fulfill({ response, json: local });
  });
  const page = await context.newPage();
  await page.goto("http://localhost:5173/experience");
  const result = await page.evaluate(async () => {
    const { loadPublishedGuidedTour } =
      await import("/src/lib/published-guided-tour.ts");
    const { createSpeechTourNarrator, selectTourVoice, speechSegments } =
      await import("/src/lib/speech-tour-narrator.ts");
    const versions = [
      "f3049fea-62da-4048-9bef-b593b20b6323",
      "1ddf43c9-6d97-4eaf-b8fa-53dbee7e6481",
    ];
    const languages = [
      "en-US",
      "es-US",
      "fr-FR",
      "ar",
      "zh-CN",
      "ja-JP",
      "pt-BR",
    ];
    const scan = "84051b73-3995-469c-bdb7-d35f1cf4917a";
    const model = "msie3zFeryv";
    const manifests = [];
    for (const version of versions)
      manifests.push(await loadPublishedGuidedTour(scan, model, version));
    let voices = speechSynthesis.getVoices();
    if (!voices.length)
      voices = await new Promise((resolve) => {
        const timer = setTimeout(
          () => resolve(speechSynthesis.getVoices()),
          4000,
        );
        speechSynthesis.onvoiceschanged = () => {
          clearTimeout(timer);
          resolve(speechSynthesis.getVoices());
        };
      });
    const calls = [];
    const nativeSpeak = speechSynthesis.speak.bind(speechSynthesis);
    speechSynthesis.speak = (utterance) => {
      calls.push({
        text: utterance.text,
        lang: utterance.lang,
        voice: utterance.voice?.name || "",
        volume: utterance.volume,
        rate: utterance.rate,
        pitch: utterance.pitch,
      });
      return nativeSpeak(utterance);
    };
    const rows = [];
    outer: for (const manifest of manifests)
      for (const stop of manifest.stops)
        for (const language of languages) {
          const track = stop.variants[language]?.female;
          const expected = speechSegments(track?.narration || "")[0];
          let caption = "";
          let started = false;
          let error = "";
          const callCount = calls.length;
          const narrator = createSpeechTourNarrator(
            speechSynthesis,
            SpeechSynthesisUtterance,
            () => "female",
          );
          try {
            let resolveStart;
            const start = new Promise((resolve) => (resolveStart = resolve));
            const timer = setTimeout(() => resolveStart(false), 2500);
            await narrator.prepare(track, language, {
              isCurrent: () => true,
              onCaption: (value) => {
                if (!value) return;
                caption = value;
                started = true;
                resolveStart(true);
              },
              onProgress: () => {},
              onCue: async () => true,
            });
            const playing = narrator.play();
            await start;
            clearTimeout(timer);
            narrator.stop();
            await playing;
          } catch (cause) {
            error = String(cause);
          } finally {
            narrator.dispose();
          }
          const call = calls[callCount];
          const selected = selectTourVoice(voices, language, "female", true);
          rows.push({
            versionId: manifest.versionId,
            stopId: stop.id,
            language,
            trackPresent: Boolean(track),
            descriptionMatchesNarration:
              track?.description === track?.narration,
            voice: selected?.name || "",
            utteranceLanguage: call?.lang || "",
            utteranceVolume: call?.volume,
            utteranceRate: call?.rate,
            utterancePitch: call?.pitch,
            spokeTranslatedText: call?.text === expected,
            started,
            captionMatches: caption === expected,
            error,
          });
          if (!started) break outer;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
    return {
      manifests: manifests.map((manifest) => ({
        versionId: manifest.versionId,
        stops: manifest.stops.length,
        variants: manifest.variants.length,
      })),
      rows,
    };
  });
  const passed = result.rows.filter(
    (row) =>
      row.trackPresent &&
      row.descriptionMatchesNarration &&
      row.voice &&
      row.utteranceLanguage &&
      row.utteranceVolume === 1 &&
      Math.abs(row.utteranceRate - 0.94) < 0.001 &&
      row.utterancePitch === 1 &&
      row.spokeTranslatedText &&
      row.started &&
      row.captionMatches &&
      !row.error,
  ).length;
  const evidence = {
    status: passed === 42 && overlays === 2 ? "PASS" : "FAIL",
    scope:
      "Localhost Chrome headless, real Web Speech API and read-only production English manifests with review-only candidate overlay; no human-heard audio",
    overlays,
    blockedWrites,
    passed,
    total: result.rows.length,
    ...result,
  };
  await writeFile(
    new URL(
      "../artifacts/guided-tour-multilingual-review/local-browser-narration-probe.json",
      import.meta.url,
    ),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      status: evidence.status,
      overlays,
      passed,
      total: result.rows.length,
    }),
  );
  if (evidence.status !== "PASS") process.exitCode = 1;
} finally {
  await browser.close();
}
