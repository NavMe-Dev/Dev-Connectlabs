# English female stock-reference licence

The replacement profile uses the built-in **CMU US SLT synthetic voice in Flite v2.2** to render a new reference from original text, then conditions the existing local Chatterbox engine. It does not use a raw VCTK or CMU ARCTIC speaker recording as the reference.

This is a documented commercial stock-voice permission basis. It is a technical licence review, not an administrator's listening approval or permission to publish a particular tour.

## Official permission

The [official Flite COPYING file at the pinned revision](https://github.com/festvox/flite/blob/e9e2e37c329dbe98bfeb27a1828ef9a71fa84f88/COPYING) expressly permits commercial products and grants broad use, modification, publication, distribution and sale without a fee. It applies to included files except its listed compatible-licence exceptions; the SLT voice is included.

The [SLT voice source](https://github.com/festvox/flite/blob/e9e2e37c329dbe98bfeb27a1828ef9a71fa84f88/lang/cmu_us_slt/cmu_us_slt.c) repeats that grant. The [official README](https://github.com/festvox/flite/blob/e9e2e37c329dbe98bfeb27a1828ef9a71fa84f88/README.md) identifies `slt` as the built-in US English female voice. The [CMU corpus authors' paper](https://www.cs.cmu.edu/~awb/papers/ssw5/arctic.pdf) describes both the recordings and pre-built synthesis voices as free software available for commercial and noncommercial use.

Together, these permissions support commercial stock synthesis and derivative reference conditioning. The official files contain no additional restriction prohibiting generated speech from being used as a reference for another permitted local synthesizer. This conclusion concerns these documented grants; it does not claim an independent guarantee about every jurisdiction or unrelated third-party right.

The truthful identifier is **`LicenseRef-CMU-Flite`**, rather than mislabelling this four-condition CMU grant as a generic SPDX BSD variant. The exact notice is retained in [FLITE_COPYING.txt](../../artifacts/guided-tour-english-release/licenses/FLITE_COPYING.txt).

## Conditions and provenance

- Retain the original copyright notice, licence conditions and warranty disclaimer.
- Identify modifications, including synthetic reference rendering, resampling and Chatterbox-conditioned narration.
- Preserve the original authors' names.
- Do not use Carnegie Mellon University or contributor names to imply endorsement without permission.

Suggested provenance credit: “Flite CMU-US-SLT stock synthetic voice, Carnegie Mellon University, Alan W Black and Kevin A Lenzo. Synthetic reference and Chatterbox-derived narration are modifications. No endorsement is implied.” The existing Chatterbox/model/dependency notices remain applicable too.

The historical model was built from CMU speech-synthesis data. Describing the **new reference file** as synthetic does not assert that the stock voice's historical training data contained no human speech. The rendering step recorded the native WAV and its 24 kHz mono derivative separately. Both contain the same 8.355-second original neutral reference text.

| Item | Verified value |
| --- | --- |
| Official repository | `festvox/flite` |
| Stable release | `v2.2` |
| Source revision | `e9e2e37c329dbe98bfeb27a1828ef9a71fa84f88` |
| Source archive SHA-256 | `1eebf476797cea10b4706cfbb9db9ba34f7b8ccb1fe7e0069b0b7528e0b0be46` |
| COPYING SHA-256 | `d31bceaf2823d56a8c9400f7bde3b17140e739e991eb4f203bdcf9827754ab59` |
| SLT source-file set SHA-256 | `e64de9cfb7d349fc31c5b798e6791c347d0a4fc2ad496b82a731b1863578154c` |
| Built local arm64 binary SHA-256 | `8c5cf4eee3fb1b585a27486934e9152d30085eb528a739157516b72a82117840` |
| Native 16 kHz reference WAV SHA-256 | `1f2d4a5d55afe05cd55d5aecfcd797c3b11b29030908c97dec5a79aa3c7b7e9e` |
| Chatterbox 24 kHz reference WAV SHA-256 | `1940ad28b7ea7143f9338ff80aaf99d052479d5654853fa38d8ee9278b841907` |

The config-ready release profile is [stock-female-profile.json](../../artifacts/guided-tour-english-release/stock-female-profile.json). Its reference file is `.cache/preview-speech/references/stock-flite-cmu-us-slt-reference.wav`; the profile binds that file's exact checksum and embeds the permission evidence and rendering provenance.

The [machine-readable rights manifest](../../artifacts/guided-tour-english-release/flite-stock-profile-rights.json) lists all seventeen source voice files and their hashes, source URLs, conditions and the build record. Original `festvox.org` SLT COPYING endpoints refused connections during this review; no successful fresh fetch is claimed. The pinned official GitHub distribution/voice grants and the CMU authors' paper supply the evidence instead.

Flite was built inside the local task cache with an already installed standalone Command Line Tools compiler and SDK. No system toolchain switch, sudo action, new Xcode licence acceptance, paid infrastructure or API subscription occurred.

Kokoro `af_heart` was considered but not selected. Its official Apache-2.0 model release welcomes commercial deployment, while voice-specific provenance/output-terms questions remain unanswered in the official issue tracker. This does not assert that Kokoro commercial use is prohibited; the explicit CMU stock-voice grant is the clearer evidence for this release.

Administrator listening approval remains a separate action in the signed-in production interface for each exact recording and script checksum. Technical stock-source permission must never be represented as an administrator having listened to, approved or published the tour.
