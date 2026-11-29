# Guided tour camera sequences

Camera Sequence is an optional extension to the existing local guided-tour draft. Quick setup still captures one real Matterport view, saves it, and continues to the next unfinished stop. It retains its existing single forward turn when no advanced sequence is configured.

## Configure a stop

Open `/admin/guided-tours`, select a stop, and choose **Customize Camera Sequence** or the **Camera Sequence** tab followed by **Enable advanced setup**. This starts with the stop's existing reviewed view when one is available; it does not create or restore storytelling stops.

| Movement type           | Behavior                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| Static Focus            | One captured view, no automatic rotation, and an optional hold.                                                 |
| Panoramic Rotation      | One captured view with an independent angle, direction, duration or speed, and final hold.                      |
| Sequential Walkthrough  | Multiple real scan points visited in order. Rotation is off for new points until enabled.                       |
| Point-to-Point Showcase | Distinct viewpoints with native direct, fade, or supported smooth transitions.                                  |
| Cinematic Combination   | Multiple points with independent rotations, holds, framing, and narration cues.                                 |
| Custom Camera Sequence  | An editable action storyboard containing navigation, rotation, hold, orientation, framing, and narration waits. |

Static and panoramic modes use the first point. Additional points are retained when switching between movement types. The configurable point limit is bounded at 32; the action limit is 192.

## Capture and manage points

Choose **Add Scan Point**, navigate freely in the existing viewer, then **Capture Current View**. The saved point contains the actual model, sweep, floor, position, camera direction, and a thumbnail when the SDK supplies one. The editor reopens on the same storytelling stop. **Replace View** updates the selected point and clears its confirmation.

Use **Point name** to rename the selected point. **Go to Point** inspects it in the existing viewer; **Preview Current Point** previews its configured actions. Inspecting a point does not approve its persistent review status. **Confirm Viewpoint** records the administrator's check that the subject and framing are correct.

Points support drag-and-drop ordering plus accessible Up/Down buttons, duplicate configuration, and removal. A duplicated configuration still needs confirmation or replacement with the intended real view. Removing a point referenced by a custom action produces a validation error until that action is repaired or removed.

Every point may have its own rotation, hold, transition, starting orientation, optional ending orientation, framing, and narration timestamp. Static Focus hides rotation and ending-orientation controls. A nonzero rotation duration determines its pace; with zero duration, the selected degrees-per-second speed is used. Ending orientation changes happen only when explicitly configured.

## Storyboard and preview

The storyboard is generated from the same actions executed by the tour controller. It displays each action's order, point, duration, movement, and review state. Custom mode allows action editing, duplication, removal, and reordering with Up/Down controls.

Custom sequences begin with navigation to a captured point. Camera actions must operate on the current point; navigate first before referring to another point. Actions can run after the prior action, at a narration timestamp, or after narration completes. Camera commands remain serialized so they cannot fight each other.

After changing points, order, actions, or movement settings, confirm **I reviewed this camera sequence** and **Save changes**. Full-stop and full-tour preview require valid reviewed configurations. Point inspection can bypass review only in an ephemeral owner preview; it never writes approval to the saved draft.

Available previews are **Preview Current Point**, **Preview Selected Action**, **Preview Complete Stop**, and **Preview Full Tour**. Each point remains inside its original storytelling stop, so adding points does not increase the tour's stop count.

## Narration and interruptions

One selected multilingual narration track belongs to the whole stop. Moving between points does not prepare or restart the narration. Timestamp actions use that selected track's playback progress. A cue beyond the end of the selected narration is reported as an error rather than silently completed; different languages may need different pacing or cue review.

The next storytelling stop waits for camera actions, narration, and required holds. If the camera finishes first, the final view stays still. If narration finishes first, the remaining actions finish. Rotations do not repeat to fill time.

Pause preserves the action, point, cumulative rotation, and remaining hold. A provider command already in flight may settle safely before resuming. Completed angular segments are counted across pauses and language changes; moving to a different stop or explicitly replaying starts that stop's sequence again. Manual viewer input interrupts automatic control. Exit invalidates pending work and stops audio.

Failures provide Retry, Skip Action, Skip Stop, Continue Without Voice, and Exit where applicable. Skipping a failed navigation does not authorize rotation at a point the viewer never reached.

## Native SDK support

The adapter uses relative `Camera.rotate` increments for deliberate clockwise or anticlockwise movement, including a single full revolution. It avoids shortest-path absolute interpolation for long rotations. Supported absolute framing uses `Camera.setRotation` and optional `Camera.zoomTo`. These capabilities are documented by [Matterport Camera](https://developers.matterport.com/reference/camera/).

Navigation uses real captured sweeps and [Matterport Sweep.moveTo](https://developers.matterport.com/reference/sweep/). Smooth travel requires a supported connection in the actual sweep graph. A disconnected or unsupported route reports a direct/fade alternative; it does not invent intermediate coordinates or move through walls. Direct and fade transitions provide viewpoint changes rather than claiming a physical walking path.

SDK documentation and isolated browser tests establish different evidence from live-model verification. See [the camera sequence QA report](CAMERA_SEQUENCE_QA.md) for the current live-provider result.

## Drafts, backup, and recovery

The draft remains scoped by administrator, scan, model, and browser. Before advanced edits, an exact copy of the earlier saved payload is retained under the separate `:pre-camera-sequence-v1-backup` storage key. **Download original draft backup** exports it in the existing import format. The backup is retained through normal edits; deliberate permanent deletion of an entire tour removes its recovery copies.

Existing single-view stops require no migration write and keep their current behavior. Optional sequence data lives inside a stop's edit record, so export/import and Deleted bin restoration retain its points, actions, translations, and review state together. Malformed sequence data produces a recoverable validation message while preserving the rest of the draft and bin. **Use Quick setup for this stop** can remove the optional sequence after backup, without changing other stops.

This implementation changes browser-local drafts only. It introduces no production migration, publication API, hosting change, or deployment. The current Publish gate remains in place.
