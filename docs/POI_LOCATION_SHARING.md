# Public POI location sharing

Published space cards, room popups and equipment cards offer **Share location**.
Desktop browsers copy the link; supported mobile browsers open their native
share menu. If copying is unavailable, the card exposes a selectable URL and
Copy link action without reporting a false success.

Space sharing uses the published space number when it is unambiguous, for
example `/experience?category=L-3`. Cards and room popups use the complete
public list to avoid confusing duplicate numbers across floors or buildings.
Ambiguous or missing numbers fall back to a stable record ID. Equipment links
also use stable public record IDs:

- `/experience?category=space:<id>`
- `/experience?category=equipment:<id>`

Readable links such as `/experience?category=L-3` resolve an unambiguous space
number. The `category` URL parameter identifies the shared location; it does
not change the Category filter or stored space category. Existing links using
`room` or `poi` remain supported and normalize to `category` in the address bar.
Duplicate/mixed selectors and unpublished records show an unavailable notice.
Owner preview does not resolve public share links or offer sharing actions.

The destination is resolved only from the current anonymous publication. Its
building, floor, scan, model and room associations must agree. The existing
globe presentation remains limited to the configured Pearl building; other
published buildings open their destination directly.

Spaces with saved viewpoints and equipment with published native navigation
reuse the existing viewer and arrival sequence. The floor plan highlights the
published room outline; a full room pan uses the same pause-aware clock.
Equipment camera motion starts only from an observed, confirmed Inside pose.
The animation holds on the floor plan while navigation finishes, then plays the
full panorama. A failed camera confirmation falls back to the published card.
Reduced motion skips automatic arrival. Explicit Replay Intro plays one introduction
and panorama without changing the reduced-motion preference. All accessibility
and language choices last only for the current tab session. Missing 3D navigation uses a published
floor plan or details card and never invents an equipment position. Replay
preserves that fallback. Refresh removes revoked targets and stops their tour.

Ask Craig temporarily hides the underlying POI cards, connectors and redundant
launcher, while retaining selection and the existing viewer. Closing the modal
restores the card and keyboard focus. No enquiry is submitted by opening it.

Anonymous coverage verified on 13 November 2026: all 74 published spaces and
22 published equipment records resolved. This frontend change makes no schema,
publication, room, equipment or viewpoint writes.
