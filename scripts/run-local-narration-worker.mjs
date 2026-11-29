import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createLocalNarrationQueue } from "./lib/local-narration-queue.mjs";
import { createLocalNarrationService } from "./lib/local-narration-service.mjs";
import {
  createDiskNarrationStorage,
  createSupabaseNarrationStorage,
} from "./lib/local-narration-storage.mjs";
import {
  createLocalNarrationSpeech,
  voiceReviewPermitsGeneration,
  stockProfilePermitsGeneration,
} from "./lib/local-narration-speech.mjs";
import { openLocalNarrationStaging } from "./lib/local-narration-staging.mjs";

if (process.argv.includes("--help")) {
  console.log(
    "node scripts/run-local-narration-worker.mjs [--staging] [--draft-voices] [--no-worker] [--remote] [--worker-only]\nAdministration gateway on 127.0.0.1:5190. Default uses persistent isolated SQL, never hosted credentials.\n--remote uses the authenticated Edge queue bridge and server-only Supabase credentials; no migration or bucket change is automatic.",
  );
  process.exit(0);
}
const remote = process.argv.includes("--remote");
const draftVoices = process.argv.includes("--draft-voices");
const workerOnly = process.argv.includes("--worker-only");
if (
  remote &&
  (process.env.GUIDED_TOUR_LOCAL_REMOTE_APPROVED !== "true" || draftVoices)
)
  throw new Error(
    "Remote operation requires separate deployment approval and reviewed commercial voice profiles. Draft voice opt-in is local-only.",
  );
const root = process.cwd(),
  dataRoot = resolve(root, ".cache/local-narration");
await mkdir(dataRoot, { recursive: true });
let db,
  storage,
  authorize,
  staging,
  closeDatabase,
  heartbeat = async () => {},
  canProcess = async () => true;
if (remote) {
  if (
    process.env.GUIDED_TOUR_LOCAL_ADMIN_ENABLED !== "true" ||
    process.env.GUIDED_TOUR_GENERATION_PROVIDER !== "local-chatterbox" ||
    (process.env.GUIDED_TOUR_WORKER_SECRET || "").length < 32
  )
    throw new Error(
      "The approved local provider, administration gate and worker control secret are required.",
    );
  if (
    !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(
      process.env.SUPABASE_URL || "",
    ) ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  )
    throw new Error("Set approved server-only Supabase credentials.");
  closeDatabase = async () => {};
  const admin = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  storage = createSupabaseNarrationStorage(admin);
  canProcess = async () => {
    try {
      const response = await fetch(
        `${process.env.SUPABASE_URL}/functions/v1/guided-tour-generation-worker`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-guided-tour-worker": process.env.GUIDED_TOUR_WORKER_SECRET,
          },
          body: JSON.stringify({ action: "worker-gate" }),
          signal: AbortSignal.timeout(10000),
        },
      );
      const result = await response.json();
      return (
        response.ok &&
        result.enabled === true &&
        result.provider === "local-chatterbox"
      );
    } catch {
      return false;
    }
  };
  heartbeat = async (status) => {
    const result = await admin.storage
      .from("guided-tour-drafts")
      .upload(
        "_workers/local-narration.json",
        new Blob([JSON.stringify(status)], { type: "application/json" }),
        { contentType: "application/json", upsert: true, cacheControl: "0" },
      );
    if (result.error)
      throw new Error("Local worker heartbeat could not be saved.");
  };
  authorize = async (tourId, token) => {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) return null;
    try {
      await queue.status(tourId, data.user.id);
      return data.user.id;
    } catch {
      return null;
    }
  };
} else {
  staging = await openLocalNarrationStaging({
    dataDir: resolve(dataRoot, "database"),
  });
  db = staging.db;
  closeDatabase = () => db.close();
  storage = createDiskNarrationStorage({
    root: resolve(dataRoot, "storage"),
    db,
  });
  authorize = async (tourId, token) =>
    token === "isolated-owner" && tourId === staging.tourId
      ? staging.owner
      : null;
  await writeFile(
    resolve(dataRoot, "staging.json"),
    JSON.stringify(
      {
        ...staging,
        db: undefined,
        auth: "fixture isolated-owner; not a Supabase session",
        storage: "local file transport; not hosted Storage",
      },
      null,
      2,
    ),
  );
}
let service;
const queue = remote
  ? (
      await import("./lib/remote-narration-queue.mjs")
    ).createRemoteNarrationQueue({
      url: process.env.SUPABASE_URL,
      workerSecret: process.env.GUIDED_TOUR_WORKER_SECRET,
    })
  : createLocalNarrationQueue({
      db,
      onCancel: (id) => service?.cancelActive(id),
    });
// Select the already verified commercial synthetic female profile. Never
// silently fall back to a human-reference voice or initialize translation models.
const profileFile =
  process.env.LOCAL_NARRATION_VOICE_PROFILES_PATH ||
  resolve(root, "scripts/local-narration-female-profile.json");
const profileData = JSON.parse(await readFile(profileFile, "utf8"));
const speech = await createLocalNarrationSpeech({
  allowUnreviewedDraftVoices: draftVoices,
  voiceProfiles: profileData.profiles || profileData,
  supportedVoices: ["female"],
});
if (remote) {
  let reviews = {};
  try {
    reviews = JSON.parse(
      await readFile(
        resolve(root, ".cache/preview-speech/voice-approvals.json"),
        "utf8",
      ),
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const profile = speech.profiles().female;
  const referenceHash = createHash("sha256")
    .update(
      await readFile(
        resolve(
          root,
          ".cache/preview-speech/references",
          profile.referenceFile,
        ),
      ),
    )
    .digest("hex");
  if (
    !stockProfilePermitsGeneration(profile, referenceHash) &&
    !voiceReviewPermitsGeneration(reviews, "female", referenceHash)
  )
    throw new Error(
      "The English female voice requires verified commercial rights before remote generation.",
    );
}
service = createLocalNarrationService({
  queue,
  speech,
  storage,
  authorize,
  allowDraftVoices: draftVoices,
  workerEnabled: !process.argv.includes("--no-worker"),
  heartbeat,
  canProcess,
  onError: (error) =>
    console.error(
      error instanceof Error ? error.message : "Local narration worker failed.",
    ),
});
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.url === "/health") {
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        mode: remote ? "approved-remote" : "isolated-local",
        worker: service.workerStatus(),
        azure: false,
        ...(staging ? { tourId: staging.tourId, stopId: staging.stopId } : {}),
      }),
    );
    return;
  }
  if (req.url !== "/api/local-narration") {
    res.writeHead(404);
    res.end();
    return;
  }
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 8192) {
        res.writeHead(413);
        res.end();
        return;
      }
      chunks.push(chunk);
    }
    const request = new Request("http://127.0.0.1:5190/api/local-narration", {
      method: req.method,
      headers: req.headers,
      ...(!["GET", "HEAD"].includes(req.method)
        ? { body: Buffer.concat(chunks) }
        : {}),
    });
    const result = await service.handler(request);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end(
      JSON.stringify({
        error: "Local narration request failed; queued progress is retained.",
      }),
    );
  }
});
if (!workerOnly)
  await new Promise((resolve) => server.listen(5190, "127.0.0.1", resolve));
console.log(
  JSON.stringify({
    localNarration: workerOnly ? "supervised-worker" : "http://127.0.0.1:5190",
    mode: remote ? "approved-remote" : "isolated-local",
    ...(staging ? { tourId: staging.tourId, stopId: staging.stopId } : {}),
    azureEnabled: false,
  }),
);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await service.close();
  await closeDatabase();
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => stop().then(() => process.exit(0)));
