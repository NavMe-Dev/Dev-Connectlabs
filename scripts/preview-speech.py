#!/usr/bin/env python3
"""Local-only draft tour speech. The runtime never calls a speech service.

Single: python preview-speech.py output.wav < request.json
Batch:  python preview-speech.py --batch < requests.json
Setup:  python preview-speech.py --prepare-mlx (Apple Silicon assets)
        python preview-speech.py --prepare (PyTorch assets)
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.parse
import urllib.request
import wave

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "preview-speech"
MODEL = CACHE / "models"
MLX_CACHE = CACHE / "models-mlx"
MLX_MODEL_REVISION = "f1d7b9696e1b6242e64eb8c4a823b6d1a50425a8"
MLX_TOKENIZER_REVISION = "e0c9886f0e1c35ae85b1f27277416fb19fc72bec"
MLX_MODEL = MLX_CACHE / "hub" / "models--mlx-community--chatterbox-4bit" / "snapshots" / MLX_MODEL_REVISION
MLX_TOKENIZER = MLX_CACHE / "hub" / "models--mlx-community--S3TokenizerV2" / "snapshots" / MLX_TOKENIZER_REVISION
REFERENCES = CACHE / "references"
MODEL_REVISION = "5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18"
DATASET_REVISION = "73ef4ee7d49a6fed4ea1efd65f82b4c95faeb9de"
LANGUAGES = {"en-US": "en", "es-US": "es", "fr-FR": "fr", "ar": "ar", "zh-CN": "zh", "ja-JP": "ja", "pt-BR": "pt"}
REFERENCE_ROWS = {"female": (4, "p225_003_mic1.flac"), "male": (466, "p226_003_mic1.flac")}
REFERENCE_HASHES = {"female": "877a8327608bd37b82d125adca98bdf7c92c904dff8c58fb711d7d9be364dc99", "male": "856c6a2bb57a54183bf383a2cc162d969b18a8714d40e9792de8f4670a7d299f"}
MODEL_FILES = {
    "ve.pt": "4b16d836bc598509860f6fa068165a8bb5e9ac84f05582dfcf278a5a372879f1",
    "t3_mtl23ls_v2.safetensors": "b1237586127ce98e7800a68e49938eb5092846862aabcb6e17b2fda7889a6c75",
    "s3gen.pt": "9b9ff07e60b20c136e2b1b3d7563a24604e8d2c4c267888d1ee929dd0151d2a3",
    "grapheme_mtl_merged_expanded_v1.json": "69632f47220a788a52ce2661d096453c5655e9bf25289d89a8d832c46ee07dbf",
    "conds.pt": "6552d70568833628ba019c6b03459e77fe71ca197d5c560cef9411bee9d87f4e",
    "Cangjie5_TC.json": "7073fd9de919443ae88e0bd2449917a65fe54898a4413ed1edcc4b67f28bce8c",
}


class SpeechBusyError(RuntimeError):
    pass


@contextlib.contextmanager
def generation_lock():
    """Only one model may reside in memory across the server and batch CLI."""
    import fcntl

    CACHE.mkdir(parents=True, exist_ok=True)
    with (CACHE / "generation.lock").open("a+b") as lock:
        try:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SpeechBusyError("Narration is being prepared; retry shortly.") from None
        try:
            yield
        finally:
            fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def digest(file: Path) -> str:
    hasher = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def progress(**values):
    print(json.dumps(values, ensure_ascii=False), flush=True)


def download(url: str, output: Path):
    """Download setup assets only; never used by synthesis."""
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(output.suffix + ".download")
    # Preserve an interrupted multi-gigabyte download for the next setup run.
    position = temporary.stat().st_size if temporary.exists() else 0
    request = urllib.request.Request(url, headers={"Range": f"bytes={position}-"} if position else {})
    with urllib.request.urlopen(request, timeout=90) as response:
        mode = "ab" if position and response.status == 206 else "wb"
        with temporary.open(mode) as stream:
            while chunk := response.read(1024 * 1024):
                stream.write(chunk)
    temporary.replace(output)


def prepare_references():
    """Shared, checksum-pinned voice references for either local backend."""
    REFERENCES.mkdir(parents=True, exist_ok=True)
    attribution = []
    for profile, (index, filename) in REFERENCE_ROWS.items():
        output = REFERENCES / filename
        if not output.is_file() or digest(output) != REFERENCE_HASHES[profile]:
            query = urllib.parse.urlencode({"dataset": "sanchit-gandhi/vctk", "config": "default", "split": "train", "offset": index, "length": 1})
            with urllib.request.urlopen(f"https://datasets-server.huggingface.co/rows?{query}", timeout=60) as response:
                document = json.load(response)
            row = document["rows"][0]["row"]
            if not row["file"].endswith("/" + filename):
                raise ValueError("The reference corpus changed; review the sample before continuing.")
            download(row["audio"][0]["src"], output)
        if digest(output) != REFERENCE_HASHES[profile]:
            raise ValueError("Reference recording checksum failed; review its source before continuing.")
        attribution.append({
            "profile": profile, "speakerId": filename.split("_")[0], "file": filename,
            "source": "https://doi.org/10.7488/ds/2645", "mirror": "https://huggingface.co/datasets/sanchit-gandhi/vctk",
            "mirrorRevision": DATASET_REVISION, "rowIndex": index,
            "authors": ["Junichi Yamagishi", "Christophe Veaux", "Kirsten MacDonald"],
            "publisher": "University of Edinburgh, Centre for Speech Technology Research",
            "license": "CC-BY-4.0", "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
            "sha256": digest(output),
            "modifications": "Used as a local cross-language voice reference for draft synthetic narration. Generated speech is synthetic and is not an original speaker recording.",
        })
    (CACHE / "references.json").write_text(json.dumps(attribution, indent=2) + "\n", encoding="utf-8")
    download("https://datashare.ed.ac.uk/server/api/core/bitstreams/956a1688-0b59-428c-8a2f-10837433dde3/content", REFERENCES / "LICENSE-VCTK.txt")


def prepare():
    MODEL.mkdir(parents=True, exist_ok=True)
    for filename, expected in MODEL_FILES.items():
        output = MODEL / filename
        if not output.is_file() or (expected and digest(output) != expected):
            download(f"https://huggingface.co/ResembleAI/chatterbox/resolve/{MODEL_REVISION}/{filename}", output)
        if expected and digest(output) != expected:
            raise ValueError(f"Model checksum failed: {filename}")
        progress(type="asset", asset=filename)
    prepare_references()
    download(f"https://huggingface.co/ResembleAI/chatterbox/resolve/{MODEL_REVISION}/README.md", MODEL / "README.md")
    progress(type="prepared", provider="local-chatterbox", revision=MODEL_REVISION)


def prepare_mlx():
    """Explicit setup downloads; no model import or GPU allocation."""
    os.environ.update(HF_HOME=str(MLX_CACHE), HF_HUB_CACHE=str(MLX_CACHE / "hub"), HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_XET="1")
    from huggingface_hub import snapshot_download

    assets = [
        ("mlx-community/chatterbox-4bit", MLX_MODEL_REVISION, {
            "model.safetensors": "85fae2e4b09100e942c1c59481b8e8707916b49e58473fbe0a5cca281dbbadc4",
            "conds.safetensors": "709e5a7fa80e010a011c8244f553853aed7a49c106fff54008fbd89a0f5a6148",
        }, ["model.safetensors", "conds.safetensors", "config.json", "tokenizer.json", "Cangjie5_TC.json", "model.safetensors.index.json", "README.md", "LICENSE*", "NOTICE*"]),
        ("mlx-community/S3TokenizerV2", MLX_TOKENIZER_REVISION, {
            "model.safetensors": "928726bc1f206a613d36b8f49e297eae9c5593a21bf9b92ddfe2c23f85eb92cc",
        }, ["model.safetensors", "config.json", "README.md", "LICENSE*", "NOTICE*"]),
    ]
    records = []
    for repository, revision, checksums, patterns in assets:
        directory = Path(snapshot_download(repo_id=repository, revision=revision, cache_dir=str(MLX_CACHE / "hub"), allow_patterns=patterns))
        for filename, expected in checksums.items():
            if digest(directory / filename) != expected:
                raise ValueError(f"MLX model checksum failed: {filename}")
        files = sorted(str(file.relative_to(directory)) for file in directory.iterdir() if file.is_file())
        records.append({"repo": repository, "revision": revision, "path": str(directory), "files": files, "sha256": checksums})
        progress(type="asset", asset=repository, revision=revision)
    (MLX_CACHE / "download-manifest.json").write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    prepare_references()
    progress(type="prepared", provider="local-chatterbox", backend="mlx", revision=MLX_MODEL_REVISION)


def sentences(text: str) -> list[str]:
    """Preserve original text while keeping multilingual synthesis chunks short."""
    parts = re.split(r"(?<=[.!?؟])(?=\s|$)\s*|(?<=[。！？])\s*|\n+", text.strip())
    chunks = []
    for part in parts:
        part = part.strip()
        # Long unpunctuated scripts must not exceed the model's token budget.
        while len(part) > 240:
            boundary = part.rfind(" ", 80, 240)
            if boundary < 0:
                boundary = 180
            chunks.append(part[:boundary].strip())
            part = part[boundary:].strip()
        if part:
            chunks.append(part)
    return chunks


def validate(value, output=None):
    if not isinstance(value, dict) or value.get("language") not in LANGUAGES or value.get("profile") not in REFERENCE_ROWS:
        raise ValueError("Choose one of the seven supported languages and a female or male voice.")
    text = value.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 5000 or "\0" in text:
        raise ValueError("Narration must contain 1 to 5000 text characters.")
    target = Path(output or value.get("output", "")).resolve()
    if target.suffix != ".wav" or not target.is_relative_to(CACHE.resolve()):
        raise ValueError("Audio output must be a WAV file inside the local preview cache.")
    seed = value.get("seed", 42)
    if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed <= 2147483647:
        raise ValueError("Narration seed must be an integer from 0 to 2147483647.")
    reference = value.get("reference")
    if reference is not None:
        if not isinstance(reference, dict) or not re.fullmatch(r"[0-9a-f]{64}", str(reference.get("sha256", ""))):
            raise ValueError("A configured local voice reference requires an exact SHA-256.")
        file = Path(str(reference.get("path", ""))).resolve()
        if not file.is_relative_to(REFERENCES.resolve()) or file.suffix.lower() not in {".wav", ".flac"} or not file.is_file() or digest(file) != reference["sha256"]:
            raise ValueError("The configured local voice reference is missing, changed or outside the reference directory.")
        reference_id = reference.get("id")
        if not isinstance(reference_id, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,119}", reference_id):
            raise ValueError("The local voice reference identity is invalid.")
        reference = {"path": str(file), "sha256": reference["sha256"], "id": reference_id}
    return {"text": text.strip(), "language": value["language"], "profile": value["profile"], "output": target, "seed": seed, "reference": reference}


def runtime_environment(huggingface_cache: Path):
    # Set these before importing either inference library. Synthesis stays offline.
    os.environ.update(HF_HUB_OFFLINE="1", HF_DATASETS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", DO_NOT_TRACK="1", TOKENIZERS_PARALLELISM="false", NUMBA_CACHE_DIR=str(CACHE / "numba"), HF_HOME=str(huggingface_cache), HF_HUB_CACHE=str(huggingface_cache / "hub"), XDG_CACHE_HOME=str(CACHE / "xdg"), TORCH_HOME=str(CACHE / "torch"))


class Narrator:
    """Shared audio/timing contract, independent of the local inference engine."""

    def generate(self, request):
        import numpy as np

        profile = request["profile"]
        reference = request.get("reference")
        self.seed = request.get("seed", 42)
        target = request["output"]
        target.parent.mkdir(parents=True, exist_ok=True)
        started = time.monotonic()
        with contextlib.redirect_stdout(sys.stderr):
            self.prepare_profile(profile, reference)
            samples, captions, count = [], [], 0
            for sentence in sentences(request["text"]):
                data = self.synthesize(sentence, LANGUAGES[request["language"]], profile)
                if not len(data) or not np.isfinite(data).all() or np.max(np.abs(data)) < 0.0001:
                    raise ValueError("The local model did not produce valid speech.")
                start_ms = round(count * 1000 / self.sample_rate)
                count += len(data)
                captions.append({"startMs": start_ms, "endMs": round(count * 1000 / self.sample_rate), "text": sentence})
                samples.append(data)
        combined = np.concatenate(samples)
        pcm = np.round(np.clip(combined, -1, 1) * 32767).astype("<i2")
        with wave.open(str(target), "wb") as stream:
            stream.setnchannels(1)
            stream.setsampwidth(2)
            stream.setframerate(self.sample_rate)
            stream.writeframes(pcm.tobytes())
        metadata = {"captions": captions, "durationMs": round(len(combined) * 1000 / self.sample_rate), "provider": "local-chatterbox", "backend": self.backend, "modelRevision": self.model_revision, "reference": Path(reference["path"]).name if reference else REFERENCE_ROWS[profile][1], "referenceSha256": reference["sha256"] if reference else REFERENCE_HASHES[profile], "referenceProfileId": reference["id"] if reference else "vctk-" + REFERENCE_ROWS[profile][1].split("_")[0], "synthesis": {"seed": self.seed, "cfgWeight": 0.5 if request["language"] == "en-US" else 0.0, "repetitionPenalty": 1.2, "temperature": 0.65}, "watermarked": self.backend == "pytorch", "draft": True}
        target.with_suffix(".json").write_text(json.dumps(metadata, ensure_ascii=False) + "\n", encoding="utf-8")
        return {"durationMs": metadata["durationMs"], "generationSeconds": round(time.monotonic() - started, 2), "device": self.device, "backend": self.backend}


class PyTorchNarrator(Narrator):
    def __init__(self):
        runtime_environment(CACHE / "huggingface")
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
        import torch
        import chatterbox.models.tokenizers.tokenizer as tokenizer
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

        missing = [name for name in MODEL_FILES if not (MODEL / name).is_file()]
        missing += [filename for _, filename in REFERENCE_ROWS.values() if not (REFERENCES / filename).is_file()]
        if missing:
            raise ValueError("Local speech model missing. Run npm run setup:preview-speech first.")
        # Upstream attempts an HF cache lookup for this already-downloaded mapping.
        # Point only that exact mapping to our pinned local copy, without network.
        def local_mapping(*args, **kwargs):
            if kwargs.get("filename") == "Cangjie5_TC.json":
                return str(MODEL / "Cangjie5_TC.json")
            raise ValueError("Runtime model downloads are disabled.")
        tokenizer.hf_hub_download = local_mapping
        # Chinese Cangjie encoding supports the upstream no-segmentation path.
        # Its optional word segmenter otherwise downloads additional weights to
        # the user's home during model construction, including Arabic requests.
        tokenizer.ChineseCangjieConverter._init_segmenter = lambda converter: setattr(converter, "segmenter", None)
        torch.set_num_threads(4)
        self.torch = torch
        self.device = os.environ.get("CONNECTLABS_TTS_DEVICE") or ("mps" if torch.backends.mps.is_available() else "cpu")
        with contextlib.redirect_stdout(sys.stderr):
            self.model = ChatterboxMultilingualTTS.from_local(MODEL, device=self.device)
        self.conditionals = {}
        self.sample_rate = self.model.sr
        self.backend = "pytorch"
        self.model_revision = MODEL_REVISION

    def prepare_profile(self, profile, reference=None):
        file = Path(reference["path"]) if reference else REFERENCES / REFERENCE_ROWS[profile][1]
        key = f"{profile}:{reference['sha256'] if reference else REFERENCE_HASHES[profile]}"
        if key not in self.conditionals:
            self.model.prepare_conditionals(str(file), exaggeration=0.35)
            self.conditionals[key] = self.model.conds
        self.model.conds = self.conditionals[key]

    def synthesize(self, sentence, language, profile):
        self.torch.manual_seed(getattr(self, "seed", 42))
        # Both references are English. The original model recommends CFG zero
        # across languages to limit transfer of the reference's language/accent.
        waveform = self.model.generate(sentence, language_id=language, exaggeration=0.35, cfg_weight=0.5 if language == "en" else 0.0, temperature=0.65, repetition_penalty=1.2)
        return waveform.detach().cpu().numpy().reshape(-1)


class MlxNarrator(Narrator):
    def __init__(self):
        runtime_environment(MLX_CACHE)
        required = [MLX_MODEL / name for name in ["model.safetensors", "config.json", "tokenizer.json", "Cangjie5_TC.json"]]
        required += [MLX_TOKENIZER / "model.safetensors", MLX_TOKENIZER / "config.json"]
        required += [REFERENCES / filename for _, filename in REFERENCE_ROWS.values()]
        if any(not file.is_file() for file in required):
            raise ValueError("Local MLX speech model missing. Run npm run setup:preview-speech first.")
        import huggingface_hub
        import mlx.core as mx
        from mlx_audio.tts.utils import load_model
        from mlx_audio.tts.models.chatterbox import tokenizer

        # The model's hook asks the Hub for its separately published tokenizer.
        # Resolve exactly that request to the pinned local snapshot, without I/O.
        def local_snapshot(*args, **kwargs):
            repo = kwargs.get("repo_id", args[0] if args else None)
            if repo == "mlx-community/S3TokenizerV2":
                return str(MLX_TOKENIZER)
            raise ValueError("Runtime model downloads are disabled.")
        huggingface_hub.snapshot_download = local_snapshot
        # Use the supported Cangjie no-segmentation path. Optional pkuseg may
        # otherwise download its own data outside the project's model cache.
        tokenizer.ChineseCangjieConverter._init_segmenter = lambda converter: setattr(converter, "segmenter", None)
        self.mx = mx
        with contextlib.redirect_stdout(sys.stderr):
            self.model = load_model(MLX_MODEL)
            mx.eval(self.model.parameters())
        self.conditionals = {}
        self.sample_rate = self.model.sample_rate
        self.backend = "mlx"
        self.model_revision = MLX_MODEL_REVISION
        self.device = "metal"

    def prepare_profile(self, profile, reference=None):
        file = Path(reference["path"]) if reference else REFERENCES / REFERENCE_ROWS[profile][1]
        key = f"{profile}:{reference['sha256'] if reference else REFERENCE_HASHES[profile]}"
        if key not in self.conditionals:
            self.conditionals[key] = self.model.prepare_conditionals(str(file), ref_sr=self.sample_rate, exaggeration=0.35)
        self.active_profile_key = key

    def synthesize(self, sentence, language, profile):
        import numpy as np

        self.mx.random.seed(getattr(self, "seed", 42))
        chunks = []
        for result in self.model.generate(text=sentence, lang_code=language, conds=self.conditionals[self.active_profile_key], exaggeration=0.35, cfg_weight=0.5 if language == "en" else 0.0, temperature=0.65, repetition_penalty=1.2, verbose=False):
            self.mx.eval(result.audio)
            chunks.append(np.asarray(result.audio).reshape(-1))
        return np.concatenate(chunks) if chunks else np.array([], dtype=np.float32)


def LocalNarrator():
    backend = os.environ.get("CONNECTLABS_TTS_BACKEND", "auto")
    if backend not in {"auto", "mlx", "pytorch"}:
        raise ValueError("Choose the auto, mlx, or pytorch local speech backend.")
    if backend == "mlx" or (backend == "auto" and importlib.util.find_spec("mlx_audio") is not None):
        return MlxNarrator()
    return PyTorchNarrator()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?")
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--prepare-mlx", action="store_true")
    parser.add_argument("--batch", action="store_true")
    args = parser.parse_args()
    if args.prepare and args.prepare_mlx:
        parser.error("Choose --prepare or --prepare-mlx.")
    if args.prepare_mlx:
        prepare_mlx()
        return
    if args.prepare:
        prepare()
        return
    content = sys.stdin.buffer.read(2 * 1024 * 1024 + 1)
    if len(content) > 2 * 1024 * 1024:
        raise ValueError("Speech batch exceeds 2 MB.")
    value = json.loads(content)
    if args.batch:
        if not isinstance(value, list) or not 1 <= len(value) <= 1000:
            raise ValueError("A batch must contain 1 to 1000 narration requests.")
        requests = [validate(item) for item in value]
    else:
        if not args.output:
            parser.error("Choose an output path or --batch.")
        requests = [validate(value, args.output)]
    with generation_lock():
        narrator = LocalNarrator()
        for index, request in enumerate(requests):
            result = narrator.generate(request)
            progress(type="progress", completed=index + 1, total=len(requests), language=request["language"], profile=request["profile"], output=str(request["output"]), **result)


if __name__ == "__main__":
    try:
        main()
    except SpeechBusyError as error:
        print(str(error), file=sys.stderr)
        sys.exit(75)
    except Exception as error:
        # No input scripts are included in errors or subprocess diagnostics.
        print(f"Local speech failed: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
