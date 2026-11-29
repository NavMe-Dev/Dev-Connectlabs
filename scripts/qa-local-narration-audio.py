#!/usr/bin/env python3
"""Offline acoustic/optional ASR screening of the actual C-3 MP3s.

This does not certify naturalness, translation accuracy, rights or native listening.
Run with the existing preview-speech/venv Python; --asr uses cached Whisper only.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import unicodedata

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_PROGRESS_BARS="1")

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
DIRECTORY = ROOT / "artifacts/guided-tour-local-narration"


def normalized(text):
    return "".join(c.lower() for c in unicodedata.normalize("NFD", text) if unicodedata.category(c).startswith(("L", "N")))


def edit_distance(left, right):
    row = list(range(len(right) + 1))
    for i, a in enumerate(left, 1):
        next_row = [i]
        for j, b in enumerate(right, 1):
            next_row.append(min(next_row[-1] + 1, row[j] + 1, row[j-1] + (a != b)))
        row = next_row
    return row[-1]


def longest_run(mask):
    edges = np.diff(np.concatenate(([False], mask, [False])).astype(np.int8))
    starts, ends = np.flatnonzero(edges == 1), np.flatnonzero(edges == -1)
    return int(np.max(ends-starts)) if len(starts) else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asr", action="store_true")
    parser.add_argument("--samples-directory", type=Path, default=DIRECTORY / "samples")
    parser.add_argument("--output-report", type=Path)
    args = parser.parse_args()
    args.samples_directory = args.samples_directory.resolve()
    processor, model = None, None
    if args.asr:
        import torch
        from transformers import WhisperForConditionalGeneration, WhisperProcessor
        from transformers.utils import logging
        logging.set_verbosity_error()
        logging.disable_progress_bar()
        torch.set_num_threads(2)
        model_path = ROOT / ".cache/preview-speech/asr-model"
        processor = WhisperProcessor.from_pretrained(model_path, local_files_only=True)
        model = WhisperForConditionalGeneration.from_pretrained(model_path, local_files_only=True).to("cpu").eval()
    results = []
    for audio_path in sorted(args.samples_directory.glob("*/*.mp3")):
        record = json.loads(audio_path.with_suffix(".json").read_text())
        audio, rate = sf.read(audio_path, dtype="float32", always_2d=True)
        samples = audio[:, 0]
        quiet = np.abs(samples) < .003
        non_quiet = np.flatnonzero(~quiet)
        peak = float(np.max(np.abs(samples)))
        rms = float(np.sqrt(np.mean(samples ** 2)))
        clipping_fraction = float(np.mean(np.abs(samples) >= .9999))
        result = {
            "language": record["language"], "voice": record["voice"],
            "file": str(audio_path.relative_to(ROOT)),
            "decodedDurationMs": round(len(samples) * 1000 / rate),
            "frameDurationMs": record["durationMs"], "bytes": audio_path.stat().st_size,
            "sampleRate": rate, "channels": audio.shape[1], "finite": bool(np.isfinite(samples).all()),
            "peak": round(peak, 5), "rmsDbfs": round(20 * math.log10(max(rms, 1e-10)), 2),
            "clippingFraction": round(clipping_fraction, 6), "quietFractionBelowMinus50dB": round(float(np.mean(quiet)), 3),
            "longestQuietMs": round(longest_run(quiet) * 1000 / rate),
            "leadingQuietMs": round(int(non_quiet[0]) * 1000 / rate) if len(non_quiet) else None,
            "trailingQuietMs": round((len(samples)-1-int(non_quiet[-1])) * 1000 / rate) if len(non_quiet) else None,
            "captionsWithinDecodedAudio": all(0 <= cue["startMs"] < cue["endMs"] <= round(len(samples)*1000/rate) for cue in record["captions"]),
            "captionMethod": "Actual synthesized sentence PCM boundaries; not word alignment",
            "flags": [],
        }
        if not np.isfinite(samples).all() or peak < .001: result["flags"].append("missing_or_invalid_audio")
        if clipping_fraction > .005: result["flags"].append("possible_clipping")
        if result["longestQuietMs"] > 2500: result["flags"].append("long_silence")
        if result["rmsDbfs"] < -35: result["flags"].append("quiet_recording")
        if not result["captionsWithinDecodedAudio"]: result["flags"].append("caption_outside_decoded_timeline")
        if model:
            from scipy.signal import resample_poly
            # Per-sentence ASR avoids truncating recordings longer than Whisper's window.
            transcripts = []
            for cue in record["captions"]:
                clip = samples[round(cue["startMs"]*rate/1000):round(cue["endMs"]*rate/1000)]
                divisor = math.gcd(rate, 16000)
                clip = resample_poly(clip, 16000//divisor, rate//divisor).astype(np.float32)
                inputs = processor(clip, sampling_rate=16000, return_tensors="pt", return_attention_mask=True)
                with torch.inference_mode():
                    tokens = model.generate(inputs.input_features, attention_mask=inputs.attention_mask,
                        task="transcribe", language=record["language"].split("-")[0], max_new_tokens=256)
                transcripts.append(processor.batch_decode(tokens, skip_special_tokens=True)[0].strip())
            actual = " ".join(transcripts)
            expected_norm, actual_norm = normalized(record["narration"]), normalized(actual)
            error = edit_distance(expected_norm, actual_norm) / max(1, len(expected_norm))
            result["asrTranscript"] = actual
            result["asrCharacterErrorRate"] = round(error, 3)
            result["asrLengthRatio"] = round(len(actual_norm)/max(1,len(expected_norm)), 3)
            if error > .3: result["flags"].append("asr_content_match_needs_review")
        results.append(result)
        print(json.dumps(result, ensure_ascii=False), flush=True)
    report = {
        "checkedAt": datetime.now(timezone.utc).isoformat(), "actualMp3sDecoded": len(results),
        "offline": True, "providerCalls": 0, "nativeSpeakerReview": False,
        "voiceRightsApproved": False, "naturalnessCertified": False,
        "asrModel": "cached openai/whisper-base" if args.asr else None,
        "limitations": "Acoustic and ASR screening is not human listening, native translation review or commercial-rights approval. ASR may misrecognize accents or names.",
        "results": results,
    }
    target = args.output_report or DIRECTORY / ("c3-audio-asr-qa.json" if args.asr else "c3-audio-acoustic-qa.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n")


if __name__ == "__main__":
    main()
