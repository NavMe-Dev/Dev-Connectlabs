#!/usr/bin/env python3
"""Resident offline M2M100 translator. Setup downloads weights; runtime never does.

Model: facebook/m2m100_418M, MIT, revision pinned by setup script.
JSON-lines stdin/stdout is private to the local administration worker.
"""
import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / ".cache/narration-translation/deps"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    import torch
    from transformers import M2M100ForConditionalGeneration, M2M100Tokenizer

    torch.set_num_threads(max(1, min(8, args.threads)))
    model_dir = Path(args.model_dir).resolve()
    manifest = json.loads((model_dir / "connectlabs-model.json").read_text())
    if manifest.get("revision") != "55c2e61bbf05dfb8d7abccdc3fae6fc8512fd636" or manifest.get("license") != "mit":
        raise ValueError("Translation model provenance manifest is missing or differs from pinned MIT model.")
    expected_files = {
        "pytorch_model.bin": "d907ea45e4e4b9db163382a6674f6218b3c59566fe06d77f4055c208b4e87ed1",
        "sentencepiece.bpe.model": "d8f7c76ed2a5e0822be39f0a4f95a55eb19c78f4593ce609e2edbc2aea4d380a",
        "vocab.json": "b6e77e474aeea8f441363aca7614317c06381f3eacfe10fb9856d5081d1074cc",
        "config.json": "df0ae43e4e4b0d7e3c97b7f447857a70ef6b6a2aa1f145cedbcc730d95f67134",
    }
    for name, expected in expected_files.items():
        digest = hashlib.sha256()
        with (model_dir / name).open("rb") as handle:
            for chunk in iter(lambda: handle.read(8 * 1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != expected:
            raise ValueError("Local translation model/tokenizer checksum mismatch: " + name)
    tokenizer = M2M100Tokenizer.from_pretrained(str(model_dir), local_files_only=True, src_lang="en")
    model = M2M100ForConditionalGeneration.from_pretrained(str(model_dir), local_files_only=True)
    model.eval()
    print(json.dumps({"ready": True, "model": manifest["model"], "revision": manifest["revision"]}), flush=True)
    for raw in sys.stdin:
        request = {}
        try:
            request = json.loads(raw)
            text, target = request["text"], request["target"]
            if target not in ("es", "fr", "ar", "zh", "ja", "pt") or not isinstance(text, str) or not text.strip() or len(text) > 2000:
                raise ValueError("Invalid translation request.")
            tokenizer.src_lang = "en"
            inputs = tokenizer(text, return_tensors="pt", truncation=False)
            if inputs["input_ids"].shape[-1] > 384:
                raise ValueError("Translation segment exceeds local token limit; reduce the segment.")
            with torch.inference_mode():
                output = model.generate(**inputs, forced_bos_token_id=tokenizer.get_lang_id(target), max_new_tokens=512, num_beams=4, do_sample=False, no_repeat_ngram_size=3, repetition_penalty=1.1)
            result = tokenizer.batch_decode(output, skip_special_tokens=True)[0].strip()
            if not result:
                raise ValueError("Local model returned empty text.")
            print(json.dumps({"id": request["id"], "text": result}, ensure_ascii=False), flush=True)
        except Exception as error:
            print(json.dumps({"id": request.get("id"), "error": str(error)}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
