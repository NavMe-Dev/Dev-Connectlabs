import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { parseEnv } from "node:util";
import { productionSupabase } from "./lib/production-supabase.mjs";

// Prepare only: deploying the Edge functions and activating the separate
// edge.env file remain explicit release operations. Never print credentials.
const project = "mrlljcfrybwwhdcbouqr";
const directory = resolve(".cache/local-narration");
const artifacts = resolve("artifacts/guided-tour-autospeech");
await mkdir(directory, { recursive: true, mode: 0o700 });
await chmod(directory, 0o700);
await mkdir(artifacts, { recursive: true });
const admin = await productionSupabase(project);
const result = await admin
  .from("guided_tours")
  .select("id,title,draft_version_id,draft_revision,updated_by,building_id");
if (result.error) throw new Error("Production draft snapshot unavailable.");
const versions = await admin
  .from("guided_tour_versions")
  .select("id,tour_id,document,document_sha256")
  .in(
    "id",
    result.data.map((t) => t.draft_version_id),
  );
if (versions.error)
  throw new Error("Production saved descriptions unavailable.");
const snapshot = result.data.map((t) => ({
  ...t,
  version: versions.data.find((v) => v.id === t.draft_version_id),
}));
await writeFile(
  join(artifacts, "source-snapshot.json"),
  JSON.stringify(
    snapshot,
    (key, value) => (key === "thumbnailDataUrl" ? undefined : value),
    2,
  ) + "\n",
);
const environmentFile = join(directory, "production.env");
let secret;
try {
  secret = parseEnv(
    await readFile(environmentFile, "utf8"),
  ).GUIDED_TOUR_WORKER_SECRET;
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
secret ||= randomBytes(32).toString("hex");
const flags = {
  GUIDED_TOUR_GENERATION_PROVIDER: "local-chatterbox",
  GUIDED_TOUR_LOCAL_ADMIN_ENABLED: "true",
  GUIDED_TOUR_WORKER_SECRET: secret,
  AZURE_SPEECH_ENABLED: "false",
  AZURE_TRANSLATOR_ENABLED: "false",
  GUIDED_TOUR_GENERATION_ENABLED: "false",
};
const environment = {
  ...flags,
  GUIDED_TOUR_LOCAL_REMOTE_APPROVED: "true",
  SUPABASE_URL: `https://${project}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: admin.supabaseKey,
  LOCAL_NARRATION_VOICE_PROFILES_PATH: resolve(
    "scripts/local-narration-female-profile.json",
  ),
  HF_HUB_OFFLINE: "1",
  HF_DATASETS_OFFLINE: "1",
  HF_HUB_DISABLE_TELEMETRY: "1",
};
for (const [name, values] of [
  ["production.env", environment],
  ["edge.env", flags],
]) {
  const file = join(directory, name);
  await writeFile(
    file,
    Object.entries(values)
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join("\n") + "\n",
    { mode: 0o600 },
  );
  await chmod(file, 0o600);
}
// Check storage capability without altering bucket configuration.
const bucket = await admin.storage.getBucket("guided-tour-drafts");
if (
  bucket.error ||
  !["audio/mpeg", "application/json", "text/vtt"].every((mime) =>
    bucket.data.allowed_mime_types?.includes(mime),
  )
)
  throw new Error(
    "Existing narration bucket must accept MP3, captions JSON and VTT.",
  );
console.log(
  JSON.stringify({
    project,
    prepared: true,
    environmentFile,
    storageReady: true,
    stops: snapshot.flatMap((t) =>
      (t.version?.document.resolved_stops || []).map((s) => ({
        tourId: t.id,
        title: s.tracks?.["en-US"]?.title,
        scriptSha256: createHash("sha256")
          .update(s.tracks?.["en-US"]?.narration || "")
          .digest("hex"),
      })),
    ),
    credentialsPrinted: false,
  }),
);
