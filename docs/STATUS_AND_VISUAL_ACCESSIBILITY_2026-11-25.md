# Reserved status synchronization and visual-only accessibility

The user confirmed R705 and O-12 as Reserved. Their saved inventory status is now `Reserved`, the status source is `inventory`, and occupancy publication is enabled. Existing assignment history and other publication flags were preserved. A fresh public experience query confirms both rooms as Reserved, zero unspecified statuses and 11 Reserved spaces.

Search omits repeated building/floor context when all published spaces and equipment share one location. Context remains available when a catalog spans multiple locations. The visitor occupancy dropdown no longer offers Not specified.

Accessibility contains only Visual Accessibility: Contrast, Highlight Links, Bigger Text, Pause Animations and Reset to Defaults. Audio, destination selectors, navigation and walkthrough configuration are removed from that panel. Opening it in 2D does not request a 3D model. The separate Guided tours feature is unchanged.

Validation: production build and 512 unit tests passed. Fourteen targeted browser cases passed, including visual controls in admin/public desktop/mobile layouts, global search, lazy model loading, saved-room entry and independent category/status filtering. Production data was verified directly after the two-room correction.
