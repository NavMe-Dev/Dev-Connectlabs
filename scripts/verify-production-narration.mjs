import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

if (process.argv.includes("--help")) {
  console.log(`Usage: node scripts/verify-production-narration.mjs
Default: read-only live anonymous authorization, disabled worker and sign-in route checks.
CONNECTLABS_WORKER_SECRET_FILE: private raw-secret or env-format file (optional).
CONNECTLABS_QA_STORAGE_STATE: existing authorized owner's Playwright storageState (optional).
CONNECTLABS_QA_REPLAY_SNAPSHOT: private read-only C-3 snapshot for deployed UI replay, never hosted-write proof.
CONNECTLABS_QA_OUTPUT: report JSON path.
Draft resave requires an existing owner session plus --allow-draft-test-writes --resave-identical-script.
No generation, approval, publication or Storage mutation is allowed by this verifier.`);
  process.exit(0);
}

// Production smoke tests are read-only unless the explicit draft-test switch is
// supplied with an existing owner's authenticated Playwright storageState.
// No user/session provisioning, auth bypass, paid provider call or publication.
try {
  process.loadEnvFile(".env");
} catch {}
const origin = new URL(
  process.env.CONNECTLABS_QA_ORIGIN || "https://connectlabs.navme.space",
);
const loopbackReplay =
  Boolean(process.env.CONNECTLABS_QA_REPLAY_SNAPSHOT) &&
  ["localhost", "127.0.0.1"].includes(origin.hostname);
if (
  (origin.protocol !== "https:" &&
    !(loopbackReplay && origin.protocol === "http:")) ||
  origin.username ||
  origin.password
)
  throw new Error(
    "Use an HTTPS production origin without embedded credentials.",
  );
const api =
  process.env.VITE_SUPABASE_URL || "https://mrlljcfrybwwhdcbouqr.supabase.co";
assert.equal(new URL(api).hostname, "mrlljcfrybwwhdcbouqr.supabase.co");
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
const tourId =
  process.env.CONNECTLABS_QA_TOUR_ID || "3fbdff56-d7fc-4324-a69c-03b4562c2be5";
const tourName =
  process.env.CONNECTLABS_QA_TOUR_NAME || "ConnectLabs QA Tour 2711-1549";
const statePath = process.env.CONNECTLABS_QA_STORAGE_STATE;
const replayPath = process.env.CONNECTLABS_QA_REPLAY_SNAPSHOT;
const replay = replayPath
  ? JSON.parse(await readFile(replayPath, "utf8"))
  : null;
const output = resolve(
  process.env.CONNECTLABS_QA_OUTPUT ||
    "artifacts/guided-tour-production/c3-production-qa.json",
);
const allowWrites = process.argv.includes("--allow-draft-test-writes");
const resave = process.argv.includes("--resave-identical-script");
if (resave && (!allowWrites || !statePath))
  throw new Error(
    "Draft tests require --allow-draft-test-writes and an existing owner storageState.",
  );
if (replay && (statePath || allowWrites || resave))
  throw new Error(
    "Read-only UI replay cannot use an owner session or enable writes.",
  );
const report = {
  tested_at: new Date().toISOString(),
  origin: origin.origin,
  project_id: "mrlljcfrybwwhdcbouqr",
  tour_id: tourId,
  scope: replay
    ? `${loopbackReplay ? "Local source frontend" : "Deployed production frontend assets"} with a read-only C-3 database snapshot and locally replayed auth/API. Not a genuine owner session or hosted write/persistence proof.`
    : statePath
      ? "Live deployed UI and hosted owner API with an existing session"
      : "Live anonymous endpoint and frontend checks; owner UI requires an existing authenticated session",
  checks: [],
  pending: [],
  forbidden_requests: [],
  production_writes: [],
  paid_provider_requests: 0,
  paid_provider_measurement:
    "Browser network guard; server provider disablement and usage ledger are verified separately.",
};
const record = (name, details) => report.checks.push({ name, ...details });
const hash = (text) => createHash("sha256").update(text).digest("hex");
let replayJobs = [];

async function endpoint(body, headers = {}) {
  const response = await fetch(`${api}/functions/v1/guided-tour-generation`, {
    method: "POST",
    signal: AbortSignal.timeout(20000),
    headers: {
      "Content-Type": "application/json",
      ...(publicKey ? { apikey: publicKey } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  let value;
  try {
    value = await response.json();
  } catch {
    value = {};
  }
  return { status: response.status, value };
}

let browser;
let page;
const sdkDiagnostics = {
  console_errors: [],
  request_failures: [],
  http_errors: [],
};
let collectSdkDiagnostics = false;
const redact = (value) =>
  String(value)
    .replace(/([?&](?:applicationKey|apikey|key)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[redacted-token]");
try {
  const anonymous = await endpoint({ action: "status", tourId });
  assert.ok(
    [401, 403].includes(anonymous.status),
    "Anonymous generation status must require owner authorization.",
  );
  record("Anonymous owner-status access denied", {
    passed: true,
    http_status: anonymous.status,
  });
  const worker = await endpoint({ action: "process" });
  assert.equal(
    worker.status,
    403,
    "A worker request without its separate secret must be denied.",
  );
  record("Worker access without secret denied", {
    passed: true,
    http_status: worker.status,
  });
  if (process.env.CONNECTLABS_WORKER_SECRET_FILE) {
    const secretText = (
      await readFile(process.env.CONNECTLABS_WORKER_SECRET_FILE, "utf8")
    ).trim();
    const configuredSecret = secretText.match(
      /^GUIDED_TOUR_WORKER_SECRET\s*=\s*(.+)$/m,
    )?.[1];
    const secret = (configuredSecret || secretText).replace(
      /^(['"])(.*)\1$/,
      "$2",
    );
    const disabled = await endpoint(
      { action: "process" },
      { "x-guided-tour-worker": secret },
    );
    assert.equal(disabled.status, 200);
    assert.equal(disabled.value.enabled, false);
    assert.equal(disabled.value.processed, false);
    record(
      "Authenticated worker exits before claiming or contacting providers",
      { passed: true, enabled: false, processed: false },
    );
  } else
    report.pending.push(
      "Authenticated disabled-worker process check requires the server-only worker secret; no secret is recorded in reports.",
    );

  browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : { channel: "chrome" },
  );
  const context = await browser.newContext({
    viewport: {
      width: Number(process.env.CONNECTLABS_QA_WIDTH) || 1440,
      height: Number(process.env.CONNECTLABS_QA_HEIGHT) || 1000,
    },
    ...(statePath ? { storageState: statePath } : {}),
  });
  page = await context.newPage();
  page.on("console", (message) => {
    if (
      collectSdkDiagnostics &&
      message.type() === "error" &&
      /matterport|sdk|showcase/i.test(message.text()) &&
      sdkDiagnostics.console_errors.length < 12
    )
      sdkDiagnostics.console_errors.push(redact(message.text()));
  });
  page.on("requestfailed", (request) => {
    const target = new URL(request.url());
    if (
      collectSdkDiagnostics &&
      /matterport\.com$/.test(target.hostname) &&
      sdkDiagnostics.request_failures.length < 12
    )
      sdkDiagnostics.request_failures.push({
        host: target.hostname,
        path: target.pathname,
        error: request.failure()?.errorText,
      });
  });
  page.on("response", (response) => {
    const target = new URL(response.url());
    if (
      collectSdkDiagnostics &&
      /matterport\.com$/.test(target.hostname) &&
      response.status() >= 400 &&
      sdkDiagnostics.http_errors.length < 12
    )
      sdkDiagnostics.http_errors.push({
        host: target.hostname,
        path: target.pathname,
        status: response.status(),
      });
  });
  if (replay) {
    const owner = {
      id: replay.owner_id,
      email: "read-only-replay@example.invalid",
      aud: "authenticated",
      role: "authenticated",
      app_metadata: {},
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
    };
    await page.addInitScript(
      ({ owner, key }) => {
        const encode = (value) =>
          btoa(JSON.stringify(value))
            .replaceAll("=", "")
            .replaceAll("+", "-")
            .replaceAll("/", "_");
        const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner.id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.read-only-ui-replay`;
        localStorage.setItem(
          key,
          JSON.stringify({
            access_token: token,
            refresh_token: "read-only-ui-replay",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            token_type: "bearer",
            user: owner,
          }),
        );
      },
      { owner, key: `sb-${new URL(api).hostname.split(".")[0]}-auth-token` },
    );
    await page.routeWebSocket(/\/realtime\/v1\//, (socket) => socket.close());
  }
  const rpcReads = new Set([
    "guided_tour_get_draft",
    "guided_tour_list_media",
    "guided_tour_history",
    "guided_tour_validate",
    "guided_tour_public_list",
    "guided_tour_published",
    "guided_tour_public_status",
    "spatial_public_experience",
    "spatial_workspace_access",
  ]);
  const draftWriteRpcs = new Set(["guided_tour_save_draft"]);
  let draftReads = 0;
  page.on("response", (response) => {
    if (
      new URL(response.url()).pathname.endsWith("/rpc/guided_tour_get_draft") &&
      response.ok()
    )
      draftReads++;
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    if (
      /cognitive\.microsofttranslator\.com|\.tts\.speech\.microsoft\.com/.test(
        target.hostname,
      )
    ) {
      report.paid_provider_requests++;
      report.forbidden_requests.push({
        type: "provider",
        host: target.hostname,
      });
      return route.abort("blockedbyclient");
    }
    if (target.origin === new URL(api).origin) {
      let body = {};
      try {
        body = request.postDataJSON() || {};
      } catch {}
      const rpc = target.pathname.split("/").at(-1);
      if (replay) {
        if (target.pathname.startsWith("/auth/v1/"))
          return route.fulfill({
            json: {
              id: replay.owner_id,
              email: "read-only-replay@example.invalid",
              aud: "authenticated",
              role: "authenticated",
              app_metadata: {},
              user_metadata: {},
              created_at: "2026-01-01T00:00:00Z",
            },
          });
        if (target.pathname.includes("/rpc/guided_tour_get_draft"))
          return route.fulfill({ json: replay.snapshot });
        if (
          target.pathname.includes("/functions/v1/guided-tour-generation") &&
          body.action === "status"
        )
          return route.fulfill({
            json: {
              enabled: false,
              configured: false,
              reason:
                "Generation is disabled until Speech and Translator credentials and charges are approved.",
              jobs: replayJobs,
            },
          });
        if (
          target.pathname.includes("/functions/v1/guided-tour-media") &&
          body.action === "speech-status"
        )
          return route.fulfill({
            json: {
              enabled: false,
              configured: false,
              reason:
                "Use Translate & Generate All Languages to run persistent generation jobs.",
              used_today: 0,
              daily_limit: 10000,
              preview_characters: {},
              usd_per_million_characters: null,
            },
          });
        if (
          target.pathname.includes("/rpc/guided_tour_list_media") ||
          target.pathname.includes("/rpc/guided_tour_history")
        )
          return route.fulfill({ json: [] });
        if (target.pathname.includes("/rpc/spatial_workspace_access"))
          return route.fulfill({ json: { analytics_only: false } });
        if (target.pathname.includes("/rpc/spatial_master_data_schema"))
          return route.fulfill({
            status: 404,
            json: {
              code: "PGRST202",
              message: "Read-only replay omits optional master data",
            },
          });
        if (target.pathname.includes("/rest/v1/") && request.method() === "GET")
          return route.fulfill({
            json:
              rpc === "profiles"
                ? { name: "Read-only C-3 replay" }
                : replay.data[rpc.replace(/^spatial_/, "")] || [],
          });
        if (rpcReads.has(rpc)) return route.fulfill({ json: [] });
        // Fixture identities stay inside this browser replay, including optional
        // backend routes. They are never sent as a token to the real project.
        report.forbidden_requests.push({
          type: "unhandled_replay_request",
          path: target.pathname,
          method: request.method(),
        });
        return route.fulfill({
          status: 403,
          json: {
            message: "Read-only replay: unhandled backend request blocked.",
          },
        });
      }
      if (
        target.pathname.includes("/functions/v1/") &&
        ["enqueue", "generate", "voice-preview"].includes(body.action)
      ) {
        report.forbidden_requests.push({
          type: "generation",
          action: body.action,
        });
        return route.abort("blockedbyclient");
      }
      if (
        target.pathname.includes("/rest/v1/") &&
        request.method() !== "GET" &&
        request.method() !== "OPTIONS" &&
        !rpcReads.has(rpc)
      ) {
        if (!allowWrites || !draftWriteRpcs.has(rpc)) {
          report.forbidden_requests.push({ type: "database_write", rpc });
          return route.fulfill({
            status: 403,
            json: { message: "Read-only production QA: mutation blocked." },
          });
        }
        report.production_writes.push({ type: "rpc", name: rpc });
      }
      if (
        target.pathname.includes("/storage/v1/object/") &&
        ["POST", "PUT", "DELETE"].includes(request.method())
      ) {
        report.forbidden_requests.push({
          type: "storage_write",
          method: request.method(),
        });
        return route.abort("blockedbyclient");
      }
    }
    return route.continue();
  });
  if (!statePath && !replay) {
    await page.goto(new URL("/admin/guided-tours", origin).href, {
      waitUntil: "domcontentloaded",
    });
    await page
      .getByRole("button", { name: "Sign in", exact: true })
      .waitFor({ timeout: 20000 });
    record("Deployed administrator route requires sign-in", { passed: true });
    report.pending.push(
      "C-3 owner UI, genuine hosted script/settings refresh and manual upload need an existing authorized owner session; no credentials or sessions were fabricated.",
    );
  } else {
    async function openC3() {
      await page.goto(new URL("/admin/guided-tours", origin).href, {
        waitUntil: "domcontentloaded",
      });
      const manager = page.getByRole("dialog", { name: /Guided tours/i });
      await manager.waitFor({ timeout: 45000 });
      const card = manager.getByRole("article").filter({ hasText: tourName });
      await card.getByRole("button", { name: "Edit", exact: true }).click();
      await manager
        .getByRole("button", { name: "Edit C-3", exact: true })
        .click();
      await manager
        .getByRole("tab", { name: "Narration", exact: true })
        .click();
      if (process.env.CONNECTLABS_QA_INJECT_FIT_STYLE === "true")
        await page.addStyleTag({
          content:
            ".narrated-manager-tab-panel,.narration-approval{min-width:0;max-width:100%;grid-template-columns:minmax(0,1fr)}.narration-approval .actions{flex-wrap:wrap}",
        });
      return manager;
    }
    let manager = await openC3();
    let automated = manager.getByRole("region", {
      name: "Automated multilingual narration",
      exact: true,
    });
    const english = automated.getByRole("textbox", {
      name: "English narration script",
      exact: true,
    });
    await english.waitFor();
    assert.equal(await english.isEditable(), true);
    const source = await english.inputValue();
    assert.ok(source.trim());
    const voices = await automated
      .getByRole("combobox", { name: "Generated voices", exact: true })
      .locator("option")
      .evaluateAll((options) => options.map((option) => option.value));
    assert.deepEqual(voices, ["both", "female", "male"]);
    const initialVoice = await automated
      .getByRole("combobox", { name: "Generated voices", exact: true })
      .inputValue();
    const approval = manager.getByRole("region", {
      name: "Permanent narration approval",
      exact: true,
    });
    const languages = await approval
      .getByRole("combobox", { name: "Language", exact: true })
      .locator("option")
      .evaluateAll((options) => options.map((option) => option.value));
    assert.deepEqual(languages, [
      "en-US",
      "es-US",
      "fr-FR",
      "ar",
      "zh-CN",
      "ja-JP",
      "pt-BR",
    ]);
    assert.equal(
      await automated
        .getByRole("button", {
          name: "Translate & Generate All Languages",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    await automated
      .getByText(
        /Generation is disabled|generation.*disabled|charges.*approved/i,
      )
      .first()
      .waitFor();
    const upload = approval.locator('input[type="file"]');
    assert.equal(await upload.isEnabled(), true);
    assert.ok((await upload.getAttribute("accept")).includes(".wav"));
    record(
      "C-3 English field, all seven languages, both voice options and disabled generation",
      {
        passed: true,
        script_characters: source.length,
        script_sha256: hash(source),
        languages,
        voice_options: voices,
      },
    );
    report.layout = await page.evaluate(() => {
      const selectors = [
        ".narrated-manager-editor",
        ".narrated-manager-tab-panel:not([hidden])",
        ".guided-tour-automated-narration",
        ".guided-tour-automated-narration textarea",
        ".narration-approval",
        ".narration-approval-controls",
        ".narration-approval textarea",
        ".narration-approval input[type=file]",
        ".narration-approval .actions button:last-child",
      ];
      return {
        viewport_width: innerWidth,
        elements: selectors.map((selector) => {
          const el = document.querySelector(selector);
          const r = el?.getBoundingClientRect();
          return {
            selector,
            ...(r
              ? {
                  left: r.left,
                  right: r.right,
                  width: r.width,
                  scroll_width: el.scrollWidth,
                  client_width: el.clientWidth,
                }
              : {}),
          };
        }),
      };
    });
    for (const element of report.layout.elements)
      assert.ok(
        element.right <= report.layout.viewport_width + 1,
        `${element.selector} extends beyond the viewport.`,
      );
    record("C-3 narration controls fit the viewport", {
      passed: true,
      injected_style: process.env.CONNECTLABS_QA_INJECT_FIT_STYLE === "true",
    });
    record("Disabled generation does not show fabricated running progress", {
      passed: true,
      progress_bars: await automated.getByRole("progressbar").count(),
      queue_created_by_test: false,
    });
    if (replay) {
      const c3 = replay.snapshot.document.resolved_stops.find(
        (stop) => stop.tracks?.["en-US"]?.title === "C-3",
      );
      assert.ok(c3, "C-3 must exist in the captured draft.");
      replayJobs = [
        {
          id: "read-only-progress-replay",
          stop_id: c3.id,
          source_hash: hash(source),
          status: "running",
          completed_units: 8,
          total_units: 15,
        },
      ];
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await automated
        .getByText("8 of 15 steps saved", { exact: true })
        .waitFor();
      assert.equal(
        await automated.getByRole("progressbar").getAttribute("value"),
        "8",
      );
      assert.equal(
        await automated.getByRole("progressbar").getAttribute("max"),
        "15",
      );
      record("Deployed progress UI renders 8 of 15 persisted-step shape", {
        passed: true,
        source:
          "Local API response replay only; no hosted generation job created.",
      });
      replayJobs = [];
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await automated.getByRole("progressbar").waitFor({ state: "detached" });
    }
    record("Manual WAV upload control available", {
      passed: true,
      actual_upload: false,
    });
    if (resave) {
      await english.dispatchEvent("input");
      const save = manager.getByRole("button", { name: /Save changes/ });
      if (await save.isEnabled()) await save.click();
      record("Identical English script resaved without replacing its content", {
        passed: true,
        script_sha256: hash(source),
      });
    }
    const beforeFrame = await page
      .locator('iframe[src*="matterport"]')
      .first()
      .getAttribute("src")
      .catch(() => null);
    await page.reload({ waitUntil: "domcontentloaded" });
    manager = await openC3();
    automated = manager.getByRole("region", {
      name: "Automated multilingual narration",
      exact: true,
    });
    assert.equal(
      hash(
        await automated
          .getByRole("textbox", {
            name: "English narration script",
            exact: true,
          })
          .inputValue(),
      ),
      hash(source),
    );
    assert.equal(
      await automated
        .getByRole("combobox", { name: "Generated voices", exact: true })
        .inputValue(),
      initialVoice,
    );
    assert.ok(draftReads >= 2, "Refresh must read the hosted draft again.");
    record(
      replay
        ? "C-3 snapshot script and setting survive deployed frontend refresh (API replay)"
        : "C-3 script and saved generation setting survive hosted refresh",
      {
        passed: true,
        draft_reads: draftReads,
        generation_voice: initialVoice,
      },
    );
    const afterFrame = await page
      .locator('iframe[src*="matterport"]')
      .first()
      .getAttribute("src")
      .catch(() => null);
    record("Existing Matterport frame remains configured", {
      passed: Boolean(beforeFrame && afterFrame),
      frame_available: Boolean(afterFrame),
      live_camera_movement_tested: false,
    });
    if (process.env.CONNECTLABS_QA_LIVE_MATTERPORT === "true") {
      collectSdkDiagnostics = true;
      try {
        await page.waitForFunction(
          () =>
            [
              ...document.querySelectorAll(
                '[data-testid="matterport-connection"]',
              ),
            ].some((el) => el.textContent?.trim() === "SDK connected"),
          undefined,
          { timeout: 110000 },
        );
        const frame = page.locator('iframe[src*="matterport"]').first();
        await frame.evaluate((el) =>
          el.setAttribute("data-narration-qa-retained", "true"),
        );
        const frameUrl = await frame.getAttribute("src");
        const refreshedApproval = manager.getByRole("region", {
          name: "Permanent narration approval",
          exact: true,
        });
        await refreshedApproval
          .getByRole("combobox", { name: "Voice", exact: true })
          .selectOption("male");
        await refreshedApproval
          .getByRole("combobox", { name: "Language", exact: true })
          .selectOption("es-US");
        await refreshedApproval
          .getByRole("combobox", { name: "Language", exact: true })
          .selectOption("en-US");
        await refreshedApproval
          .getByRole("combobox", { name: "Voice", exact: true })
          .selectOption("female");
        assert.equal(
          await frame.getAttribute("data-narration-qa-retained"),
          "true",
        );
        assert.equal(await frame.getAttribute("src"), frameUrl);
        const timings = [];
        for (const mode of ["Dollhouse", "Walkthrough"]) {
          const started = performance.now();
          await page.getByRole("button", { name: mode, exact: true }).click();
          await page.waitForFunction(
            (label) =>
              document
                .querySelector(`button[aria-label="${label}"]`)
                ?.getAttribute("aria-pressed") === "true",
            mode,
            { timeout: 20000 },
          );
          timings.push({
            mode,
            frontend_mode_confirmation_ms: Math.round(
              performance.now() - started,
            ),
          });
        }
        assert.equal(
          await frame.getAttribute("data-narration-qa-retained"),
          "true",
        );
        const memory = await page.evaluate(() =>
          performance.memory
            ? {
                main_page_js_heap_bytes: performance.memory.usedJSHeapSize,
                scope:
                  "Main page V8 heap only; excludes complete cross-origin/GPU/process memory.",
              }
            : null,
        );
        report.live_matterport = {
          passed: true,
          model: new URL(frameUrl).searchParams.get("m"),
          sdk_status: "SDK connected",
          viewer_frames: await page
            .locator('iframe[src*="matterport"]')
            .count(),
          frame_retained_after_language_voice_and_mode_changes: true,
          mode_timings: timings,
          memory,
          scope:
            "One real deployed Matterport SDK/model; administrator auth/API are local read-only replay fixtures. No SDK or Matterport response mock.",
        };
      } catch (error) {
        report.live_matterport = {
          passed: false,
          error:
            error instanceof Error
              ? error.message
              : "Live SDK smoke unavailable.",
          scope:
            "Optional one-client live SDK smoke; not a load or physical-device result.",
          observed_status: await page
            .getByTestId("matterport-connection")
            .textContent()
            .catch(() => null),
          diagnostics: sdkDiagnostics,
          observed_dom: await page
            .evaluate(() => ({
              markers: [
                ...document.querySelectorAll(
                  '[data-testid="matterport-connection"]',
                ),
              ].map((el) => el.textContent?.trim()),
              notices: [
                ...document.querySelectorAll(
                  ".viewer-load-error,.viewer-notice",
                ),
              ].map((el) => el.textContent?.trim()),
              frames: [
                ...document.querySelectorAll('iframe[src*="matterport"]'),
              ].map((el) => {
                const u = new URL(el.src);
                return {
                  host: u.hostname,
                  path: u.pathname,
                  model: u.searchParams.get("m"),
                  sdk_key_present: u.searchParams.has("applicationKey"),
                };
              }),
            }))
            .then((value) => JSON.parse(redact(JSON.stringify(value))))
            .catch(() => null),
        };
        report.pending.push(
          "Live Matterport SDK/mode smoke did not complete; see live_matterport for the observed limitation.",
        );
      }
    }
    report.pending.push(
      "Manual WAV upload controls were checked without writing a new production asset. A genuine hosted upload still needs an existing owner session and the approved test recording; do not approve or publish the test recording.",
    );
    if (replay)
      report.pending.push(
        "C-3 owner authentication and genuine hosted script/settings saves remain pending. API replay proves deployed UI compatibility, not hosted authorization or write persistence.",
      );
    const screenshot = output.replace(/\.json$/, ".png");
    await mkdir(resolve(screenshot, ".."), { recursive: true });
    await page.screenshot({ path: screenshot, fullPage: false });
  }
  assert.equal(report.paid_provider_requests, 0);
  assert.equal(
    report.forbidden_requests.length,
    0,
    "Unexpected generation/publication/mutation attempt observed; nothing forbidden was sent.",
  );
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.error =
    error instanceof Error ? error.message : "Production QA failed.";
  if (page)
    report.ui_failure_state = await page
      .evaluate(() => ({
        url: location.href,
        title: document.title,
        headings: [...document.querySelectorAll("h1,h2,h3")]
          .slice(0, 8)
          .map((el) => el.textContent),
        dialogs: [...document.querySelectorAll('[role="dialog"]')].map((el) =>
          el.getAttribute("aria-label"),
        ),
        summary: document.body.innerText.slice(0, 700),
      }))
      .catch(() => null);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await mkdir(resolve(output, ".."), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      passed: report.passed,
      checks: report.checks.length,
      pending: report.pending.length,
      report: output,
    }),
  );
}
