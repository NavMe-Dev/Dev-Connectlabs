import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { mockMatterport } from "./fixtures/matterport";
import { openViewerTools } from "./fixtures/compact-viewer";
import { TOUR_LANGUAGES } from "../src/lib/narrated-tour";
import { showBuildingExterior } from "../src/lib/experience-features";

const tourId = "11111111-1111-4111-8111-111111111111";
const versionId = "22222222-2222-4222-8222-222222222222";
const assetId = (stop: number, language: number, voice: number) =>
  `33333333-3333-4333-8333-${String(stop * 100 + language * 2 + voice).padStart(12, "0")}`;
const variants = TOUR_LANGUAGES.flatMap((language) =>
  (["female", "male"] as const).map((voice) => ({ language, voice })),
);
const manifest = {
  tourId,
  versionId,
  versionNumber: 1,
  scanId: "scan",
  modelId: "model123456",
  mode: "complete",
  publishedAt: "2026-11-27T00:00:00Z",
  variants,
  stops: [1, 2, 3].map((stop) => ({
    id: `stop-${stop}`,
    sequence: stop,
    buildingId: "b1",
    scanId: "scan",
    modelId: "model123456",
    floorId: "f7",
    sweepId: "sweep-1",
    rotationX: 10,
    rotationY: 20,
    locationStatus: "verified",
    locationReviewed: true,
    variants: Object.fromEntries(
      TOUR_LANGUAGES.map((language, index) => [
        language,
        Object.fromEntries(
          (["female", "male"] as const).map((voice, voiceIndex) => {
            const narration = `Approved ${language} ${voice} recording for stop ${stop}.`;
            return [
              voice,
              {
                assetId: assetId(stop, index, voiceIndex),
                scriptHash: createHash("sha256")
                  .update(narration)
                  .digest("hex"),
                title: `C-${stop} ${language}`,
                description: `${language} description for stop ${stop}`,
                narration,
                audioDescription: "",
                storagePath: "private-path-not-used",
                durationMs: 60000,
                captions: [{ startMs: 0, endMs: 60000, text: narration }],
                cues: [],
              },
            ];
          }),
        ),
      ]),
    ),
  })),
};

// Valid constant-bitrate MPEG-1 Layer III silence. Browser audio playback is real;
// Supabase publications, Storage responses and the Matterport SDK are isolated.
const mp3 = Buffer.concat(
  Array.from({ length: 2300 }, () => {
    const frame = Buffer.alloc(417);
    frame.set([0xff, 0xfb, 0x90, 0x64]);
    return frame;
  }),
);

async function fixture(
  page: Page,
  options: {
    browserSpeech?: boolean;
    multilingualBrowserSpeech?: boolean;
    multipleTours?: boolean;
    closeUp?: boolean;
    kiosk?: boolean;
    englishOnly?: boolean;
    interfaceLanguage?: "es";
    startFromControls?: boolean;
  } = {},
) {
  const servedManifest = structuredClone(manifest);
  if (options.englishOnly) {
    servedManifest.variants = [{ language: "en-US", voice: "female" }];
    servedManifest.stops.forEach((stop, index) => {
      const english = stop.variants["en-US"].female;
      english.title = ["C-3", "paintaing", "R705"][index];
      stop.variants = { "en-US": { female: english } };
      Object.assign(stop, {
        sequenceReviewed: true,
        cameraSequence: {
          movementType: "static",
          points: [
            {
              id: "primary",
              name: english.title,
              reviewed: true,
              holdMs: 1200,
              transition: "smooth",
              viewpoint: {
                buildingId: "b1",
                scanId: "scan",
                modelId: "model123456",
                floorId: "f7",
                sweepId: "sweep-1",
                rotationX: 10,
                rotationY: 20,
                positionX: 4,
                positionY: 5,
                positionZ: 6,
              },
            },
          ],
          actions: [
            {
              id: "arrive",
              type: "navigate",
              pointId: "primary",
              transition: "smooth",
            },
            { id: "hold", type: "hold", pointId: "primary", durationMs: 1200 },
          ],
        },
      });
    });
  }
  if (options.closeUp) {
    for (const stop of servedManifest.stops) {
      const sequence = (stop as any).cameraSequence;
      sequence.points[0].framing = { zoom: 1.6 };
      sequence.actions.splice(1, 0, {
        id: "authored-framing",
        type: "framing",
        pointId: "primary",
        zoom: 1.6,
      });
    }
  }
  if (options.browserSpeech || options.multilingualBrowserSpeech) {
    Object.assign(servedManifest, { playbackMode: "browser-speech" });
    if (options.multilingualBrowserSpeech)
      servedManifest.variants = TOUR_LANGUAGES.map((language) => ({
        language,
        voice: "female" as const,
      }));
    servedManifest.stops.forEach((stop) => {
      // Existing authored subjects may retain recording-specific cue metadata.
      (stop as any).cameraSequence?.actions.unshift({
        id: "legacy-subject-cue",
        type: "wait-cue",
        pointId: "primary",
        cueTimings: {},
      });
      for (const language of options.multilingualBrowserSpeech
        ? TOUR_LANGUAGES
        : (["en-US"] as const))
        Object.assign(stop.variants[language].female, {
          assetId: undefined,
          storagePath: undefined,
          captions: [],
          durationMs: 0,
        });
    });
    await page.addInitScript(() => {
      const state = {
        finish: false,
        current: null as any,
        spoken: [] as string[],
        spokenDetails: [] as Array<{
          text: string;
          language: string;
          voice: string;
        }>,
        paused: 0,
        resumed: 0,
        cancelled: 0,
      };
      (window as any).__browserSpeechTest = state;
      const voices = [
        ["Samantha", "en-US"],
        ["Monica", "es-ES"],
        ["Audrey", "fr-FR"],
        ["Laila", "ar-SA"],
        ["Tingting", "zh-CN"],
        ["Kyoko", "ja-JP"],
        ["Luciana", "pt-BR"],
      ].map(([name, lang]) => ({
        name,
        voiceURI: name,
        lang,
        localService: true,
        default: name === "Samantha",
      }));
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: class {
          text: string;
          constructor(text: string) {
            this.text = text;
          }
        },
        configurable: true,
      });
      Object.defineProperty(window, "speechSynthesis", {
        value: {
          getVoices: () => voices,
          cancel: () => {
            state.cancelled++;
          },
          pause: () => {
            state.paused++;
          },
          resume: () => {
            state.resumed++;
          },
          speak: (u: any) => {
            state.current = u;
            state.spoken.push(u.text);
            state.spokenDetails.push({
              text: u.text,
              language: u.lang,
              voice: u.voice?.voiceURI || "",
            });
            if (state.finish) setTimeout(() => u.onend?.(), 50);
            setTimeout(() => u.onstart?.(), 0);
          },
        },
        configurable: true,
      });
    });
  }
  const catalog = [
    {
      tourId,
      versionId,
      title: "Approved tour",
      description: "Published fixture",
      stopCount: 3,
    },
  ];
  const manifests = new Map([[tourId, servedManifest]]);
  const manifestRequests: string[] = [];
  if (options.multipleTours) {
    catalog.splice(0);
    for (const [index, title, count] of [
      [0, "Amenities Tour", 7],
      [1, "Equipment Tour", 4],
    ] as const) {
      const id = index ? "11111111-1111-4111-8111-111111111112" : tourId;
      const version = index
        ? "22222222-2222-4222-8222-222222222223"
        : versionId;
      const tour = structuredClone(servedManifest);
      Object.assign(tour, { tourId: id, versionId: version });
      tour.stops = Array.from({ length: count }, (_, i) => {
        const stop = structuredClone(servedManifest.stops[0]);
        stop.id = `${index}-stop-${i}`;
        stop.sequence = i + 1;
        const track = stop.variants["en-US"].female;
        track.title = `${title} stop ${i + 1}`;
        track.description = `Description ${title} ${i + 1}`;
        track.narration = `${title} narration ${i + 1}.`;
        track.scriptHash = createHash("sha256")
          .update(track.narration)
          .digest("hex");
        const sequence = (stop as any).cameraSequence;
        sequence.movementType = "showcase";
        sequence.points = [
          sequence.points[0],
          { ...structuredClone(sequence.points[0]), id: "detail" },
        ];
        sequence.actions = [
          {
            id: "first",
            type: "navigate",
            pointId: "primary",
            transition: "smooth",
          },
          {
            id: "second",
            type: "navigate",
            pointId: "detail",
            transition: "smooth",
          },
        ];
        return stop;
      });
      manifests.set(id, tour);
      catalog.push({
        tourId: id,
        versionId: version,
        title,
        description: `About ${title}`,
        stopCount: count,
      });
    }
  }
  const requestedAssets: string[] = [];
  const generationCalls: string[] = [];
  await page.addInitScript(
    ({ fast }) => {
      (window as any).__testEnableCameraRotate = true;
      (window as any).__narrationAudioInstances = [];
      const NativeAudio = window.Audio;
      window.Audio = function (...args: ConstructorParameters<typeof Audio>) {
        const audio = new NativeAudio(...args);
        if (fast) {
          audio.defaultPlaybackRate = 16;
          audio.playbackRate = 16;
        }
        (window as any).__narrationAudioInstances.push(audio);
        return audio;
      } as typeof Audio;
    },
    { fast: options.englishOnly === true },
  );
  await page.route("**/functions/v1/**", (route) => {
    if (route.request().method() !== "GET") {
      generationCalls.push(route.request().url());
      return route.fulfill({
        status: 403,
        json: { error: "No generation during playback" },
      });
    }
    const url = new URL(route.request().url());
    const asset = url.searchParams.get("asset")!;
    requestedAssets.push(asset);
    return route.fulfill({ contentType: "audio/mpeg", body: mp3 });
  });
  await page.route("**/rest/v1/**", (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop()!;
    if (key === "guided_tour_public_list")
      return route.fulfill({ json: catalog });
    if (key === "guided_tour_published") {
      const id = route.request().postDataJSON().p_tour_id || tourId;
      manifestRequests.push(id);
      return route.fulfill({ json: manifests.get(id) || null });
    }
    if (key === "guided_tour_public_status")
      return route.fulfill({ json: { available: true } });
    if (key === "spatial_public_experience")
      return route.fulfill({
        json: {
          buildings: [
            {
              id: "b1",
              name: "ConnectLabs",
              public_published: options.browserSpeech ? undefined : true,
            },
          ],
          floors: [
            {
              id: "f7",
              building_id: "b1",
              name: "Level 7",
              floor_number: 7,
              public_published: options.browserSpeech ? undefined : true,
            },
          ],
          scans: [
            {
              id: "scan",
              building_id: "b1",
              model_id: "model123456",
              name: "ConnectLabs",
              original_url: "https://my.matterport.com/show/?m=model123456",
            },
          ],
          scan_floors: [{ scan_id: "scan", floor_id: "f7", building_id: "b1" }],
          spaces: [],
          equipment: [],
          room_viewpoints: [],
          markers: [],
          companies: [],
          occupancies: [],
          blueprints: [],
          polygons: [],
          room_polygons: [],
          building_experiences: [],
          space_categories: [],
          space_types: [],
        },
      });
    return route.fulfill({ json: [] });
  });
  await mockMatterport(page);
  await page.goto(
    "/experience?tourPreview=1" + (options.kiosk ? "&kiosk=1" : ""),
  );
  if (showBuildingExterior)
    await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-narration-retained", "true"),
  );
  if (options.multipleTours) expect(manifestRequests).toEqual([]);
  await expect(page.locator(".viewer-guided-tour-launcher")).toHaveCount(0);
  {
    if (options.interfaceLanguage) {
      await page
        .locator(".language-selector select")
        .first()
        .selectOption(options.interfaceLanguage, { force: true });
      await expect(page.locator("html")).toHaveAttribute(
        "lang",
        options.interfaceLanguage,
      );
    }
    if (options.interfaceLanguage) {
      const tools = page.getByRole("button", {
        name: "Abrir herramientas del visor",
        exact: true,
      });
      if (await tools.isVisible()) await tools.click();
    } else await openViewerTools(page);
    await page
      .getByRole("button", {
        name: options.interfaceLanguage ? "Visitas guiadas" : "Guided tours",
        exact: true,
      })
      .click();
  }
  const player = page.locator(".published-guided-tour-player");
  await expect(player).toBeVisible();
  if (options.startFromControls)
    await player
      .getByRole("button", { name: "Start Guided Tour", exact: true })
      .click();
  return {
    player,
    frame,
    requestedAssets,
    generationCalls,
    catalog,
    manifests,
    manifestRequests,
  };
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
])
  test(`${viewport.width}px: the existing viewer controls start the tour without a floating card`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const { player, frame, requestedAssets, generationCalls } = await fixture(
      page,
      { englishOnly: true, startFromControls: true },
    );
    await expect(
      player.getByRole("heading", { name: "C-3", exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => requestedAssets.includes(assetId(1, 0, 0)))
      .toBe(true);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(
      await page.evaluate(
        () => (window as any).__narrationAudioInstances.length,
      ),
    ).toBe(1);
    expect(generationCalls).toEqual([]);
    await expect(frame).toHaveAttribute("data-narration-retained", "true");
  });

test("English-only narration stays unavailable in Spanish without reloading the viewer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { player, frame, requestedAssets } = await fixture(page, {
    englishOnly: true,
    interfaceLanguage: "es",
  });
  await expect(player).toHaveAttribute("lang", "es");
  await expect(
    player.getByText(/Esta visita aún no está disponible/),
  ).toBeVisible();
  await expect(
    player.getByRole("button", { name: "Iniciar visita guiada" }),
  ).toBeDisabled();
  expect(requestedAssets).toEqual([]);
  await page
    .locator(".language-selector select")
    .first()
    .selectOption("en", { force: true });
  await expect(
    player.getByRole("button", { name: "Start Guided Tour" }),
  ).toBeEnabled();
  await player.getByRole("button", { name: "Start Guided Tour" }).click();
  await expect(
    player.getByRole("heading", { name: "C-3", exact: true }),
  ).toBeVisible();
  await expect.poll(() => requestedAssets.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
  await expect(frame).toHaveAttribute("data-narration-retained", "true");
});

test("global language switches all seven published tracks at the current stop", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { player, frame, requestedAssets } = await fixture(page);
  await player.getByRole("button", { name: "Start Guided Tour" }).click();
  await expect(
    player.getByRole("heading", { name: "C-1 en-US" }),
  ).toBeVisible();
  await player.getByRole("button", { name: "Pause" }).click();
  await player.getByRole("button", { name: "Mute" }).click();
  await player.locator('input[type="range"]').fill("0.35");
  const appLocales = ["en", "es", "fr", "ar", "zh-CN", "ja", "pt"];
  for (const [index, language] of TOUR_LANGUAGES.entries()) {
    await page
      .locator(".language-selector select")
      .first()
      .selectOption(appLocales[index], { force: true });
    await expect(player).toHaveAttribute("lang", appLocales[index]);
    await expect(player).toHaveAttribute(
      "dir",
      appLocales[index] === "ar" ? "rtl" : "ltr",
    );
    await expect(
      player.getByRole("heading", { name: `C-1 ${language}` }),
    ).toBeVisible();
    await expect(
      player.locator(".published-guided-tour-description"),
    ).toHaveText(`${language} description for stop 1`);
    await expect(player.locator('input[type="range"]')).toHaveValue("0.35");
    await expect(player.locator(".published-guided-tour-mute")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(frame).toHaveAttribute("data-narration-retained", "true");
    await expect(
      player.locator(".published-guided-tour-progress"),
    ).toContainText("1");
    await expect(
      player.locator(".published-guided-tour-progress"),
    ).toContainText("3");
    if (appLocales[index] === "ar") {
      const path = testInfo.outputPath("mobile-arabic.png");
      await page.screenshot({ path });
      await testInfo.attach("mobile-arabic-guided-tour.png", {
        path,
        contentType: "image/png",
      });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const desktopPath = testInfo.outputPath("desktop-portuguese.png");
  await page.screenshot({ path: desktopPath });
  await testInfo.attach("desktop-portuguese-guided-tour.png", {
    path: desktopPath,
    contentType: "image/png",
  });
  expect(
    requestedAssets.every((id) => id.startsWith("33333333-3333-4333-8333-")),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
});

test("browser speech uses translated text, locale, and matching voice for seven languages", async ({
  page,
}) => {
  const { player, frame } = await fixture(page, {
    multilingualBrowserSpeech: true,
  });
  await player.getByRole("button", { name: "Start Guided Tour" }).click();
  const appLocales = ["en", "es", "fr", "ar", "zh-CN", "ja", "pt"];
  const speechLocales = [
    "en-US",
    "es-ES",
    "fr-FR",
    "ar-SA",
    "zh-CN",
    "ja-JP",
    "pt-BR",
  ];
  const voices = [
    "Samantha",
    "Monica",
    "Audrey",
    "Laila",
    "Tingting",
    "Kyoko",
    "Luciana",
  ];
  for (const [index, language] of TOUR_LANGUAGES.entries()) {
    const cancellationsBefore = await page.evaluate(
      () => (window as any).__browserSpeechTest.cancelled,
    );
    await page
      .locator(".language-selector select")
      .first()
      .selectOption(appLocales[index], { force: true });
    if (index > 0)
      await expect
        .poll(() =>
          page.evaluate(() => (window as any).__browserSpeechTest.cancelled),
        )
        .toBeGreaterThan(cancellationsBefore);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as any).__browserSpeechTest.spokenDetails.at(-1),
        ),
      )
      .toMatchObject({
        text: `Approved ${language} female recording for stop 1.`,
        language: speechLocales[index],
        voice: voices[index],
      });
    await expect(
      player.getByRole("heading", { name: `C-1 ${language}` }),
    ).toBeVisible();
    await expect(frame).toHaveAttribute("data-narration-retained", "true");
  }
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
});

test("active narration survives inactivity; paused narration resumes the five-minute deadline", async ({
  page,
}) => {
  await page.clock.install();
  const { player } = await fixture(page, { multilingualBrowserSpeech: true });
  await player.getByRole("button", { name: "Start Guided Tour" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__browserSpeechTest.spoken.length),
    )
    .toBeGreaterThan(0);
  await page.clock.fastForward(300_001);
  await expect(player).toBeVisible();
  await player.getByRole("button", { name: "Pause" }).click();
  await expect(player.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.clock.runFor(200);
  await page.clock.fastForward(298_000);
  await expect(player).toBeVisible();
  await page.clock.fastForward(2_100);
  await expect(page.locator("main.experience")).toHaveCount(0);
});

for (const device of [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 834, height: 1194 },
  { name: "desktop", width: 1440, height: 900 },
  { name: "kiosk", width: 1920, height: 1080 },
]) {
  test(`${device.name}: seven languages and both voices use selected MP3s and retain one viewer/player`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(device);
    const { player, frame, requestedAssets, generationCalls } =
      await fixture(page);
    expect(requestedAssets).toEqual([]);
    await player
      .getByRole("button", { name: "Start Guided Tour", exact: true })
      .click();
    await expect
      .poll(() => requestedAssets.includes(assetId(1, 0, 0)))
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as any).__narrationAudioInstances[0]?.currentTime || 0,
        ),
      )
      .toBeGreaterThan(0);
    const englishScreenshot = testInfo.outputPath(
      `${device.name}-english-current.png`,
    );
    await page.screenshot({ path: englishScreenshot });
    await testInfo.attach(`${device.name}-english-current.png`, {
      path: englishScreenshot,
      contentType: "image/png",
    });
    for (const [voiceIndex, voice] of (["female", "male"] as const).entries()) {
      await player
        .locator(".published-guided-tour-choices select")
        .nth(1)
        .selectOption(voice);
      for (const [languageIndex, language] of TOUR_LANGUAGES.entries()) {
        await player
          .locator(".published-guided-tour-choices select")
          .first()
          .selectOption(language);
        const selected = assetId(1, languageIndex, voiceIndex);
        await expect.poll(() => requestedAssets.includes(selected)).toBe(true);
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                (window as any).__narrationAudioInstances[0]?.currentTime || 0,
            ),
          )
          .toBeGreaterThan(0);
        await expect(
          player.locator(".published-guided-tour-caption"),
        ).toHaveCount(0);
      }
    }
    expect(new Set(requestedAssets).size).toBe(14);
    expect(
      requestedAssets.every((asset) =>
        asset.startsWith("33333333-3333-4333-8333-0000000001"),
      ),
    ).toBe(true);
    await expect(frame).toHaveAttribute("data-narration-retained", "true");
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(
      await page.evaluate(
        () => (window as any).__narrationAudioInstances.length,
      ),
    ).toBe(1);
    expect(generationCalls).toEqual([]);
    const rotation = await page.evaluate(() => ({
      commands: (window as any).__testRelativeRotations.length,
      maxConcurrent: (window as any).__testMaxConcurrentRotations,
    }));
    expect(rotation.commands).toBeGreaterThan(0);
    expect(rotation.maxConcurrent).toBe(1);
    const bounds = await player.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(device.width);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(device.height);
    for (const control of [
      player.locator(".published-guided-tour-choices select").first(),
      player.locator(".published-guided-tour-choices select").nth(1),
      player.locator("header button"),
    ]) {
      expect(
        await control.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          );
          return hit === element || Boolean(hit && element.contains(hit));
        }),
      ).toBe(true);
    }
    const screenshotPath = testInfo.outputPath(`${device.name}-playback.png`);
    await page.screenshot({ path: screenshotPath });
    await testInfo.attach(`${device.name}-playback.png`, {
      path: screenshotPath,
      contentType: "image/png",
    });
    const reportPath = testInfo.outputPath(`${device.name}-network.json`);
    writeFileSync(
      reportPath,
      JSON.stringify(
        {
          testedAt: new Date().toISOString(),
          environment:
            "Chrome with real MP3 decoding; isolated Supabase responses and Matterport SDK",
          assets: [...new Set(requestedAssets)],
          startupAudioRequests: 0,
          audioPlayers: 1,
          matterportConnections: 1,
          generationCalls,
          rotation,
          bounds,
          viewport: device,
        },
        null,
        2,
      ),
    );
    await testInfo.attach(`${device.name}-network.json`, {
      path: reportPath,
      contentType: "application/json",
    });
    await player.locator("header button").click();
    await expect(player).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-narration-retained", "true");
    await expect(
      page.getByRole("button", {
        name: /Guided tours|Visita guiada|Visitas guiadas/i,
      }),
    ).toBeVisible();
  });
}

for (const width of [390, 1440])
  test(`${width}px browser speech: anonymous controls need no media`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const { player, requestedAssets, generationCalls } = await fixture(page, {
      englishOnly: true,
      browserSpeech: true,
      startFromControls: true,
    });
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).__browserSpeechTest.spoken.length),
      )
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Pause", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).__browserSpeechTest.paused),
      )
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Resume", exact: true }).click();
    await player.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(
      player.getByRole("button", { name: "Unmute", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await player.getByRole("button", { name: "Unmute", exact: true }).click();
    const beforeReplay = await page.evaluate(
      () => (window as any).__browserSpeechTest.spoken.length,
    );
    await player.getByRole("button", { name: "Replay tour stop" }).click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).__browserSpeechTest.spoken.length),
      )
      .toBeGreaterThan(beforeReplay);
    await player.getByRole("button", { name: "Next tour stop" }).click();
    await expect(
      player.getByRole("heading", { name: "paintaing", exact: true }),
    ).toBeVisible();
    await player.getByRole("button", { name: "Previous tour stop" }).click();
    await expect(
      player.getByRole("heading", { name: "C-3", exact: true }),
    ).toBeVisible();
    expect(requestedAssets).toEqual([]);
    expect(generationCalls).toEqual([]);
    await player.getByRole("button", { name: "Close guided tour" }).click();
    await expect(player).not.toBeVisible();
  });

for (const profile of [
  { width: 390, kiosk: false },
  { width: 768, kiosk: false },
  { width: 1440, kiosk: false },
  { width: 1920, kiosk: true },
]) {
  test(`${profile.width}px multiple published tours stay isolated${profile.kiosk ? " in kiosk" : ""}`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: profile.width, height: 1000 });
    const f = await fixture(page, {
      englishOnly: true,
      browserSpeech: true,
      multipleTours: true,
      kiosk: profile.kiosk,
    });
    const selector = () =>
      f.player.getByRole("combobox", { name: "Guided tour", exact: true });
    await expect(selector()).toHaveValue(tourId);
    await expect(selector().locator("option")).toHaveText([
      "Amenities Tour (7 stops)",
      "Equipment Tour (4 stops)",
    ]);
    await expect(
      f.player.getByRole("heading", { name: "Amenities Tour", exact: true }),
    ).toBeVisible();
    await expect(f.player).toContainText("About Amenities Tour");
    expect(f.manifestRequests).toEqual([tourId]);
    await f.player.locator("summary").click();
    await expect(f.player.locator("details button")).toHaveCount(7);
    await f.player
      .getByRole("button", { name: "Start Guided Tour", exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).__browserSpeechTest.spoken.length),
      )
      .toBeGreaterThan(0);
    const cancelled = await page.evaluate(
      () => (window as any).__browserSpeechTest.cancelled,
    );
    const equipment = "11111111-1111-4111-8111-111111111112";
    await selector().selectOption(equipment);
    await expect(
      f.player.getByRole("heading", { name: "Equipment Tour", exact: true }),
    ).toBeVisible();
    await expect(f.player).toContainText("About Equipment Tour");
    expect(
      await page.evaluate(() => (window as any).__browserSpeechTest.cancelled),
    ).toBeGreaterThan(cancelled);
    await f.player.locator("summary").click();
    await expect(f.player.locator("details button")).toHaveCount(4);
    await page.evaluate(() => {
      (window as any).__browserSpeechTest.finish = true;
      (window as any).__browserSpeechTest.spoken = [];
    });
    await f.player
      .getByRole("button", { name: "Start Guided Tour", exact: true })
      .click();
    await expect(
      f.player.getByText("Tour complete", { exact: true }),
    ).toBeVisible({ timeout: 45000 });
    expect(
      await page.evaluate(() => (window as any).__browserSpeechTest.spoken),
    ).toEqual(
      Array.from({ length: 4 }, (_, i) => `Equipment Tour narration ${i + 1}.`),
    );
    await selector().selectOption(tourId);
    await expect(
      f.player.getByRole("heading", { name: "Amenities Tour", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => {
      (window as any).__browserSpeechTest.spoken = [];
    });
    await f.player
      .getByRole("button", { name: "Start Guided Tour", exact: true })
      .click();
    await expect(
      f.player.getByText("Tour complete", { exact: true }),
    ).toBeVisible({ timeout: 45000 });
    expect(
      await page.evaluate(() => (window as any).__browserSpeechTest.spoken),
    ).toEqual(
      Array.from({ length: 7 }, (_, i) => `Amenities Tour narration ${i + 1}.`),
    );
    expect(f.manifestRequests).toEqual([tourId, equipment]);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    // Lightweight refresh adds and removes publications without loading all manifests.
    f.catalog.push({
      ...f.catalog[1],
      tourId: "11111111-1111-4111-8111-111111111113",
      title: "New published tour",
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(selector().locator("option")).toHaveCount(3);
    f.catalog.splice(0, 1); // Withdraw the currently selected Amenities publication.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      f.player.getByRole("heading", { name: "Equipment Tour", exact: true }),
    ).toBeVisible();
    await expect(selector()).toHaveValue(equipment);
    f.catalog.splice(1);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(selector()).toHaveCount(0);
    expect(f.manifestRequests).toEqual([tourId, equipment]);
    const zooms = await page.evaluate(() =>
      (window as any).__testZoom
        .filter((item: any) => item.kind === "tour")
        .map((item: any) => item.level),
    );
    expect(zooms).toHaveLength(0);
    expect(f.requestedAssets).toEqual([]);
    await expect(f.frame).toHaveAttribute("data-narration-retained", "true");
  });
}

test("authored close-up framing is not replaced by the wider tour default", async ({
  page,
}) => {
  await fixture(page, {
    englishOnly: true,
    browserSpeech: true,
    closeUp: true,
    startFromControls: true,
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__testZoom
          .filter((item: any) => item.kind === "tour")
          .map((item: any) => item.level),
      ),
    )
    .toContain(1.6);
  const zooms = await page.evaluate(() =>
    (window as any).__testZoom
      .filter((item: any) => item.kind === "tour")
      .map((item: any) => item.level),
  );
  expect(zooms.every((level: number) => level >= 1)).toBe(true);
});
