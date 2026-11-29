import { test, expect, type Page } from "@playwright/test";
import type { GenerationJob } from "../src/lib/guided-tour-generation";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const hash = (script: string) =>
  createHash("sha256").update(script).digest("hex");
const sourceHash = hash("Welcome to C-3.");
const jobFor = (source_hash = sourceHash): GenerationJob => ({
  id: `job-${source_hash}`,
  stop_id: "C-3",
  source_hash,
  status: "queued",
  completed_units: 0,
  total_units: 2,
});

async function openHarness(page: Page, approval = false) {
  await page.route("**/__guided-tour-generation-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Generation UI QA</title><div id="root"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;</script>',
    }),
  );
  await page.goto("/__guided-tour-generation-test");
  await page.evaluate(async (approval) => {
    const module = "/tests/fixtures/guided-tour-generation-harness.tsx";
    const harness = await import(module);
    if (approval) harness.mountGuidedTourApprovalHarness();
    else harness.mountGuidedTourGenerationHarness();
  }, approval);
}

test("saved descriptions generate automatically after debounce with one English female request", async ({
  page,
}) => {
  let jobs: GenerationJob[] = [];
  const generated: Record<string, unknown>[] = [];
  await page.route("**/functions/v1/guided-tour-generation", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "generate") {
      generated.push(body);
      const job = jobFor(body.sourceHash);
      jobs.unshift(job);
      return route.fulfill({ json: { job, reused: false } });
    }
    return route.fulfill({ json: { enabled: true, configured: true, jobs } });
  });
  await openHarness(page);
  await expect.poll(() => generated.length).toBe(1);
  const description = page.getByRole("textbox", {
    name: "Description",
    exact: true,
  });
  await description.fill("A changed description.");
  await expect(page.getByLabel("Description saving status")).toHaveText(
    "Saving description…",
  );
  await description.fill("A changed description with more detail.");
  expect(generated).toHaveLength(1);
  await expect.poll(() => generated.length).toBe(2);
  expect(generated[1]).toMatchObject({
    action: "generate",
    voice: "female",
    language: "en-US",
    stopId: "C-3",
    sourceHash: hash("A changed description with more detail."),
  });
  expect(generated[1]).not.toHaveProperty("script");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("Description saving status")).toHaveText(
    "Description saved",
  );
  expect(generated).toHaveLength(2);
  await expect(
    page.getByRole("button", { name: "Generate Audio", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Load prepared narration", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveCount(0);
});

test("disabled backend reports the actual reason and reconnect queues the saved description", async ({
  page,
}) => {
  let enabled = false;
  let generated = 0;
  let jobs: GenerationJob[] = [];
  await page.route("**/functions/v1/guided-tour-generation", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "generate") {
      generated++;
      jobs = [jobFor()];
      return route.fulfill({ json: { job: jobs[0], reused: false } });
    }
    return route.fulfill({
      json: {
        enabled,
        configured: enabled,
        reason: "The worker voice rights configuration is missing.",
        jobs,
      },
    });
  });
  await openHarness(page);
  await expect(page.getByLabel("Audio generation status")).toHaveText(
    "The worker voice rights configuration is missing.",
  );
  await expect(
    page.getByRole("button", { name: "Regenerate Audio" }),
  ).toBeDisabled();
  expect(generated).toBe(0);
  enabled = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => generated).toBe(1);
});

test("an offline worker accepts one durable job and completion resumes the audio refresh", async ({
  page,
}) => {
  let jobs: GenerationJob[] = [];
  let online = false;
  let generated = 0;
  await page.route("**/functions/v1/guided-tour-generation", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "generate") {
      generated++;
      jobs = [jobFor()];
      return route.fulfill({ json: { job: jobs[0], reused: false } });
    }
    return route.fulfill({
      json: {
        enabled: true,
        configured: true,
        worker: { online, provider: "local-chatterbox" },
        jobs,
      },
    });
  });
  await openHarness(page);
  await expect(page.getByLabel("Audio generation status")).toContainText(
    "Generation worker offline",
  );
  await expect.poll(() => generated).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  expect(generated).toBe(1);
  online = true;
  jobs = [{ ...jobs[0], status: "completed", completed_units: 2 }];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("Completed refreshes")).toHaveText("1");
  await expect(page.getByLabel("Audio generation status")).toHaveText(
    "Audio ready for review",
  );
  expect(generated).toBe(1);
});

test("a completed matching recording is reused and editing never shows the old job as current", async ({
  page,
}) => {
  let jobs: GenerationJob[] = [
    { ...jobFor(), status: "completed", completed_units: 2 },
  ];
  const generated: Record<string, unknown>[] = [];
  await page.route("**/functions/v1/guided-tour-generation", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "generate") {
      generated.push(body);
      const job = jobFor(body.sourceHash);
      jobs = [job, ...jobs];
      return route.fulfill({ json: { job, reused: false } });
    }
    return route.fulfill({ json: { enabled: true, configured: true, jobs } });
  });
  await openHarness(page);
  await expect(page.getByLabel("Audio generation status")).toHaveText(
    "Audio ready for review",
  );
  expect(generated).toHaveLength(0);
  await page
    .getByRole("textbox", { name: "Description", exact: true })
    .fill("New saved description.");
  await expect(page.getByLabel("Audio generation status")).toHaveText(
    "Audio will update after the description is saved.",
  );
  await page.getByRole("button", { name: "Save English script" }).focus();
  await expect.poll(() => generated.length).toBe(1);
  expect(generated[0].sourceHash).toBe(hash("New saved description."));
});

test("ambiguous automatic queue responses retry the same request identifier", async ({
  page,
}) => {
  await page.clock.install();
  const generated: Record<string, unknown>[] = [];
  let jobs: GenerationJob[] = [];
  await page.route("**/functions/v1/guided-tour-generation", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "status")
      return route.fulfill({ json: { enabled: true, configured: true, jobs } });
    generated.push(body);
    if (generated.length === 1)
      return route.fulfill({
        status: 503,
        json: { error: "Connection interrupted; retrying is safe." },
      });
    jobs = [jobFor()];
    return route.fulfill({ json: { job: jobs[0], reused: true } });
  });
  await openHarness(page);
  await expect.poll(() => generated.length).toBe(1);
  await expect(
    page.getByText("Connection interrupted; retrying is safe."),
  ).toBeVisible();
  await page.clock.runFor(10_001);
  await expect.poll(() => generated.length).toBe(2);
  expect(generated[0].requestId).toBe(generated[1].requestId);
});

test("matching saved audio appears automatically and each replacement requires listening and rights approval", async ({
  page,
}) => {
  const tone = await readFile(
    new URL("./fixtures/narration-tone.mp3", import.meta.url),
  );
  const checksum = createHash("sha256").update(tone).digest("hex");
  let assets: Record<string, unknown>[] = [];
  let preparedImports = 0;
  let reviewRequests = 0;
  await page.route("**/rest/v1/rpc/guided_tour_list_media", (route) =>
    route.fulfill({ json: assets }),
  );
  await page.route("**/rest/v1/rpc/guided_tour_review_media", (route) => {
    reviewRequests++;
    return route.fulfill({
      json: {
        ...assets[0],
        approval_status: "approved",
        approved_at: new Date().toISOString(),
        approved_by: "owner",
      },
    });
  });
  await page.route("**/functions/v1/guided-tour-media", (route) => {
    preparedImports++;
    return route.fulfill({ json: {} });
  });
  await page.route("**/storage/v1/object/**", (route) =>
    route.fulfill({ body: tone, contentType: "audio/mpeg" }),
  );
  await openHarness(page, true);
  await expect(page.locator("audio")).toHaveCount(0);
  const asset = {
    id: "first-recording",
    tour_id: "11111111-1111-4111-8111-111111111111",
    stable_stop_id: "C-3",
    language_code: "en-US",
    voice_profile: "female",
    script_sha256: sourceHash,
    checksum,
    storage_bucket: "guided-tour-drafts",
    storage_path: "building/tour/first.mp3",
    media_type: "audio/mpeg",
    duration_ms: 288,
    byte_length: tone.length,
    captions: [{ startMs: 0, endMs: 288, text: "Welcome to C-3." }],
    approval_status: "draft",
    file_verified_at: "2026-11-27T12:00:00Z",
    playback_validated_at: "2026-11-27T12:00:00Z",
    license: {
      status: "permitted",
      evidence: "Fixture permission",
      provider: "Fixture stock female",
    },
  };
  assets = [asset];
  await page
    .getByRole("button", { name: "Simulate completed generation" })
    .click();
  await expect(page.locator("audio")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Load prepared narration", exact: true }),
  ).toHaveCount(0);
  await page.getByText("Captions and voice rights", { exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Generated captions" }),
  ).toContainText("Welcome to C-3.");
  const approve = page.getByRole("button", {
    name: "Approve Narration",
    exact: true,
  });
  await page
    .getByRole("checkbox", {
      name: /I confirm the documented voice usage rights/,
    })
    .check();
  await page
    .getByRole("checkbox", { name: /I reviewed this English script/ })
    .check();
  await expect(approve).toBeDisabled();
  await page
    .locator("audio")
    .evaluate(async (audio: HTMLAudioElement) => audio.play());
  await expect(approve).toBeEnabled();
  assets = [
    {
      ...asset,
      id: "replacement-recording",
      storage_path: "building/tour/replacement.mp3",
    },
    asset,
  ];
  await page
    .getByRole("button", { name: "Simulate completed generation" })
    .click();
  await expect(
    page.getByRole("checkbox", { name: /I reviewed this English script/ }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("checkbox", {
      name: /I confirm the documented voice usage rights/,
    }),
  ).not.toBeChecked();
  await expect(approve).toBeDisabled();
  await expect(page.locator("audio")).toBeVisible();
  await page
    .getByLabel("Saved description")
    .fill("Changed script has no current recording.");
  await expect(page.locator("audio")).toHaveCount(0);
  await expect(approve).toHaveCount(0);
  expect(preparedImports).toBe(0);
  expect(reviewRequests).toBe(0);
});
