# Public viewer footer

The Public Experience uses compact, theme-aware floating control groups. There is no full-width white or opaque footer panel. A soft fade into the neutral scene backdrop keeps the embedded Matterport corner controls out of view. Ask Craig stays above the bottom-right NavMe / Metadigi Labs credit; ConnectLabs viewing and accessibility actions remain available.

The iframe retains its full viewport dimensions. A bottom paint clip and a feathered opacity mask conceal native controls without moving the canvas or changing SDK screen-coordinate calculations. Native controls still exist inside Matterport's cross-origin document; this is visual containment, not DOM removal. No cross-origin styles are injected. The transparent bottom hit guard is included in existing viewport and marker-popup occlusion measurements.

The public embed suppresses optional tour/reel, VR, search, help and measurement controls through URL options. `dh=0` was tested and rejected because it also prevented the live SDK Dollhouse action. `dh`, `fp`, `mt` and `f` are therefore left enabled. Admin embeds retain their prior URL behavior. No model, tag, viewpoint, database or publication edits are made.

References: [Matterport URL customization](https://matterport.com/de/matterport-academy/intro-to-editing-tools/use-url-parameters?autoplay=1), [native search configuration](https://support.matterport.com/s/article/Search-Models-with-Space-Search?language=en_US).

Verification: TypeScript/production build, 190 unit tests, and four browser checks passed. The footer browser check covers 3840 × 2160, 2560 × 1440, 1920 × 1080, 1024 × 768, 768 × 1024, 390 × 844 and 320 × 740; the remaining checks cover Ask Craig desktop/mobile and light/dark. Existing chunk-size build advisories remain; ESLint is not configured.

Run `node scripts/verify-viewer-footer.mjs` to test actual published data and the live SDK. Set `CHECK_ORIGIN=https://connectlabs.navme.space` for production. It blocks backend mutations, checks custom mode navigation, measures actual native corner button positions against the clip, verifies the same iframe survives resizing, and writes screenshots/results under `/private/tmp/connectlabs-footer`. It does not bypass provider challenges.

The active viewing button uses orange theme tokens and readable foreground text in both themes; it no longer inherits the old pale-purple background with light text in dark mode. Occupancy status colors are unchanged.
