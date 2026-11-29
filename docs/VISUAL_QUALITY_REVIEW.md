# Visual quality and guided look around — 20 November 2026

This is the historical review of the 360° release. The user's subsequent
[native-transition request](CINEMATIC_TRANSITION_REPAIR.md) supersedes its
per-stop look around and covered guided travel.

**Release `2188a02` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deployment `dep-dbvuivl9el5s73ej6igg` reached `live` at 06:32:49 UTC.
All 78 checked entry, code, style, responsive-image and floorplan files match the
clean release build on both the custom domain and the Render address.

The update preserves image detail on phones and larger screens, defers secondary
panels, covers application-directed panorama transitions while imagery loads,
and adds a slow 360° look around at each guided stop.

**Mobile native-panorama quality acceptance remains open.** The deployed app
improvements do not establish that Matterport's mobile imagery or source mesh
is fully repaired.

Production evidence: [deployment](production-verification/20261120-quality/deploy.json),
[custom-domain file identity](production-verification/20261120-quality/custom-domain-assets.json),
[Render file identity](production-verification/20261120-quality/render-assets.json),
[clean build and tests](production-verification/20261120-quality/clean-release.json).

## Production behavior check

The real provider desktop check passed on the custom domain. The same saved
stop rotated 71.3° over ten seconds, retaining the same position and sweep;
the iframe stayed mounted. No runtime errors, provider failures or backend
mutations were recorded. Its [tour screenshot](production-verification/20261120-quality/production-desktop-tour.png)
shows the deployed view. The first mobile context timed out during document
navigation before receiving publication or provider data; that run remains
failed in the [first results](production-verification/20261120-quality/production-first-results.json).

A focused mobile check then reached the real SDK and publication. The test
requested a 390 × 844 outer viewport with DPR 3, but the cross-origin provider
iframe itself reported DPR 1 and a 390 × 844 backing canvas, without CSS filters
or scaling. This emulation mismatch prevents conclusions about physical-phone
high-density rendering. Only 19 provider image responses had completed after ten seconds;
the [saved image remained soft](production-verification/20261120-quality/production-mobile-soft-image.jpg).
A requested first tour stop stayed in Traveling beyond the 30-second check.
The loading cover remained in place, with no viewing time or automatic rotation
consumed. This run **failed**; no runtime errors, backend mutations or human
verification challenge were observed. Cancelled provider requests during teardown
are recorded separately. See [mobile results](production-verification/20261120-quality/production-mobile-results.json)
and the [arrival timeout](production-verification/20261120-quality/production-mobile-arrival-timeout.png).

The public SDK has no documented live
pixel-ratio/render-scale/graphics-quality setter. A 1170 × 2532 screenshot does
not reconfigure the live canvas or recover texture detail that has not loaded.
No iframe supersampling or cross-origin canvas modification is applied.

Normal Chrome successfully fetched and hashed all 78 custom-domain files. Direct
Node/curl connections to that domain timed out from this environment, while the
Render address responded normally. This is an observed access difference, not
evidence of an application rendering failure or a diagnosed DNS cause.

## Visitor experience

- Auto image quality uses the actual display density. Phone, tablet, Save Data
  and connection classifications no longer impose a permanent smaller image.
  Reception image selection accounts for portrait cropping as well as width.
  Larger replacements decode before replacing the displayed image; failed
  upgrades retain the preceding frame. An initial image failure tries the
  original PNG before reporting an error.
- Reception and floorplan variants use lossless WebP. Versioned URLs avoid
  reusing the earlier lossy cached files. The original floorplan is loaded when
  its view is used. Originals remain the resolution limit: the reception source
  is 1672 × 941; upscaling cannot recover missing detail.
- Accessibility and guided panels load on intent or opening. Admin workspace
  code loads on entry. Each deferred panel has local loading, retry and close
  controls. The live Matterport iframe stays mounted throughout.
- Application-directed room, equipment, accessibility and tour moves display a
  decoded photograph of the previous view while the destination loads. If an
  exact display-density screenshot is unavailable, an opaque branded cover is
  used. The app verifies the actual destination, allows five seconds for native
  image streaming, then reveals it over 400 ms. A resized screen discards the
  old photograph rather than stretching it. Failed or cancelled arrivals clear
  the cover; cancellation retains the navigation lock until an issued native
  move settles. Manual mode selection cancels initial Inside loading.
- A standard guided stop lasts at least 45 seconds: three seconds still, one
  slow turn, then three seconds still. Longer descriptions can extend it to
  two minutes. The turn changes heading at the same photographic scan point;
  it does not translate through the mesh. Existing published stop descriptions
  remain usable for the content the owner will add later.
- Details, manual camera interaction and hidden tabs pause the turn and viewing
  time. Resume uses the current heading without a catch-up spin. Reduced motion
  keeps manual stops and disables automatic rotation and advancement. An SDK
  rotation already issued can finish its bounded step of at most 3°/100 ms.

## What the provider check established

The local desktop diagnostic used the real anonymous publication and existing
SDK connection. At 1920 × 1080 and DPR 1, the native canvas was also 1920 × 1080,
with no CSS filter or transform. The camera stayed at the same pose. Image
responses increased from 30 at arrival to 119 after five seconds, remaining 119
at ten seconds. The saved SDK photographs visibly sharpened during this period.
This supports progressive provider streaming as a cause of initial panorama
softness; our responsive reception images are a separate rendering path.

The same session observed a guided stop rotate 67.3° over ten seconds without
changing its sweep or position. No page errors or backend mutations were
recorded. This diagnostic ran against a development working tree before the
new transition cover was added; it is diagnostic evidence, not verification of
the final deployed artifact. Its mobile context encountered provider human
verification and stopped without interacting with the challenge.

Evidence: [diagnostic results](production-verification/20261120-quality/local-diagnostic.json),
[arrival image](production-verification/20261120-quality/desktop-arrival.jpg),
[five seconds](production-verification/20261120-quality/desktop-after-5-seconds.jpg),
[ten seconds](production-verification/20261120-quality/desktop-after-10-seconds.jpg),
[image fidelity](production-verification/20261120-quality/image-fidelity.json).

## Verification and limits

The final source passes 402 unit tests and the production build in an isolated
checkout of the release commit. [Application regression results](production-verification/20261120-quality/application-checks.json)
record the browser checks and their scope. Browser
regressions cover desktop/mobile full turns at a fixed scan point, no viewing
time consumed behind the loading cover, pause/resume, reduced motion,
cancellation, reception entry, retained iframe, admin viewports, deferred panel
fetches and genuine module-failure retry. Browser fixtures verify application
behavior; they do not establish native provider image quality. Viewport
emulation is not a physical-phone test.

Matterport controls its own panorama textures. Its
[App PLAYING state](https://developers.matterport.com/reference/app/) reports
interaction readiness, not completion of high-resolution image streaming. The
supported [Renderer API](https://developers.matterport.com/reference/renderer/)
provides screenshots; it does not expose a force-quality setting or a
texture-complete event. The five-second allowance is based on the observed
desktop run, not a guarantee on every connection. No undocumented quality URL
parameter or private texture API is used. The generic
[Settings API](https://developers.matterport.com/reference/settings/) does not
document a quality key that can be used to change this behavior.

The original stored mesh is unchanged. Saved-point
[Sweep transitions](https://developers.matterport.com/reference/sweep/) retain
native fade behavior underneath the cover; no application-directed mesh fly
through is used. Manual free navigation and defects already present in a
photographic source remain subject to the original scan. Editing or rescanning
that source is required where its own image or geometry lacks coverage.

## Hosted Matterport scope and remaining acceptance

The user confirmed that model-owner/export access is unavailable and requested
continued use of hosted Matterport. This release keeps that renderer and model;
there is no exported replacement viewer or source-mesh editing in scope.

1. Retain full-quality application imagery and covered moves between verified
   capture points. Do not use undocumented provider quality settings or invent
   image detail. Published descriptions remain available for added stop content.
2. Resolve the test's outer/iframe density mismatch before interpreting it as
   a provider rendering limit. If physical phones reproduce softness or loading
   stalls, provide the measurements to Matterport for a supported hosted fix.
   No support message has been sent by this task.
3. Recheck physical phones, a constrained connection, each published tour stop
   and transition, manual rotation, pause/resume and content readability before
   closing visual acceptance. Current checks sample the first real tour stop;
   they do not certify every source scan.
4. Original mesh or photographic defects cannot be repaired through this
   embedded API. Application-directed travel avoids mesh fly-throughs; free
   manual navigation still uses the provider's original model.

Reproduce the read-only real-provider check with a fresh output directory:

```sh
PANORAMA_BASE_URL=https://connectlabs.navme.space \
PANORAMA_OUTPUT_DIR=/tmp/connectlabs-quality-check \
EXPECTED_PUBLISHED_MODEL=msie3zFeryv \
PANORAMA_CHECK_TOUR=1 node scripts/verify-panorama-quality.mjs
```

Stop if the provider requests human verification. Production checks must match
the release commit and served files separately; a source hash alone does not
prove deployment.
