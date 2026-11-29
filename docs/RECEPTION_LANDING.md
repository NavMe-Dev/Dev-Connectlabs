# Reception landing

The introduction now ends on an edited reception photograph instead of a live
Dollhouse. The photograph removes the Acer monitor and captured browser/UI
controls from the user's reference. It does not change the Matterport scan;
objects in the interactive tour remain as captured. Explore the Space enters
Walkthrough through the existing, retained SDK connection.

Asset: [reception-landing.png](../src/assets/reception-landing.png).
Created with the built-in image generation/editing tool from the user's attached
reception screenshot. This is an AI-edited presentation image, not updated scan
geometry. The original generated image is retained separately.

The image loads during the introduction and crossfades in during its final
stage. The 15-second clock, Skip, Replay, reduced motion, Ask Craig, navigation
and public data remain intact. SDK readiness is reported separately from image
readiness. An image failure keeps direct entry available and shows an error.

## Edit prompt

Edit the user's most recent attached screenshot of the Connect Labs reception interior. Use case: precise-object-edit. Deliver a high-resolution photorealistic landscape 16:9 background photograph for the same website's landing screen. Preserve the exact reception room, viewpoint, furniture placement, orange perforated wall, lit 'connect labs BY WEXFORD' wall signage, wooden reception counter, chairs, carpet, shelves, doors, lighting and architectural details. Remove ONLY the Acer monitor/computer on the right side behind the counter, including its stand and cables, reconstructing the orange perforated wall and countertop naturally in the removed area. Remove ALL captured UI/browser elements: browser tabs/address bar, white site header, 3D/2D/Search buttons, NavMe credit badge, bottom viewer controls and Ask Craig button. Fill those covered areas naturally with the underlying room, preserving perspective. Output only the clean interior photograph edge-to-edge, no website mockup or overlays. Do not invent furniture, alter branding, add people or redesign the room. This is an edited version of the supplied exact reception frame, not an unrelated room.

## Verification

- TypeScript, production build and 187 unit tests passed.
- Ten distinct cinematic browser checks passed: four viewport/replay checks,
  full timeline with delayed SDK, reduced motion, missing floorplan, reception
  image failure, and desktop/mobile landing actions. The two image-error checks
  passed after correcting the status visibility and image-only failure fixture.
- Real SDK checks use the unchanged published model `dAEG5d4UhFo`.
- No database, model, saved viewpoint or equipment record changes.
