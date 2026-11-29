# Space-based guided tour builder

Open [local Guided Tours](http://127.0.0.1:5173/admin/guided-tours) while signed in as a building editor. **Add tour stop** opens three steps: select a location, choose its presentation, then review and save. **Quick setup** remains available for the existing single-view capture workflow.

## Select a location

- **Existing Space** uses the registered space ID, published room label, floor, public description, equipment relationships and saved viewpoint. Search by room number or approved name and filter by floor/category. A suitable saved view needs confirmation, not recapture. Check that it actually shows the room interior before choosing a room showcase. **Capture tour-specific view** saves an override in the tour; the original room viewpoint and Take Me There behavior stay unchanged.
- **Existing Equipment** references published equipment IDs and approved saved viewing positions. Select several items for one Equipment Showcase, or bulk add them as individual stops. Marker coordinates are label anchors, not camera locations. A saved sweep and orientation can be reused without inventing XYZ; if there is no approved viewing position, capture a tour-specific view. For a group, each selected item needs a confirmed subject view.
- **Custom Point of Interest** creates a separate tour location for reception, a painting, mural, corridor, signage or another subject. Name it, choose its category and published floor, save and capture in the existing viewer. Return to the editor to review the view or add more subject views. Saved POIs appear in the reusable point library for this administrator, building and model. They never enter room availability or occupancy counts.

The catalog uses spatial data already loaded by ConnectLabs. It excludes unpublished, archived, unrelated-building and unrelated-model sources. If a referenced source disappears, becomes unpublished, or its approved mapping changes, the stop stays in the itinerary with a review error. It does not navigate to a substitute location.

## Choose a presentation

| Presentation             | Behavior                                                                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 360-Degree Room Showcase | One slow full turn in the selected direction, then hold while narration finishes. This shows the surroundings of that viewpoint, not necessarily every part of a room. |
| Static Focus             | Hold a captured orientation without automatic rotation.                                                                                                                |
| Panoramic Reveal         | Make one controlled partial turn and hold its final view.                                                                                                              |
| Sequential Walkthrough   | Follow ordered real scan points, preserving each captured orientation; turns are optional.                                                                             |
| Multi-Point Storytelling | Focus on subjects such as paintings in order. Multiple subject views may share a panorama.                                                                             |
| Cinematic Combination    | Combine independently configured travel, focus, turns, framing and holds.                                                                                              |
| Equipment Showcase       | Visit one or several approved equipment views, focusing on each subject without an automatic room turn.                                                                |
| Custom Sequence          | Use the existing optional action editor for individual navigation, rotation, hold, focus, framing and narration waits.                                                 |

Recommendations depend on the location category and can always be changed. **Edit Camera Sequence** opens the existing advanced editor. Its storyboard represents the actions actually executed. The simple room workflow does not require technical camera fields or a second viewpoint.

**Bulk add spaces** adds only selected published records, assigns recommended styles and shows missing-view warnings. Reorder saved stops with the storyboard controls. New stops are appended to the active itinerary; existing deletions stay deleted. Selecting the same source again updates its active stop instead of creating an inventory duplicate.

## Narration and subject cues

The stop retains one continuous narration track while the camera moves through its subject views. Titles and scripts support all seven existing languages and the existing Female/Male voice selector. Missing translations remain pending.

For Multi-Point Storytelling and multi-item Equipment Showcase, review the cue for each later subject in the **actual selected language and voice**. The advanced cue editor stores separate Female/Male timestamps for each language. A missing or unreviewed variant blocks voiced playback rather than using another recording's timing. A silent camera preview can still inspect the views. Changing narration invalidates its affected cue review and recorded-audio reference; replacing a subject view also invalidates its review.

Native device speech exposes no audio clock. Its cue timing uses elapsed active speaking time and is approximate. Recorded narration uses the selected audio playback clock. Durations are shown when measured metadata is available; draft text is not presented as a measured recording. The next storytelling stop waits for narration, required camera actions and holds. Pause/resume and language changes preserve completed camera movement; explicit replay starts it again.

## Storage, recovery and insights

This implementation is a browser-local draft preview. Before the first location-source save it retains the exact previous JSON under a `:pre-location-sources-v1-backup` key. Export/import includes source references, presentation, reusable POIs, all language content and the Deleted bin. A library or draft storage failure leaves the saved draft intact.

**Preview insights** shows actual aggregate activity from authenticated full-stop/full-tour previews in this browser: starts, completions, viewed/completed/skipped stops, failures and enquiries. Point/action inspections are excluded. These counts are separate from visitor analytics and can be cleared locally.

Public publication and hosted persistence remain gated. No production migration or deployment is part of this local change. The separate [persistence proposal](SPACE_TOUR_PERSISTENCE.md) describes hosted POI reuse, source authorization, immutable published versions and future Insights integration.

See the [QA report](SPACE_TOUR_BUILDER_QA.md) for tested workflows, viewport evidence and the live-provider limitation.
