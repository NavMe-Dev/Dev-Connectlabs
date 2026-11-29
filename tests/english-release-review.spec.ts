import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
const contentHash = (track: any) =>
  createHash("sha256")
    .update(
      `[${[track.title, track.description, track.narration, track.audioDescription].map((value) => JSON.stringify(value || "")).join(", ")}]`,
    )
    .digest("hex");

test("three licensed English female recordings can be listened to and explicitly approved before an English-only publication request", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const directory = "artifacts/guided-tour-english-release";
  const source = JSON.parse(
    await readFile(`${directory}/source-snapshot.json`, "utf8"),
  );
  const recordings = await Promise.all(
    ["c-3", "paintaing", "r705"].map(async (folder) => {
      const metadata = JSON.parse(
        await readFile(`${directory}/licensed/${folder}/female.json`, "utf8"),
      );
      expect(metadata.license.status).toBe("permitted");
      const audio = await readFile(
        `${directory}/licensed/${folder}/female.mp3`,
      );
      return {
        metadata,
        audio,
        checksum: createHash("sha256").update(audio).digest("hex"),
      };
    }),
  );
  const rows = recordings.map(({ metadata, audio, checksum }, index) => ({
    id: `33333333-3333-4333-8333-${String(index + 1).padStart(12, "0")}`,
    tour_id: source.tour_id,
    stable_stop_id: metadata.stopId,
    language_code: "en-US",
    voice_profile: "female",
    script_sha256: metadata.scriptSha256,
    content_sha256: contentHash(source.stops[index].source_track),
    checksum,
    storage_bucket: "guided-tour-drafts",
    storage_path: `fixture/${index}/female.mp3`,
    media_type: "audio/mpeg",
    duration_ms: metadata.durationMs,
    byte_length: audio.length,
    captions: metadata.captions,
    file_verified_at: new Date().toISOString(),
    playback_validated_at: new Date().toISOString(),
    approval_status: "draft",
    license: metadata.license,
  }));
  const reviewRequests: unknown[] = [];
  const publicationRequests: any[] = [];
  let imports = 0;
  await page.route("**/functions/v1/guided-tour-media", async (route) => {
    expect(route.request().postDataJSON().action).toBe("import-prepared");
    imports++;
    await route.fulfill({ json: { prepared: true, assets: rows } });
  });
  await page.route("**/storage/v1/object/**", async (route) => {
    const index = Number(
      route
        .request()
        .url()
        .match(/fixture\/(\d+)\//)?.[1],
    );
    expect(Number.isInteger(index)).toBe(true);
    await route.fulfill({
      body: recordings[index].audio,
      contentType: "audio/mpeg",
    });
  });
  const versionId = "44444444-4444-4444-8444-444444444444";
  await page.route("**/rest/v1/rpc/**", async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    const body = route.request().postDataJSON();
    if (name === "guided_tour_list_media") return route.fulfill({ json: rows });
    if (name === "guided_tour_review_media") {
      const row = rows.find((row) => row.id === body.p_asset_id)!;
      expect(row).toBeTruthy();
      expect(body.p_approved).toBe(true);
      expect(body.p_expected_checksum).toBe(row.checksum);
      expect(body.p_expected_script_sha256).toBe(row.script_sha256);
      reviewRequests.push(body);
      Object.assign(row, {
        approval_status: "approved",
        approved_at: new Date().toISOString(),
        approved_by: "11111111-1111-4111-8111-111111111111",
      });
      return route.fulfill({ json: row });
    }
    if (name === "guided_tour_history") return route.fulfill({ json: [] });
    if (name === "guided_tour_validate") {
      expect(rows.every((row) => row.approval_status === "approved")).toBe(
        true,
      );
      expect(body.p_phased).toBe(true);
      expect(body.p_variants).toEqual([{ language: "en-US", voice: "female" }]);
      return route.fulfill({
        json: { ready: true, revision: source.draft_revision, blockers: [] },
      });
    }
    if (name === "guided_tour_publish") {
      publicationRequests.push(body);
      return route.fulfill({
        json: { status: "published", version_id: versionId, version_number: 1 },
      });
    }
    if (name === "guided_tour_published")
      return route.fulfill({
        json: {
          tourId: source.tour_id,
          versionId,
          versionNumber: 1,
          scanId: source.scan_id,
          modelId: source.model_id,
          mode: "complete",
          publishedAt: new Date().toISOString(),
          variants: [{ language: "en-US", voice: "female" }],
          stops: source.stops.map((stop: any, index: number) => ({
            ...stop.saved_stop,
            sequence: index + 1,
            variants: {
              "en-US": {
                female: {
                  ...stop.source_track,
                  assetId: rows[index].id,
                  scriptHash: rows[index].script_sha256,
                  durationMs: rows[index].duration_ms,
                  captions: rows[index].captions,
                },
              },
            },
          })),
        },
      });
    return route.fulfill({
      status: 403,
      json: { error: "Unexpected fixture operation" },
    });
  });
  await page.route("**/__english-owner-review-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;</script>',
    }),
  );
  await page.goto("/__english-owner-review-test");
  await page.evaluate(
    async (data) => {
      const module = "/tests/fixtures/english-release-review-harness.tsx";
      (await import(module)).mountEnglishReleaseReviewHarness(data);
    },
    {
      tourId: source.tour_id,
      buildingId: source.building_id,
      scanId: source.scan_id,
      modelId: source.model_id,
      revision: source.draft_revision,
      stops: source.stops.map((stop: any) => ({
        id: stop.id,
        title: stop.title,
        track: stop.source_track,
      })),
    },
  );
  const panel = page.getByRole("region", {
    name: /English female audio approval/,
  });
  for (let index = 0; index < 3; index++) {
    await page
      .getByRole("combobox", { name: "Review stop", exact: true })
      .selectOption(String(index));
    await expect(
      panel.getByRole("heading", {
        name: `English female audio · ${source.stops[index].title}`,
      }),
    ).toBeVisible();
    const approve = panel.getByRole("button", {
      name: "Approve Narration",
      exact: true,
    });
    await expect(approve).toBeDisabled();
    await panel
      .getByRole("checkbox", {
        name: /I confirm the documented voice usage rights/,
      })
      .check();
    await panel
      .getByRole("checkbox", { name: /I reviewed this English script/ })
      .check();
    await expect(approve).toBeDisabled();
    await panel.locator("audio").evaluate(async (audio: HTMLAudioElement) => {
      audio.defaultPlaybackRate = 8;
      audio.playbackRate = 8;
      await audio.play();
    });
    await expect(approve).toBeEnabled({ timeout: 15000 });
    await approve.click();
    await expect.poll(() => reviewRequests.length).toBe(index + 1);
  }
  expect(imports).toBe(0);
  await expect(
    page.getByText(
      "Enabled narration option: English (United States) · Female.",
    ),
  ).toBeVisible();
  expect(publicationRequests).toHaveLength(0);
  await page
    .getByRole("button", { name: "Check readiness to publish", exact: true })
    .click();
  const publish = page.getByRole("button", {
    name: "Confirm publication",
    exact: true,
  });
  await expect(publish).toBeDisabled();
  await page
    .getByRole("checkbox", {
      name: /I reviewed this revision and approve making this tour/,
    })
    .check();
  await publish.click();
  await expect.poll(() => publicationRequests.length).toBe(1);
  expect(publicationRequests[0].p_phased).toBe(true);
  expect(publicationRequests[0].p_variants).toEqual([
    { language: "en-US", voice: "female" },
  ]);
  await expect(
    page.getByText("Published version 1. Visitors use this approved snapshot."),
  ).toBeVisible();
  await writeFile(
    `${directory}/owner-review-ui-fixture-qa.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        scope:
          "Actual three licensed MP3s decoded in browser; owner authentication, media and publication API responses are isolated fixtures. No production approval or publication is performed.",
        preparedImports: imports,
        actualMp3Files: 3,
        acceleratedPlayback: 8,
        fixtureReviewRequests: reviewRequests.length,
        fixturePublicationVariants: publicationRequests[0].p_variants,
        productionApprovals: 0,
        productionPublication: 0,
        passed: true,
      },
      null,
      2,
    ),
  );
});
