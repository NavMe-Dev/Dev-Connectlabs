import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
// @ts-expect-error The isolated load environment is a Node ES module.
import { startGuidedTourLoadEnvironment } from "../scripts/lib/guided-tour-load-environment.mjs";

let environment: Awaited<ReturnType<typeof startGuidedTourLoadEnvironment>>;
test.beforeAll(async ({ baseURL }) => {
  environment = await startGuidedTourLoadEnvironment({
    allowedOrigins: [baseURL!],
  });
});
test.afterAll(async () => {
  await environment?.close();
});

// These measure real browser audio and the actual reusable narration driver.
// They deliberately do not claim complete-app memory or real Matterport FPS.
for (const profile of [
  {
    name: "desktop",
    width: 1440,
    height: 900,
    latencyMs: 20,
    downloadMbps: 20,
    cpu: 1,
  },
  {
    name: "mobile-slow-3g",
    width: 390,
    height: 844,
    latencyMs: 400,
    downloadMbps: 0.4,
    cpu: 4,
  },
  {
    name: "mobile-constrained-2g",
    width: 390,
    height: 844,
    latencyMs: 600,
    downloadMbps: 0.05,
    cpu: 4,
  },
]) {
  test(`stored narration playback performance: ${profile.name}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(60000);
    environment.reset();
    await page.setViewportSize({
      width: profile.width,
      height: profile.height,
    });
    const externalRequests: string[] = [];
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (!["127.0.0.1", "localhost"].includes(url.hostname)) {
        externalRequests.push(url.origin);
        return route.abort();
      }
      return route.continue();
    });
    await page.route("**/__guided-tour-load-browser", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Isolated stored narration performance</title><main><h1>Stored narration performance fixture</h1>
      <p>This is an audio-driver benchmark. Matterport is not connected.</p><button id="play">Play stored C-3 recording</button><output id="caption"></output></main>
      <script type="module">
      import {createRecordedTourNarrator} from '/src/lib/recorded-tour-narrator.ts';
      window.__setupNarrationLoad = async function(input) {
        const audio=new Audio(); const lab={audioPlayers:1,clickedAt:null,firstPlaying:null,waiting:[],waitingSince:null,error:null,progressMs:0};
        window.__narrationLoad=lab;
        audio.addEventListener('playing',()=>{lab.firstPlaying??=performance.now();if(lab.waitingSince!==null){lab.waiting.push(performance.now()-lab.waitingSince);lab.waitingSince=null;}});
        audio.addEventListener('waiting',()=>{if(lab.firstPlaying!==null)lab.waitingSince??=performance.now();});
        audio.addEventListener('error',()=>{lab.error=audio.error?.message||'audio error'});
        const driver=createRecordedTourNarrator(async path=>input.origin+path,audio);
        window.__stopNarrationLoad=()=>driver.dispose();
        document.getElementById('play').onclick=async()=>{
          lab.clickedAt=performance.now();
          await driver.prepare({title:'C-3',description:'',narration:'Stored fixture audio.',audioDescription:'',storagePath:input.path,durationMs:input.durationMs,captions:[{startMs:0,endMs:input.durationMs,text:'Stored fixture audio.'}],cues:[]},'en-US',{
            isCurrent:()=>true,onCaption:text=>{document.getElementById('caption').textContent=text},onProgress:ms=>{lab.progressMs=ms},onCue:async()=>true
          });
          driver.play().catch(error=>{lab.error=error.message});
        };
      };
      </script>`,
      }),
    );
    await page.goto("/__guided-tour-load-browser");
    await page.waitForFunction(
      () => typeof (window as any).__setupNarrationLoad === "function",
    );
    const recording = environment.manifest.stops[2].variants[0];
    await page.evaluate(
      (input) => (window as any).__setupNarrationLoad(input),
      {
        origin: environment.origin,
        path: recording.playbackPath,
        durationMs: environment.durationMs,
      },
    );
    expect(environment.metrics.audioRequests).toBe(0);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: profile.latencyMs,
      downloadThroughput: (profile.downloadMbps * 1e6) / 8,
      uploadThroughput: 1e6 / 8,
      connectionType: profile.name === "desktop" ? "ethernet" : "cellular3g",
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
    const memoryBefore = await cdp.send("Runtime.getHeapUsage");
    await page
      .getByRole("button", { name: "Play stored C-3 recording" })
      .click();
    await page.waitForFunction(
      () => (window as any).__narrationLoad.firstPlaying !== null,
      undefined,
      { timeout: 35000 },
    );
    await page.waitForTimeout(5000);
    const memoryAfter = await cdp.send("Runtime.getHeapUsage");
    const measured = await page.evaluate(() => {
      const lab = (window as any).__narrationLoad;
      return {
        ...lab,
        audioStartupMs: lab.firstPlaying - lab.clickedAt,
        bufferingEventCount:
          lab.waiting.length + (lab.waitingSince !== null ? 1 : 0),
        bufferingDurationMs:
          lab.waiting.reduce((sum: number, value: number) => sum + value, 0) +
          (lab.waitingSince !== null
            ? performance.now() - lab.waitingSince
            : 0),
      };
    });
    await page.evaluate(() => (window as any).__stopNarrationLoad());
    const report = {
      testedAt: new Date().toISOString(),
      profile,
      scope:
        "Real Chrome MP3 decoding and actual recorded-tour-narrator with a local PGlite/Storage transport fixture; one browser, five seconds after first playing.",
      ...measured,
      memory: {
        beforeBytes: memoryBefore.usedSize,
        afterBytes: memoryAfter.usedSize,
        deltaBytes: memoryAfter.usedSize - memoryBefore.usedSize,
        scope:
          "Audio-driver page JavaScript heap only, not full app, native decoder or GPU memory",
      },
      storedAudioBytes: environment.audioBytes,
      serverAudioRequests: environment.metrics.audioRequests,
      generationRequests: environment.metrics.generationAttempts,
      paidProviderCalls: environment.metrics.providerCalls,
      productionRequests: 0,
      externalRequests,
      matterportRenderingPerformance: {
        measured: false,
        reason:
          "No real Matterport viewer or GPU panorama scene is connected in this isolated audio benchmark.",
      },
    };
    await mkdir("artifacts/guided-tour-production/load", { recursive: true });
    await writeFile(
      `artifacts/guided-tour-production/load/browser-${profile.name}.json`,
      JSON.stringify(report, null, 2) + "\n",
    );
    expect(report.error).toBeNull();
    expect(report.progressMs).toBeGreaterThan(3000);
    expect(report.audioPlayers).toBe(1);
    expect(report.generationRequests).toBe(0);
    expect(report.paidProviderCalls).toBe(0);
    expect(externalRequests).toEqual([]);
  });
}
