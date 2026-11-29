# Local draft voice model and reference credits

The local studio engine uses [Chatterbox Multilingual](https://github.com/resemble-ai/chatterbox) by Resemble AI and the [published model weights](https://huggingface.co/ResembleAI/chatterbox), which list the MIT license. Keep the upstream [license and copyright notice](https://github.com/resemble-ai/chatterbox/blob/master/LICENSE) with any future distribution of the engine or weights. The generated preview is synthetic draft narration and does not represent a recording or endorsement by the reference speakers.

On Apple Silicon, the faster backend uses [MLX Audio](https://github.com/Blaizzy/mlx-audio) (MIT) and [mlx-community/chatterbox-4bit](https://huggingface.co/mlx-community/chatterbox-4bit) (Apache 2.0 model metadata). The pinned model revision is `f1d7b9696e1b6242e64eb8c4a823b6d1a50425a8`; the S3 tokenizer revision is `e0c9886f0e1c35ae85b1f27277416fb19fc72bec`. Preserve their respective upstream license and attribution notices with future distributions.

Japanese text normalization uses [pykakasi](https://github.com/miurahr/pykakasi) under GPL-3.0-or-later. This does not impose a subscription charge. Any future distribution of the installed inference environment must include and comply with its license; do not describe the entire dependency stack as MIT-only. The MLX adapter records `watermarked: false` because this port does not implement the upstream Perth watermark; the PyTorch adapter retains the upstream watermark. All outputs remain visibly identified as synthetic draft narration.

The female and male reference clips come from the CSTR VCTK corpus, version 0.92:

- Authors: Junichi Yamagishi, Christophe Veaux, and Kirsten MacDonald.
- Publisher: University of Edinburgh, Centre for Speech Technology Research.
- Dataset: [CSTR VCTK Corpus v0.92](https://doi.org/10.7488/ds/2645).
- License: [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).
- Female reference: speaker `p225`, file `p225_003_mic1.flac`.
- Male reference: speaker `p226`, file `p226_003_mic1.flac`.
- Download mirror: [sanchit-gandhi/vctk](https://huggingface.co/datasets/sanchit-gandhi/vctk), revision `73ef4ee7d49a6fed4ea1efd65f82b4c95faeb9de`.
- Modifications: the recordings condition local cross-language synthetic narration. Outputs contain new draft scripts; they are not the original recordings.

Checksums and downloaded reference metadata are recorded in `.cache/preview-speech/references.json`. Retain this attribution with any later redistribution of derived audio. Approval of final scripts, pronunciation, translations, and voice quality is still required before publication.

The unofficial Microsoft Edge speech client is not used for this preview. Its commercial redistribution permissions were not sufficiently clear for the requested use. No paid speech subscription or online synthesis endpoint is configured.
