import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

// Local, generated sine fixture; never connects to Supabase or a speech service.
const root = fileURLToPath(new URL("..", import.meta.url));
const source = readFileSync(`${root}/tests/fixtures/narration-tone.mp3`);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  const result = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (x) => x.charCodeAt(0));
    const joined = new Uint8Array(bytes.length * 2);
    joined.set(bytes);
    joined.set(bytes, bytes.length);
    const context = new AudioContext();
    try {
      const single = await context.decodeAudioData(bytes.buffer.slice(0));
      const combined = await context.decodeAudioData(joined.buffer.slice(0));
      let peak = 0;
      for (const sample of combined.getChannelData(0))
        peak = Math.max(peak, Math.abs(sample));
      return {
        singleDurationMs: Math.round(single.duration * 1000),
        joinedDurationMs: Math.round(combined.duration * 1000),
        channels: combined.numberOfChannels,
        decodedPeak: peak,
      };
    } finally {
      await context.close();
    }
  }, source.toString("base64"));
  if (
    result.singleDurationMs !== 288 ||
    result.joinedDurationMs !== 576 ||
    result.channels !== 1 ||
    result.decodedPeak < 0.01
  )
    throw new Error(`MP3 decoder mismatch: ${JSON.stringify(result)}`);
  const report = {
    testedAt: new Date().toISOString(),
    browser: await browser.version(),
    fixture: "generated 440Hz sine, 24kHz/48kbps mono MP3",
    providerCalls: 0,
    ...result,
    passed: true,
  };
  mkdirSync(`${root}/artifacts/guided-tour-automation`, { recursive: true });
  writeFileSync(
    `${root}/artifacts/guided-tour-automation/mp3-decode.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
