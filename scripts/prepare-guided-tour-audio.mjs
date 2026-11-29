import { spawn } from "node:child_process";
import { constants } from "node:fs";
import {
  access,
  mkdir,
  open,
  readFile,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import {
  PREVIEW_SPEECH_PREFIX,
  PREVIEW_SPEECH_VOICES,
  previewSpeechCacheKey,
  validatePreviewSpeechRequest,
} from "./lib/preview-speech.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheDirectory = path.join(root, ".cache/preview-speech");
const audioDirectory = path.join(cacheDirectory, "audio");
const manifestPath = path.join(cacheDirectory, "reference-manifest.json");
const languageAliases = {
  en: "en-US",
  es: "es-US",
  fr: "fr-FR",
  zh: "zh-CN",
  ja: "ja-JP",
  pt: "pt-BR",
};

function options(args) {
  const value = {
    language: "",
    profile: "",
    samples: false,
    all: false,
    dryRun: false,
    help: false,
  };
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === "--language" || argument === "--profile") {
      const next = args[++index];
      if (!next || next.startsWith("--"))
        throw new Error(`${argument} needs a value.`);
      value[argument.slice(2)] = next;
    } else if (argument === "--samples") value.samples = true;
    else if (argument === "--all") value.all = true;
    else if (argument === "--dry-run") value.dryRun = true;
    else if (argument === "--help" || argument === "-h") value.help = true;
    else throw new Error(`Unknown option: ${argument}`);
  }
  if (value.samples && value.all)
    throw new Error("Choose --samples or --all, not both.");
  value.language = languageAliases[value.language] || value.language;
  if (value.language && !Object.hasOwn(PREVIEW_SPEECH_VOICES, value.language))
    throw new Error("Choose en-US, es-US, fr-FR, ar, zh-CN, ja-JP, or pt-BR.");
  if (value.profile && !["female", "male"].includes(value.profile))
    throw new Error("Choose a female or male profile.");
  return value;
}

async function referenceStops() {
  const vite = await createServer({
    root,
    configFile: false,
    cacheDir: path.join(cacheDirectory, "vite"),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    logLevel: "error",
  });
  try {
    const { DRAFT_TOUR_STOPS } = await vite.ssrLoadModule(
      "src/lib/draft-tour-content.ts",
    );
    if (!Array.isArray(DRAFT_TOUR_STOPS) || !DRAFT_TOUR_STOPS.length)
      throw new Error("The guided tour reference has no stops.");
    return DRAFT_TOUR_STOPS;
  } finally {
    await vite.close();
  }
}

async function configuration(optional) {
  let value;
  try {
    value = JSON.parse(
      await readFile(path.join(cacheDirectory, "config.json"), "utf8"),
    );
  } catch {
    if (optional) return { cacheVersion: "1" };
    throw new Error("Set up the local speech engine before preparing audio.");
  }
  if (optional)
    return {
      cacheVersion:
        typeof value.cacheVersion === "string"
          ? value.cacheVersion.slice(0, 200)
          : "1",
    };
  if (value.enabled !== true || value.provider !== "local-chatterbox")
    throw new Error(
      "The local Chatterbox speech engine must be enabled first.",
    );
  const script = value.script || path.join(root, "scripts/preview-speech.py");
  if (
    typeof value.python !== "string" ||
    !path.isAbsolute(value.python) ||
    typeof script !== "string" ||
    !path.isAbsolute(script)
  )
    throw new Error(
      "Local speech configuration needs absolute Python and helper paths.",
    );
  if (!optional) {
    await access(value.python, constants.X_OK);
    await access(script, constants.R_OK);
  }
  return {
    python: value.python,
    script,
    cacheVersion:
      typeof value.cacheVersion === "string"
        ? value.cacheVersion.slice(0, 200)
        : "1",
  };
}

async function cachedMetadata(output) {
  try {
    const information = await stat(output);
    if (!information.isFile() || information.size < 44) return null;
    const file = await open(output, "r");
    try {
      const header = Buffer.alloc(12);
      await file.read(header, 0, header.length, 0);
      if (
        header.toString("ascii", 0, 4) !== "RIFF" ||
        header.toString("ascii", 8, 12) !== "WAVE"
      )
        return null;
    } finally {
      await file.close();
    }
    const metadata = JSON.parse(
      await readFile(output.replace(/\.wav$/, ".json"), "utf8"),
    );
    if (
      !Number.isFinite(metadata.durationMs) ||
      metadata.durationMs <= 0 ||
      !Array.isArray(metadata.captions) ||
      !metadata.captions.length
    )
      return null;
    if (
      metadata.captions.some(
        (caption) =>
          typeof caption.text !== "string" ||
          !caption.text.trim() ||
          !Number.isFinite(caption.startMs) ||
          !Number.isFinite(caption.endMs) ||
          caption.startMs < 0 ||
          caption.endMs <= caption.startMs ||
          caption.endMs > metadata.durationMs,
      )
    )
      return null;
    return metadata;
  } catch {
    return null;
  }
}

async function writeManifest(plan, selection, cacheVersion) {
  const entries = await Promise.all(
    plan.map(async (entry) => {
      const metadata = await cachedMetadata(entry.output);
      return {
        stopId: entry.stopId,
        sequence: entry.sequence,
        title: entry.title,
        language: entry.language,
        profile: entry.profile,
        text: entry.text,
        key: entry.key,
        url: `${PREVIEW_SPEECH_PREFIX}/audio/${entry.key}.wav`,
        ready: Boolean(metadata),
        durationMs: metadata?.durationMs ?? null,
      };
    }),
  );
  const temporary = `${manifestPath}.tmp`;
  await writeFile(
    temporary,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        provider: "local-chatterbox",
        contentStatus: "draft",
        source: "src/lib/draft-tour-content.ts",
        cacheVersion,
        selection: {
          language: selection.language || "all",
          profile: selection.profile || "both",
          stops: selection.samples
            ? "first-stop-samples"
            : "all-reference-stops",
        },
        entries,
      },
      null,
      2,
    ) + "\n",
  );
  await rename(temporary, manifestPath);
  return entries.filter((entry) => entry.ready).length;
}

function generateBatch(config, entries) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.python, [config.script, "--batch"], {
      cwd: root,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });
    let interrupted = false;
    const interrupt = () => {
      interrupted = true;
      child.kill("SIGTERM");
    };
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      try {
        const event = JSON.parse(line);
        if (
          event.type === "progress" &&
          Number.isFinite(event.completed) &&
          Number.isFinite(event.total) &&
          Object.hasOwn(PREVIEW_SPEECH_VOICES, event.language) &&
          ["female", "male"].includes(event.profile)
        )
          console.log(
            `Prepared ${event.completed}/${event.total} · ${event.language} · ${event.profile}`,
          );
      } catch {
        // Model warnings may arrive on stdout. Never echo input text or a traceback.
      }
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    const cleanup = () => {
      process.removeListener("SIGINT", interrupt);
      process.removeListener("SIGTERM", interrupt);
      lines.close();
    };
    child.on("error", () => {
      cleanup();
      reject(new Error("The local speech helper could not start."));
    });
    child.on("close", (code) => {
      cleanup();
      if (interrupted)
        reject(
          Object.assign(
            new Error(
              "Audio preparation stopped. Completed files remain cached.",
            ),
            { exitCode: 130 },
          ),
        );
      else if (code !== 0)
        reject(
          new Error(
            "The local speech helper could not finish. Completed files remain cached for the next run.",
          ),
        );
      else resolve();
    });
    child.stdin.end(
      JSON.stringify(
        entries.map(({ output, text, language, profile }) => ({
          output,
          text,
          language,
          profile,
        })),
      ),
    );
  });
}

async function main() {
  const selection = options(process.argv.slice(2));
  if (selection.help) {
    console.log("Prepare draft guided-tour audio with one local model load.");
    console.log(
      "Usage: npm run prepare:guided-tour-audio -- [--all | --samples] [--language ar] [--profile female] [--dry-run]",
    );
    console.log(
      "Defaults: all reference stops, seven languages, and both voice profiles. Existing valid cached files are skipped.",
    );
    return;
  }
  const [stops, config] = await Promise.all([
    referenceStops(),
    configuration(selection.dryRun),
  ]);
  const languages = selection.language
    ? [selection.language]
    : Object.keys(PREVIEW_SPEECH_VOICES);
  const profiles = selection.profile ? [selection.profile] : ["female", "male"];
  const selectedStops = selection.samples ? stops.slice(0, 1) : stops;
  const plan = [];
  for (const [index, stop] of selectedStops.entries())
    for (const language of languages)
      for (const profile of profiles) {
        const request = validatePreviewSpeechRequest({
          text: stop.scripts[language],
          language,
          profile,
        });
        const key = previewSpeechCacheKey(request, config.cacheVersion);
        plan.push({
          stopId: stop.id,
          sequence: index + 1,
          title: stop.title,
          text: request.text,
          language,
          profile,
          key,
          output: path.join(audioDirectory, `${key}.wav`),
        });
      }
  const existing = await Promise.all(
    plan.map((entry) => cachedMetadata(entry.output)),
  );
  const missing = plan.filter((_entry, index) => !existing[index]);
  console.log(
    `Requested ${plan.length} draft clips · ${plan.length - missing.length} cached · ${missing.length} to prepare.`,
  );
  if (selection.dryRun) {
    console.log(
      "Dry run complete. No model was loaded and no audio or manifest was written.",
    );
    return;
  }
  await mkdir(audioDirectory, { recursive: true });
  await writeManifest(plan, selection, config.cacheVersion);
  let generationError;
  try {
    if (missing.length) await generateBatch(config, missing);
  } catch (error) {
    generationError = error;
  }
  const ready = await writeManifest(plan, selection, config.cacheVersion);
  console.log(
    `Ready ${ready}/${plan.length} draft clips. Manifest: .cache/preview-speech/reference-manifest.json`,
  );
  if (generationError) throw generationError;
  if (ready !== plan.length)
    throw new Error(
      "Some generated audio or caption files are missing. Rerun to prepare the remaining clips.",
    );
}

main().catch((error) => {
  console.error(error.message || "Draft audio preparation failed.");
  process.exitCode = error.exitCode || 1;
});
