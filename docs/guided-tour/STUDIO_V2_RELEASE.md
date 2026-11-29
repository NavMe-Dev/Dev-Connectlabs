# Guided Tour Studio 2.0 — local preview and release plan

## What is implemented locally

- The admin editor now follows the existing Space Analytics pattern: a wide right-side drawer contains the scrollable storyboard and a stop editor with Overview, Viewpoints, Camera, Narration, and Review tabs. The existing Matterport viewer remains visible beside the drawer on desktop and is not duplicated. On mobile the editor fills the viewport. The storyboard can be resized or hidden; viewpoint capture closes the drawer and uses the existing viewer.
- Existing browser drafts remain under their original per-user, scan, and model key. The first save after the studio update also stores the previous value under a backup key. Export and import use a versioned JSON envelope and refuse a different scan or model. Export a copy before changing devices or clearing browser data.
- Point A and Point B capture can store a small screenshot from the current SDK view. A missing screenshot shows a neutral placeholder. Viewpoint review is still a human confirmation; a different sweep is not proof of an opposite-side location.
- Camera presets are Static Focus, Single-Point Reveal, Two-Point Cinematic, Full Space Overview, Storytelling Focus, and Reduced Motion. The existing reviewed two-point route retains 110° at each point. Existing one-point overview behavior remains available. The current visual timeline shows camera, voice, subtitle and event tracks, but its bars are schematic. It is not a frame-accurate video editor or audio waveform; measured duration is shown only when available.
- The draft visitor preview retains the original 16-stop order and offers four chapters, a stop list, and a completion card. Preview Current Stop opens one stop in the existing viewer. Pending stops remain visible and cannot silently navigate to an unverified point.
- Script edits invalidate the previous language audio metadata and mark camera cues for review. Timed cues use narration progress when the narrator reports it. The Web Speech fallback uses elapsed time, so its cue timing is approximate.
- Publish remains unavailable. The editor shows the actual location and draft-script counts and links each unreviewed location to its Viewpoints tab. Signed-in building editors can preview their own device-local draft on the deployed admin route; a public query string cannot open that draft.

## Server draft and publishing proposal — not applied

The current local draft is **saved on this device only**. Before any migration, an authorized administrator should export it and compare its checksum and timestamp with the proposed server record. A migration screen should show a field-level diff and require an explicit choice to import, merge, or keep the newer server version. Do not automatically overwrite another editor's work.

Proposed tables:

| Table                      | Purpose                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `guided_tours`             | Tour identity, building/model scope, current published version, owner and status.                          |
| `guided_tour_versions`     | Immutable version snapshots, draft parent version, revision number, author, created time and content hash. |
| `guided_tour_assets`       | Language, voice, stop, version, storage path, MIME type, duration, checksum, rights and approval state.    |
| `guided_tour_publications` | Auditable publish event and previous-version pointer for rollback.                                         |
| `guided_tour_events`       | Privacy-minimized visitor events after analytics approval.                                                 |

Server writes should require the existing building-editor authorization and row-level security scoped to the building. Save should be compare-and-swap against the revision last read by the editor; a conflict returns both versions for review. A publish transaction should validate every required viewpoint, translation, caption, male/female audio asset, ownership and rights field, then atomically change the public version pointer. Public reads should see only the immutable published version and approved public assets. Rollback should change the pointer to a previously approved version, with an audit event. The existing draft tables and migrations should be reviewed before creating new objects.

Suggested versioned private audio key: `guided-tour/{tour-version}/{language}/{voice}/{stop-id}.mp3`. Serve draft audio only to authorized editors; serve approved published audio via the existing approved infrastructure. Do not ship local speech service routes, Mac paths, native voice assumptions, or unverified online speech rights into the public experience.

## Analytics proposal — no live data claimed

After consent and data-retention review, emit coarse events for start, stop arrival, pause, replay, skip, navigation failure, audio failure, completion, and existing enquiry conversion. Use a random per-session ID, tour version, chapter/stop ID, language, voice profile and broad device class. Avoid GPS, camera tracking and raw IP storage. Aggregate counts and rates in the existing Insights dashboard; show recommendations only above a minimum sample size. No analytics backend or dashboard integration was added in this local preview.

## Release gates

**Critical:** Publication and cross-device persistence still need approved migrations, RLS review, an authorized server workflow, versioned audio storage and rollback testing. Draft scripts, translations and narration are unapproved.

**High:** Verify each of the 16 physical locations and second viewpoints in the real Matterport scan. Complete and review all required recordings, timed subtitles and rights. Test camera movement and manual interruption with the real SDK, including slow networks.

**Medium:** The timeline does not yet support selecting and editing individual tracks. Camera cue timing needs real-recording review for every language and voice. The studio thumbnails are available only for newly captured views with screenshot support.

**Low:** Consider a richer audio track visualization after approved recordings exist. Do not fabricate a waveform.

This preview is **not production ready**. No hosted database migration or deployment is included.
