import { DRAFT_TOUR_STOPS, orderedDraftTourStops } from "./draft-tour-content";
import type {
  DraftStopEdit,
  FrozenDraftStop,
  GuidedTourDraft,
} from "./guided-tour-draft";
import type { GuidedTourServerDocument } from "./guided-tour-readiness";
import { TOUR_LANGUAGES, type TourLanguage } from "./narrated-tour";

/** Build an editable projection from immutable server content. Never mutate the
 * stored/imported source, infer extra packaged stops, or invent camera poses.
 */
export function hydrateGuidedTourDocument(
  document: GuidedTourServerDocument,
): GuidedTourDraft {
  const raw = structuredClone(document.draft);
  if (raw.tourState === "removed")
    return {
      ...raw,
      frozenStopIds: [],
      serverStopDefaults: {},
      locationStopIds: [],
    };
  const resolved = document.resolved_stops;
  const frozenStopIds =
    raw.tourState === "deleted"
      ? raw.frozenStopIds ||
        orderedDraftTourStops({ ...raw, tourState: undefined }).map(
          (stop) => stop.id,
        )
      : resolved.map((stop) => stop.id);
  const allowed = new Set(frozenStopIds);
  const defaults: Record<string, FrozenDraftStop> = {
    ...raw.serverStopDefaults,
  };
  for (const [id, entry] of Object.entries(raw.deletedStops || {}))
    defaults[id] ||= structuredClone(entry.stop);
  const stops = { ...raw.stops };
  for (const stop of resolved) {
    const id = stop.id;
    const edit: DraftStopEdit = { ...stops[id] };
    const fields = {
      scripts: "narration",
      titles: "title",
      descriptions: "description",
      audioDescriptions: "audioDescription",
    } as const;
    for (const [field, trackField] of Object.entries(fields) as Array<
      [keyof typeof fields, (typeof fields)[keyof typeof fields]]
    >) {
      const value = { ...edit[field] };
      for (const language of TOUR_LANGUAGES) {
        const frozen = stop.tracks[language]?.[trackField];
        if (value[language] === undefined && typeof frozen === "string")
          value[language] = frozen;
      }
      if (Object.keys(value).length) edit[field] = value;
    }
    if (!edit.roomId && stop.roomId) edit.roomId = stop.roomId;
    // Viewpoints/sequences remain exactly as captured. Their compiled server
    // projection must not replace the editor's richer point/action metadata.
    stops[id] = edit;
    const prior = raw.customStops?.[id] || defaults[id];
    defaults[id] = {
      ...prior,
      id,
      title: stop.tracks["en-US"]?.title ?? prior?.title ?? id,
      scripts: Object.fromEntries(
        TOUR_LANGUAGES.map((language) => [
          language,
          stop.tracks[language]?.narration ??
            edit.scripts?.[language] ??
            prior?.scripts[language] ??
            "",
        ]),
      ) as Record<TourLanguage, string>,
    };
  }
  if (raw.tourState === "deleted") {
    for (const stop of orderedDraftTourStops({ ...raw, tourState: undefined }))
      defaults[stop.id] ||= stop;
  }
  const deletedIds = new Set(Object.keys(raw.deletedStops || {}));
  const priorOrder = [...new Set(raw.order)].filter(
    (id) => allowed.has(id) || deletedIds.has(id),
  );
  const priorActive = priorOrder.filter((id) => allowed.has(id));
  let order =
    priorActive.length === frozenStopIds.length &&
    priorActive.every((id, index) => id === frozenStopIds[index])
      ? priorOrder
      : [...frozenStopIds];
  if (raw.itinerary !== "custom" && !priorOrder.length && deletedIds.size) {
    // Old reference bin entries can share a deletion index. Retain their known
    // reference anchors once; only saved active/bin IDs participate.
    const reference = DRAFT_TOUR_STOPS.map((stop) => stop.id).filter(
      (id) => allowed.has(id) || deletedIds.has(id),
    );
    const activeReference = reference.filter((id) => allowed.has(id));
    if (
      activeReference.length === frozenStopIds.length &&
      activeReference.every((id, index) => id === frozenStopIds[index])
    )
      order = reference;
  }
  for (const [id, entry] of Object.entries(raw.deletedStops || {}).sort(
    (left, right) => left[1].index - right[1].index,
  ))
    if (!order.includes(id))
      order.splice(Math.min(entry.index, order.length), 0, id);
  return {
    ...raw,
    order,
    stops,
    frozenStopIds: [...frozenStopIds],
    serverStopDefaults: defaults,
    locationStopIds: (raw.locationStopIds || []).filter((id) =>
      allowed.has(id),
    ),
  };
}
