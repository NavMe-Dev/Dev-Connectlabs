# Local multilingual voice preview checks

The local MLX Chatterbox draft generated and cached all 14 first-stop samples: female and male narration for English, Spanish, French, Arabic, Chinese, Japanese, and Portuguese. Every sample has playable WAV audio, measured duration, and caption timing derived from generated audio frames.

The cache version tested is `mlx068-chatterbox4bit-cfg0-r12-vctk225226-v1`. The non-English configuration uses guidance 0, repetition penalty 1.2, and seed 42. An earlier Arabic male candidate produced extra speech and was rejected before this cache version was prepared.

## Offline transcription screen

The 14 samples were transcribed on this Mac with multilingual `openai/whisper-base`, revision `e37978b90ca9030d5170a5c07aadb050351a65bb`, using CPU inference with network access disabled. Separate language-token detection matched the intended language for all 14 samples. No sample crossed the coarse screening thresholds for excessive or missing text; no earlier unrelated Arabic phrase was detected in the accepted male sample.

The character error rate below compares normalized written text with automatic transcription. It is a diagnostic measure, not a voice quality or pronunciation score. Proper names, Japanese transliteration, and Chinese traditional/simplified character differences increase this value.

| Language   | Voice  | Audio seconds | ASR character error rate | Detected language |
| ---------- | ------ | ------------: | -----------------------: | ----------------- |
| English    | Female |          9.64 |                     3.9% | English           |
| English    | Male   |          8.04 |                     0.8% | English           |
| Spanish    | Female |         15.72 |                     3.3% | Spanish           |
| Spanish    | Male   |         15.64 |                     3.9% | Spanish           |
| French     | Female |         14.60 |                    26.3% | French            |
| French     | Male   |         14.80 |                     5.9% | French            |
| Arabic     | Female |         14.52 |                    13.9% | Arabic            |
| Arabic     | Male   |         15.32 |                    12.0% | Arabic            |
| Chinese    | Female |         13.12 |                    45.5% | Chinese           |
| Chinese    | Male   |         16.00 |                    30.9% | Chinese           |
| Japanese   | Female |         11.52 |                    36.4% | Japanese          |
| Japanese   | Male   |         12.72 |                    42.4% | Japanese          |
| Portuguese | Female |         14.60 |                    12.2% | Portuguese        |
| Portuguese | Male   |         15.40 |                     8.8% | Portuguese        |

## Review limitations

These are synthesized draft voices. The transcription screen does not establish native pronunciation, naturalness, gender presentation, translation accuracy, or client approval. ConnectLabs and The Pearl are imperfectly recognized in several languages. The French female transcription omitted the opening welcome sentence. A separate transcription of that 3.54-second opening segment did not match the written welcome, so native listening is required to distinguish poor pronunciation from ASR error. Japanese wording and Chinese character differences also need native review.

The first-stop transcription screen covers 14 samples, not all 210 stop/language/voice combinations. Full-tour cache preparation completed all **210 clips**: 15 reference stops × seven languages × two voice profiles. Native WAV decoding, measured duration versus caption metadata, and caption boundaries passed for every file. The coarse sentence/clip pacing screen raised no flags. The audio totals 142.27 MiB and 51.79 minutes across all languages and both profiles; this is the combined asset duration, not one tour's duration. The sanitized aggregate results are in [FULL_AUDIO_CACHE_QA.json](./FULL_AUDIO_CACHE_QA.json).

These file-health checks do not approve the spoken content. Production publication remains separate from the local draft checks.

Local diagnostic artifacts are `.cache/preview-speech/sample-manifest.json` and `.cache/preview-speech/reference-asr-qa.json`. They remain outside the committed source tree and are not published assets.
