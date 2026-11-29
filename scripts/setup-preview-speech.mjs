#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, ".cache", "preview-speech");
const script = path.join(root, "scripts", "preview-speech.py");
const usage = `Usage: node scripts/setup-preview-speech.mjs [--backend mlx|pytorch] [--python /path/to/python3.11]

Apple Silicon defaults to MLX in .cache/preview-speech/mlx-venv.
Other hosts default to PyTorch in .cache/preview-speech/venv.
Python 3.11 or 3.12 is required. Setup downloads pinned model assets and
licensed references, then verifies two Arabic clips before enabling the
local draft provider. Narration is generated locally; no paid API is used.
Japanese normalization includes pykakasi (GPL-3.0-or-later).
See docs/guided-tour/VOICE_MODEL_LICENSES.md for all third-party notices.`;
let options;
try {
  options = parseArgs({
    options: {
      backend: { type: "string" },
      python: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
    allowPositionals: false,
  }).values;
} catch (error) {
  console.error(`${error.message}\n${usage}`);
  process.exit(1);
}
if (options.help) {
  console.log(usage);
  process.exit(0);
}
const appleSilicon = process.platform === "darwin" && process.arch === "arm64";
const backend = options.backend || (appleSilicon ? "mlx" : "pytorch");
if (!["mlx", "pytorch"].includes(backend)) {
  console.error(`Choose --backend mlx or --backend pytorch.\n${usage}`);
  process.exit(1);
}
if (backend === "mlx" && !appleSilicon) {
  console.error(
    "The MLX speech backend requires an Apple Silicon Mac. Choose --backend pytorch on this host.",
  );
  process.exit(1);
}
const environment = backend === "mlx" ? "mlx-venv" : "venv";
const python = path.join(
  cache,
  environment,
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);
const requirements =
  backend === "mlx"
    ? "preview-speech-mlx-requirements.txt"
    : "preview-speech-requirements.txt";
const cacheVersion =
  backend === "mlx"
    ? "mlx068-chatterbox4bit-cfg0-r12-vctk225226-v1"
    : "chatterbox017-cfg0-r12-vctk225226-v1";

function run(executable, arguments_, options = {}) {
  const result = spawnSync(executable, arguments_, {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      PIP_CACHE_DIR: path.join(cache, "pip"),
      HF_HOME: path.join(
        cache,
        backend === "mlx" ? "models-mlx" : "huggingface",
      ),
      XDG_CACHE_HOME: path.join(cache, "xdg"),
      TORCH_HOME: path.join(cache, "torch"),
      NUMBA_CACHE_DIR: path.join(cache, "numba"),
      CONNECTLABS_TTS_BACKEND: backend,
    },
    ...options,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      result.error?.message || `Local speech setup stopped (${result.status}).`,
    );
}

function usable(candidate) {
  if (!candidate) return false;
  const result = spawnSync(
    candidate,
    [
      "-c",
      "import sys;sys.exit(0 if (3,11)<=sys.version_info[:2]<=(3,12) else 1)",
    ],
    { stdio: "ignore" },
  );
  return result.status === 0;
}

try {
  await mkdir(cache, { recursive: true });
  console.log(
    `Installing the ${backend} local draft speech backend. Initial setup downloads pinned model weights and two CC BY reference recordings. Narration stays on this device.`,
  );
  if (!existsSync(python)) {
    const candidates = [
      options.python,
      process.env.CONNECTLABS_TTS_PYTHON,
      "python3.11",
      "python3.12",
      "python3",
    ];
    const basePython = candidates.find(usable);
    if (!basePython)
      throw new Error(
        "Python 3.11 or 3.12 is required. Rerun with --python /path/to/python3.11.",
      );
    run(basePython, ["-m", "venv", path.join(cache, environment)]);
  }
  if (!usable(python))
    throw new Error(
      "The existing speech virtual environment requires Python 3.11 or 3.12.",
    );
  run(python, [
    "-m",
    "pip",
    "install",
    "--disable-pip-version-check",
    "-r",
    path.join(root, "scripts", requirements),
  ]);
  run(python, [script, backend === "mlx" ? "--prepare-mlx" : "--prepare"]);
  console.log(
    "Verifying female and male Arabic audio locally before enabling the preview provider.",
  );
  const checks = ["female", "male"].map((profile) => ({
    output: path.join(cache, `verify-${backend}-ar-${profile}.wav`),
    text: "مرحبًا بكم في كونكت لابز. لنبدأ جولتنا.",
    language: "ar",
    profile,
  }));
  run(python, [script, "--batch"], {
    input: JSON.stringify(checks),
    stdio: ["pipe", "inherit", "inherit"],
  });
  const temporaryConfig = path.join(cache, `config.setup-${process.pid}.tmp`);
  await writeFile(
    temporaryConfig,
    `${JSON.stringify(
      {
        enabled: true,
        provider: "local-chatterbox",
        python,
        script,
        cacheVersion,
        timeoutMs: 600000,
      },
      null,
      2,
    )}\n`,
  );
  await rename(temporaryConfig, path.join(cache, "config.json"));
  console.log(
    "Local male/female speech verified and enabled for the seven-language draft preview. Run npm run prepare:guided-tour-audio to cache the narration in advance.",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
