# Narration and translation review

## Available source and draft scope

The latest supplied **16-stop sequence and descriptions** are the current available source for this draft. The source walkthrough video and approved transcript have not been supplied. The previous attached master prompt contains requirements and draft examples, not a verified transcript. Do not describe the new scripts as transcript-checked or final client copy.

[`draft-tour-content.ts`](../../src/lib/draft-tour-content.ts) contains 16 visitor-friendly English scripts and corresponding draft Spanish, French, Arabic, Simplified Chinese, Japanese, and Brazilian Portuguese scripts: 112 script variants in total, with localized titles. The standalone welcome and café are distinct stops at positions 1 and 2. The required itinerary preserves all 16 positions in the exact requested order.

The requested draft details include Natalie and a neurosurgeon in the mural story, quarterly art shows, fruit and smoothie Tuesdays, refrigerators and coffee, laboratory sizes and fume hoods, digital-health offices, grants/university/regional connections, shared equipment and bench rental, and meeting/presentation facilities. These details come from the supplied brief; they still need transcript and current-facility review. No narration adds equipment specifications, promises funding, or guarantees current occupancy or availability. The medical device wing and IRCAD in-residence initiative remain explicitly **planned**, with current operational status unconfirmed.

Changing artwork, amenities, equipment, room use, and occupancy information remains editable per language in the admin draft. Client approval must precede production publication. A saved local edit or placement confirmation is not approval of narration content.

## Voice and subtitle behavior

Development narration supports female and male profiles in all seven languages through the replaceable local Chatterbox provider, with curated browser voices as a device-only fallback. Model output is synthetic draft audio requiring review. The 16-stop reference calls for up to **224** language/profile tracks. That expected count does not establish that preparation has finished or that any recording has been approved. Matching existing audio is reused by script, language, profile, and engine hash; revised scripts require new assets.

Studio subtitles use measured sentence boundaries and actual audio playback time. Browser subtitles follow utterance segment starts. Voice samples and active narration share cancellation so they cannot overlap. The controller waits for confirmed Matterport arrival and the authored settling pause before narration, and waits for narration/cue completion before automatic progression.

A language change keeps the current stop index, stops its previous audio/captions, and restarts that stop’s selected-language narration. A missing translation shows **Content pending** instead of speaking an English fallback. A location still awaiting semantic confirmation shows **Location confirmation pending**, retains its sequence position, and issues no navigation or narration. Previous/Next allow manual review in the requested order. Arabic uses RTL layout; Chinese and Japanese remain Unicode text. These behaviors do not make draft translations suitable for final publication.

## Approval checklist

- Compare every English script with the original video/transcript once supplied and verify current operational facts with the client.
- Review all seven titles, descriptions, narration scripts, accessibility descriptions, and subtitles with qualified language reviewers. Verify Arabic RTL and Chinese/Japanese rendering in context.
- Verify pronunciation of Connect Labs, The Pearl, Natalie, IRCAD, and relevant room names in both narration profiles. Listen to complete clips; a short sample does not establish full-track quality.
- Review recorded duration, caption timing, gaps, loudness, licensing, and comfortable camera movement in the actual location sequence.
- Confirm planned/upcoming wording for IRCAD and other future facilities until current operational status is approved.
- Keep unreviewed scripts, translations, and synthetic audio in draft preview. Missing approved content remains pending; it must not be presented as final published media.

Historical [MULTILINGUAL_VOICE_QA.md](MULTILINGUAL_VOICE_QA.md) and [FULL_AUDIO_CACHE_QA.json](FULL_AUDIO_CACHE_QA.json) record prior 15-stop audio checks. Their counts and findings are historical and do not certify the revised 16-stop scripts or any newly generated audio.
