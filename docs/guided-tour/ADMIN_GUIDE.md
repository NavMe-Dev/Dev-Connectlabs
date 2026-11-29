# Guided Tour draft management

Open `/admin/guided-tours` while signed in as a building editor. The account menu also links to **Guided Tours**. This editor manages a local browser draft for the current admin, scan, and model. It does not change the production experience or share edits with other admins.

Use **Add tour stop** to reuse an existing space or equipment view, or create a separate custom Point of Interest. The three-step builder recommends one of eight presentation styles. **Bulk add spaces** adds only selected published records. See the [space-based builder guide](SPACE_TOUR_BUILDER.md) for capture, reusable points, subject cues and preview insights.

## Quick setup

The editor opens on **Quick setup**. The reference scripts are already included; the main remaining step is to show each stop in the model.

1. Choose **Start quick setup**. If the scan has one published floor, it is selected automatically; otherwise choose **Quick setup floor**. Existing unsaved edits are saved before capture begins.
2. Walk to the named subject in the existing 3D viewer and face the view you want visitors to see. Select **Save view & next** to confirm that this is the correct location and camera direction. The actual view is captured, marked reviewed, and saved immediately, then the next unfinished stop opens.
3. Repeat for the remaining stops. Reviewed and deleted stops are skipped. Use **Setup floor** if you move between floors. **Finish setup** returns to the editor; **Continue quick setup** resumes at the first unfinished stop, including after a page reload.
4. Preview the complete tour. Use **Prepare narration · 7 languages** to prepare the available scripts together when local narration is enabled.

Each stop uses one saved camera position and the direction captured in Quick setup. Playback makes a single forward sweep, stops before returning to the initial direction, and holds there until narration finishes. Pausing, resuming, or changing language keeps the rotation progress; deliberately replaying a stop starts it again. Reduced motion keeps the view still. Quick setup has no angle, timing, or additional-point requirements. **Customize Camera Sequence** opens optional advanced settings for this individual stop; see [Camera sequences](CAMERA_SEQUENCES.md). Older legacy camera fields remain preserved in exports.

Choose a stop or **Edit** to open its individual settings. The **Overview**, **Viewpoints**, **Camera Sequence**, **Narration**, and **Review** tabs remain available. Quick setup confirms location placement only; script, translation, audio, and publication approvals remain separate.

## Select and edit the itinerary

**Tour itinerary** defaults to **Connect Labs · reference sequence**, starting with 16 reference stops in their original order. A stop with missing content or an unconfirmed location remains in its original position. Stops you explicitly delete are excluded from the saved draft and its preview. Sequence numbers are tour positions, not floors or room numbers.

Choose a stop to edit its language, title, and narration script. The supplied reference contains draft English, Spanish, French, Arabic, Simplified Chinese, Japanese, and Brazilian Portuguese copy. All scripts and translations require client review. Missing narration in a selected language shows **Content pending**; it does not speak English under another language label. **More options** contains the optional visitor description and accessibility audio description.

Use **Save changes** to commit individual edits in this browser before previewing or using the manual capture controls. Quick setup saves edits as it starts and saves each confirmed capture automatically. Closing with unsaved edits asks whether to discard them. The save button is disabled when there are no unsaved changes.

The **Custom itinerary · create, delete and reorder** option retains earlier custom ordering, custom stops, and deleted-stop selections. Create, reorder, and **Include in quick tour** controls apply there. Switching itineraries preserves both configurations. New deletions apply across both itineraries; switching does not restore a deleted stop.

## Delete and restore

Choose **Delete** on a stop card or **Delete stop** in the editor, then confirm **Move to Deleted bin**. The stop's narration, translations, saved viewpoint, and original position are retained. **Delete tour** moves the entire draft to the bin. These actions also save current changes immediately on this device.

Open **Deleted bin** to **Restore** an item or choose **Delete permanently** and confirm. Restore the whole tour before restoring individual stops inside it. Permanent deletion removes the item from the bin; it cannot be restored there. After permanently deleting a whole tour, **Create tour** starts an empty custom itinerary.

The draft and bin stay scoped to this admin, scan, model, and browser. Reloading preserves them, but clearing browser storage removes them. Export a draft if you need a separate backup.

## Confirm the actual location

No reference stop is automatically assigned from its old room-code hint. A published saved room view can be a useful candidate, but it does not prove that the correct subject is visible. Use [STOP_PLACEMENT_REVIEW.md](STOP_PLACEMENT_REVIEW.md) to guide the review of all 16 locations.

1. Inspect the intended stop in the active Matterport model. Confirm the subject, public visibility, and incoming route from the preceding stop.
2. Choose **Use an existing room view**, or choose the correct published floor and **Capture current Matterport view**. Save existing changes before capture. Navigate to the intended scene in Inside view, let the camera settle, and capture the actual sweep and pose.
3. Inspect the saved framing, then check **I checked that this panorama and camera direction show this tour stop**. To change the framing, face the subject in the viewer and capture a replacement view.
4. Select **Save changes**, preview the stop, and review it in the exact tour sequence. This checkbox confirms local placement review; it is not approval to publish the content or media. Quick setup combines capture, explicit confirmation, and saving into **Save view & next**.

Changing a selected room or captured view clears the placement confirmation. If the saved model, sweep, room, or public floor is invalid, choose or capture a valid view and review again. Capture consistency checks cannot identify the subject for you. Do not assign a floor or camera location using the sequence number.

## Prepare and preview narration

**Narration voice** offers **Female** and **Male**. English **Female** uses **Samantha** when that voice is installed on the visitor’s device, including its enhanced variant. The selector shows the actual voice name, and both **Listen to voice** and tour narration use it without generating or preloading studio audio. If Samantha is unavailable, English Female uses the cached studio fallback. Male and the other six languages retain studio narration when the local engine is enabled. These are synthesized draft voices. Device-only development is available if the engine is disabled; English then prefers Samantha and Daniel where installed. Novelty voices are excluded. **Listen to voice** previews a short sample. Voice choice is remembered per language in this browser separately from saved tour content. Samples stop before tour playback. With studio support enabled, provider/profile changes apply at the next stop so a current Samantha track cannot switch to another voice mid-stop. In device-only mode, voice changes apply at the next sentence.

Run `npm run setup:preview-speech` once to install the free local model and licensed reference clips. Run `npm run prepare:guided-tour-audio` to prepare the reference narration with one model load, or add `-- --samples` for a short check. The 16-stop reference requires up to **224** language/profile tracks: 16 stops × seven languages × two voices. This is the expected set, not a claim that generation or review has completed. Previously cached clips are reused only when their script, language, profile, and engine version match.

After saving script changes, **Prepare narration · 7 languages** prepares the current draft tracks and reuses matching audio. Preparation can be cancelled and resumed; completed files remain cached. The player prepares selected playable tracks before starting. Generation runs locally, without a paid speech subscription or transmission of narration scripts to an online speech service. Apple Silicon uses the MLX backend. See [VOICE_MODEL_LICENSES.md](VOICE_MODEL_LICENSES.md) for model, dependency, and reference credits.

**Preview full tour** shows the current stop count and opens the saved draft in the existing 3D viewer for the signed-in editor. Press **Start Guided Tour** to begin. For a confirmed stop, the controller waits for the correct Matterport arrival and settling pause before narration, then waits for narration and all configured camera actions and holds before advancing. Previous and Next follow the sequence; language switching restarts narration at the current stop without restarting the tour. The player includes pause/resume, replay, volume, subtitles, and Stop Tour.

An unresolved location shows **Location confirmation pending** without moving the camera or playing narration. The stop still counts toward the displayed tour total. Use Next or Previous to inspect adjacent stops manually. A missing narration track shows **Content pending** and also waits for manual navigation. Pending stops are never silently removed or advanced past automatically.

## Publication remains gated

The source video/transcript, approved translations, and approved recordings have not been supplied. The latest 16-stop brief is the available draft reference. Review all changing facility, artwork, equipment, room-use, and program information before publication. The medical device wing and IRCAD in-residence initiative remain planned, with current operational status unconfirmed.

**Publish** remains disabled. **Why is Publish unavailable?** explains the required content/media approvals, location review, approved production migration, and secure publishing workflow. Recorded-audio upload remains withheld until that workflow is ready. Browser storage is a development draft store, not the production CMS. No deployment or hosted database migration is authorized by saving, preparing, previewing, or confirming a location.
