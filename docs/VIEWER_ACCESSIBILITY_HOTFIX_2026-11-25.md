# Viewer and accessibility hotfix — 2026-11-25

- Admin model initialization continues underneath its opaque 2D plan instead of being paused by CSS visibility. A network/model connection timeout retries once with a fresh frame; authorization and unavailable-model errors remain actionable. Manual retry resets the bounded retry allowance.
- Accessibility opened from an inactive view activates its 3D navigation context. Admin destination lists include authorized unpublished rooms with saved viewpoints; the public publication filter is preserved.
- The admin header owns its logo; its duplicate viewer identity card is removed outside focused playback.
- Mobile navigation starts as a floating 44-pixel button. Expanding it reveals a smaller two-by-two direction pad and zoom, keeping 44-pixel touch targets.

Validation: 511 unit tests and production build passed; targeted browser checks cover admin/public accessibility at desktop/mobile sizes and lazy navigation, failure recovery and saved-room entry.

Released live at **17:26:14 IST**, within five minutes of starting the repair. All **9 targeted browser checks** passed. Real production 3D connectivity and Accessibility Center checks passed on desktop and phone, including landscape; all **108 served assets** match the tested build. See [release verification](production-verification/20261125-viewer-hotfix/release.json) and [live browser results](production-verification/20261125-viewer-hotfix/live/results.json).
