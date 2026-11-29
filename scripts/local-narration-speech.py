#!/usr/bin/env python3
"""Offline worker bridge for the existing preview-speech narrator.

--serve reads JSON lines and keeps one model loaded until shutdown.
--encode WAV MP3 verifies gapless decoding with the existing SoundFile runtime.
No model setup, downloads or remote API requests occur here.
"""

from __future__ import annotations

import argparse
import contextlib
import importlib.util
import json
from pathlib import Path
import sys
import time


def emit(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


def load_existing():
    file = Path(__file__).with_name("preview-speech.py")
    spec = importlib.util.spec_from_file_location("connectlabs_existing_speech", file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def encode(source, output):
    import numpy as np
    import soundfile as sf

    # Never resample or trim: captions follow the exact generated PCM timeline.
    samples, rate = sf.read(source, dtype="float32", always_2d=True)
    if rate != 24000 or samples.shape[1] != 1 or not len(samples) or not np.isfinite(samples).all():
        raise ValueError("Expected finite mono 24 kHz narration.")
    target = Path(output)
    temporary = target.with_suffix(".encoding.mp3")
    try:
        # libsndfile's LAME encoder preserves gapless delay/padding metadata.
        # CONSTANT/.5 produces 80 kbps mono at 24 kHz with this pinned runtime.
        sf.write(temporary, samples, rate, format="MP3", subtype="MPEG_LAYER_III", bitrate_mode="CONSTANT", compression_level=0.5)
        decoded, decoded_rate = sf.read(temporary, dtype="float32", always_2d=True)
        if decoded_rate != rate or decoded.shape != samples.shape or not np.isfinite(decoded).all():
            raise ValueError("MP3 gapless decode did not preserve the narration timeline.")
        signal_energy = float(np.mean(samples ** 2))
        mse = float(np.mean((samples - decoded) ** 2))
        snr = 10 * np.log10(signal_energy / max(mse, 1e-20))
        if signal_energy < 1e-9 or not np.isfinite(snr) or snr < 10:
            raise ValueError("MP3 encoding quality did not meet the verification threshold.")
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary.replace(target)
        return {
            "sourceSamples": len(samples), "decodedSamples": len(decoded), "sampleRate": rate,
            "channels": 1, "pcmDurationMs": round(len(samples) * 1000 / rate),
            "snrDb": round(float(snr), 2), "encoder": "SoundFile/libsndfile MPEG_LAYER_III",
            "soundfileVersion": sf.__version__, "libsndfileVersion": sf.__libsndfile_version__,
            "gaplessDecodeVerified": True, "byteLength": target.stat().st_size,
        }
    finally:
        temporary.unlink(missing_ok=True)


def serve():
    speech = load_existing()
    # The same lock also excludes development preview/batch processes.
    with speech.generation_lock():
        narrator = None
        emit({"type": "ready"})
        for line in sys.stdin:
            request_id = None
            try:
                if len(line.encode("utf8")) > 32768:
                    raise ValueError("Narration request exceeds 32 KB.")
                value = json.loads(line)
                request_id = value.get("id")
                request = speech.validate(value)
                started = time.monotonic()
                if narrator is None:
                    with contextlib.redirect_stdout(sys.stderr):
                        narrator = speech.LocalNarrator()
                result = narrator.generate(request)
                emit({"type": "complete", "id": request_id, "output": str(request["output"]), "elapsedSeconds": round(time.monotonic() - started, 2), **result})
            except Exception as error:
                # Never include narration text, environment values or tracebacks.
                code = "LOCAL_INFERENCE_FAILED"
                if isinstance(error, ImportError) and "Metal" in str(error):
                    code = "GPU_UNAVAILABLE"
                elif isinstance(error, ImportError):
                    code = "LOCAL_RUNTIME_IMPORT_FAILED"
                elif isinstance(error, FileNotFoundError):
                    code = "LOCAL_ASSETS_MISSING"
                emit({"type": "error", "id": request_id, "error": type(error).__name__, "code": code})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--encode", nargs=2, metavar=("WAV", "MP3"))
    args = parser.parse_args()
    if args.serve:
        serve()
    elif args.encode:
        emit(encode(*args.encode))
    else:
        parser.error("Choose --serve or --encode WAV MP3.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        emit({"type": "error", "error": type(error).__name__})
        sys.exit(75 if type(error).__name__ == "SpeechBusyError" else 1)
