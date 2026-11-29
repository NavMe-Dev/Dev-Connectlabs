import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Negative authorization probes and immutable snapshot comparisons only.
// Never signs in, registers media, reviews audio, publishes, or invokes generation.
if (process.argv.includes("--help")) {
  console.log(
    "Usage: node scripts/verify-english-release-production.mjs [--frontend]\nUses only public .env configuration in memory. --frontend opens a fresh anonymous Chrome context. No production writes, owner session or service key.",
  );
  process.exit(0);
}
try {
  process.loadEnvFile(".env");
} catch {}
const directory = resolve("artifacts/guided-tour-english-release");
const origin = new URL(
  process.env.CONNECTLABS_QA_ORIGIN || "https://connectlabs.navme.space",
);
assert.equal(origin.protocol, "https:");
assert.equal(origin.username + origin.password, "");
const api =
  process.env.VITE_SUPABASE_URL || "https://mrlljcfrybwwhdcbouqr.supabase.co";
assert.equal(new URL(api).hostname, "mrlljcfrybwwhdcbouqr.supabase.co");
const publicKey =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;
assert.ok(publicKey, "Existing public project configuration is required.");
const before = JSON.parse(
  await readFile(resolve(directory, "before-production.json"), "utf8"),
);
const after = JSON.parse(
  await readFile(resolve(directory, "after-production-readonly.json"), "utf8"),
);
const source = JSON.parse(
  await readFile(resolve(directory, "source-snapshot.json"), "utf8"),
);
const uploaded = JSON.parse(
  await readFile(resolve(directory, "production-storage-upload.json"), "utf8"),
);
const report = {
  tested_at: new Date().toISOString(),
  project_id: "mrlljcfrybwwhdcbouqr",
  origin: origin.origin,
  scope:
    "Read-only live negative authorization probes and production snapshot comparison. No real owner approval/publication or successful live Matterport playback is claimed.",
  checks: [],
  pending: [
    "Exact recordings require actual administrator listening and approval in the signed-in production interface.",
    "Publication and public three-stop playback remain pending that review.",
    "Real Matterport camera/playback and physical-device performance remain inconclusive in this environment: available Chrome reports WebGL1 and WebGL2 unavailable.",
  ],
  production_writes: [],
  paid_provider_requests: 0,
  provider_measurement:
    "This verifier never requests translation/speech generation. Optional frontend mode records and blocks any such browser request; server-side provider enablement is verified separately.",
};
const record = (name, passed, details = {}) =>
  report.checks.push({ name, passed, ...details });
const canonical = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([a], [b]) => a.localeCompare(b)),
        )
      : item,
  );
const hash = (value) =>
  createHash("sha256").update(canonical(value)).digest("hex");
const sorted = (rows, key) =>
  [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));

record(
  "Tour, version, media and review counts unchanged",
  canonical(before.counts) === canonical(after.counts),
  { before: before.counts, after: after.counts },
);
const oldVersions = sorted(before.content_hashes, "id");
const newVersions = sorted(after.content_hashes, "id");
record(
  "All 146 version document and manifest fingerprints unchanged",
  canonical(oldVersions) === canonical(newVersions),
  {
    before_count: oldVersions.length,
    after_count: newVersions.length,
    before_sha256: hash(oldVersions),
    after_sha256: hash(newVersions),
  },
);
const oldPolicies = sorted(
  before.policies.map((row) => ({
    ...row,
    key: `${row.schemaname}.${row.tablename}.${row.policyname}`,
  })),
  "key",
);
const newPolicies = sorted(
  after.policies.map((row) => ({
    ...row,
    key: `${row.schemaname}.${row.tablename}.${row.policyname}`,
  })),
  "key",
);
record(
  "All captured RLS policy definitions unchanged",
  canonical(oldPolicies) === canonical(newPolicies),
  {
    policy_count: newPolicies.length,
    before_sha256: hash(oldPolicies),
    after_sha256: hash(newPolicies),
  },
);
record(
  "Guided-tour tables and Storage objects retain RLS",
  after.rls.every((row) => row.enabled),
  { tables: after.rls },
);
const expectedBuckets = before.buckets.map((bucket) =>
  bucket.id === "guided-tour-drafts"
    ? {
        ...bucket,
        allowed_mime_types: [...bucket.allowed_mime_types, "text/vtt"],
      }
    : bucket,
);
record(
  "Only expected caption MIME allowance differs in captured buckets",
  canonical(sorted(expectedBuckets, "id")) ===
    canonical(sorted(after.buckets, "id")),
  {
    added_mime: "text/vtt",
    private_buckets: after.buckets.every((bucket) => !bucket.public),
  },
);
record(
  "Draft revision and published pointer unchanged",
  after.tour.draft_revision === source.draft_revision &&
    after.tour.draft_version_id === source.draft_version_id &&
    after.tour.published_version_id === source.published_version_id,
  {
    revision: after.tour.draft_revision,
    draft_version_id: after.tour.draft_version_id,
    published_version_id: after.tour.published_version_id,
  },
);
record(
  "Saved draft, stop order, viewpoints and camera sequences unchanged",
  canonical(after.tour.document) === canonical(source.document),
  {
    before_sha256: hash(source.document),
    after_sha256: hash(after.tour.document),
    stop_order: source.stops.map((stop) => ({
      id: stop.id,
      title: stop.title,
      sequence: stop.sequence,
    })),
  },
);
const expectedPaths = [
  ...uploaded.files.map((file) => file.path),
  uploaded.manifestPath,
].sort();
const actualPaths = after.storage.map((file) => file.path).sort();
record(
  "Prepared release contains only nine expected files and its private manifest",
  canonical(expectedPaths) === canonical(actualPaths),
  { count: actualPaths.length },
);
record(
  "Prepared file sizes and MIME types match upload evidence",
  uploaded.files.every((file) =>
    after.storage.some(
      (actual) =>
        actual.path === file.path &&
        Number(actual.size) === file.bytes &&
        actual.mime === file.mime,
    ),
  ),
  { file_count: uploaded.files.length },
);

async function request(path, options = {}) {
  const response = await fetch(api + path, {
    redirect: "error",
    signal: AbortSignal.timeout(25000),
    ...options,
  });
  const text = await response.text();
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  return { response, value, bytes: Buffer.byteLength(text) };
}
async function postMedia(headers = {}) {
  return request("/functions/v1/guided-tour-media", {
    method: "POST",
    headers: {
      apikey: publicKey,
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify({ action: "import-prepared", tourId: source.tour_id }),
  });
}
for (const [name, headers, expected] of [
  ["Unauthenticated prepared import denied", {}, [401, 403]],
  [
    "Invalid owner token prepared import denied",
    { Authorization: "Bearer deliberately-invalid-non-session-test-value" },
    [401, 403],
  ],
  [
    "Foreign Origin prepared import denied",
    {
      Origin: "https://unauthorized.example.invalid",
      Authorization: "Bearer deliberately-invalid-non-session-test-value",
    },
    [403],
  ],
]) {
  try {
    const { response, value } = await postMedia(headers);
    record(name, expected.includes(response.status), {
      http_status: response.status,
      expected_http_status: expected,
      error: typeof value?.error === "string" ? value.error : null,
      access_control_allow_origin: response.headers.get(
        "access-control-allow-origin",
      ),
      non_success_denial: !response.ok,
    });
  } catch (error) {
    record(name, false, { error: error.message });
  }
}
for (const file of [
  ...uploaded.files.filter((item) => /\.(mp3|vtt)$/.test(item.path)),
  { path: uploaded.manifestPath },
]) {
  for (const route of ["public/", ""]) {
    const path = `/storage/v1/object/${route}guided-tour-drafts/${file.path}`;
    try {
      const { response, value, bytes } = await request(path, {
        headers: { apikey: publicKey },
      });
      record(
        "Anonymous direct private draft access denied",
        [400, 401, 403, 404].includes(response.status) && value !== null,
        {
          storage_route: route ? "public" : "RLS",
          path: file.path,
          http_status: response.status,
          response_bytes: bytes,
          served_media_bytes: false,
        },
      );
    } catch (error) {
      record("Anonymous direct private draft access denied", false, {
        path: file.path,
        error: error.message,
      });
    }
  }
}
try {
  const { response, value } = await request(
    "/rest/v1/rpc/guided_tour_public_list",
    {
      method: "POST",
      headers: { apikey: publicKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_scan_id: source.scan_id,
        p_model_id: source.model_id,
      }),
    },
  );
  record(
    "Anonymous tour list remains empty before administrator publication",
    response.ok && Array.isArray(value) && value.length === 0,
    {
      http_status: response.status,
      published_tour_count: Array.isArray(value) ? value.length : null,
    },
  );
} catch (error) {
  record(
    "Anonymous tour list remains empty before administrator publication",
    false,
    { error: error.message },
  );
}

if (process.argv.includes("--frontend")) {
  let browser;
  const forbidden = [];
  const media = [];
  const rpcReads = new Set([
    "guided_tour_public_list",
    "guided_tour_published",
    "guided_tour_public_status",
    "spatial_public_experience",
    "spatial_workspace_access",
  ]);
  try {
    const { chromium } = await import("@playwright/test");
    browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    await page.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const isProvider =
        /cognitive\.microsofttranslator\.com|\.tts\.speech\.microsoft\.com/.test(
          url.hostname,
        );
      const rpc = url.pathname.split("/rpc/")[1];
      const forbiddenApi =
        url.hostname === new URL(api).hostname &&
        req.method() !== "GET" &&
        req.method() !== "OPTIONS" &&
        !(req.method() === "POST" && rpcReads.has(rpc));
      if (isProvider || forbiddenApi) {
        forbidden.push({
          host: url.hostname,
          path: url.pathname,
          method: req.method(),
        });
        await route.abort("blockedbyclient");
      } else {
        if (
          /\.(mp3|wav|vtt)$/.test(url.pathname) ||
          url.pathname.endsWith("/guided-tour-media")
        )
          media.push({ host: url.hostname, path: url.pathname });
        await route.continue();
      }
    });
    const response = await page.goto(new URL("/experience", origin).href, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });
    await page.waitForTimeout(12000);
    const details = await page.evaluate(() => ({
      title: document.title,
      root_children: document.querySelector("#root")?.childElementCount || 0,
      audio_elements: document.querySelectorAll("audio").length,
      matterport_iframes: document.querySelectorAll('iframe[src*="matterport"]')
        .length,
      start_guided_tour_visible: [...document.querySelectorAll("button")].some(
        (button) =>
          button.getAttribute("aria-label") === "Start Guided Tour" &&
          button.getBoundingClientRect().width > 0,
      ),
      webgl1: Boolean(document.createElement("canvas").getContext("webgl")),
      webgl2: Boolean(document.createElement("canvas").getContext("webgl2")),
    }));
    const state = await context.storageState();
    const ownerSession = state.origins.some((entry) =>
      entry.localStorage.some((item) => /auth-token$/.test(item.name)),
    );
    record(
      "Fresh incognito production experience renders anonymously",
      response?.ok() && details.root_children > 0 && !ownerSession,
      {
        http_status: response?.status(),
        ...details,
        owner_session_present: ownerSession,
      },
    );
    record(
      "Unpublished tour and private prepared audio absent from anonymous frontend",
      !details.start_guided_tour_visible && media.length === 0,
      {
        requested_narration_objects: media.length,
        start_guided_tour_visible: details.start_guided_tour_visible,
      },
    );
    record(
      "Anonymous frontend makes no generation or privileged write requests",
      forbidden.length === 0,
      { forbidden_requests: forbidden },
    );
    record(
      "Anonymous frontend uses at most one audio player and one Matterport iframe",
      details.audio_elements <= 1 && details.matterport_iframes <= 1,
      {
        audio_elements: details.audio_elements,
        matterport_iframes: details.matterport_iframes,
      },
    );
    report.frontend = {
      requested_narration_objects: media,
      forbidden_requests: forbidden,
      webgl: { webgl1: details.webgl1, webgl2: details.webgl2 },
      live_matterport_playback:
        "inconclusive; no published tour and no WebGL rendering capability confirmed",
    };
    await page.screenshot({
      path: resolve(directory, "production-incognito-experience.png"),
      fullPage: true,
    });
  } catch (error) {
    record("Fresh incognito frontend check", false, { error: error.message });
  } finally {
    await browser?.close();
  }
} else
  report.pending.push(
    "Run this verifier with --frontend after the final frontend deployment is live.",
  );

report.summary = {
  passed: report.checks.filter((check) => check.passed).length,
  failed: report.checks.filter((check) => !check.passed).length,
  pending: report.pending.length,
};
await mkdir(directory, { recursive: true });
const output = resolve(
  directory,
  process.argv.includes("--frontend")
    ? "production-readonly-verification.json"
    : "production-security-verification.json",
);
await writeFile(output, JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      report: output,
      ...report.summary,
      failures: report.checks
        .filter((check) => !check.passed)
        .map(({ name, http_status }) => ({ name, http_status })),
    },
    null,
    2,
  ),
);
if (report.summary.failed) process.exitCode = 1;
