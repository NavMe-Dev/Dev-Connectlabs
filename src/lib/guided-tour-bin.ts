import { DRAFT_TOUR_STOPS, orderedDraftTourStops } from "./draft-tour-content";
import type { GuidedTourDraft } from "./guided-tour-draft";

export function trashDraftStop(
  draft: GuidedTourDraft,
  stopId: string,
): GuidedTourDraft {
  const ordered = orderedDraftTourStops(draft);
  const index = ordered.findIndex((stop) => stop.id === stopId);
  if (index < 0) return draft;
  const stop = ordered[index];
  const stops = { ...draft.stops };
  const customStops = { ...draft.customStops };
  delete stops[stopId];
  delete customStops[stopId];
  // Retain the full custom order, including removed IDs, so deleting several
  // adjacent stops and restoring in either order keeps their original positions.
  const order =
    draft.itinerary === "custom" || draft.locationStopIds !== undefined
      ? [...new Set([...draft.order, ...ordered.map((item) => item.id)])]
      : draft.order;
  return {
    ...draft,
    order,
    stops,
    customStops,
    removedStopIds: [...new Set([...(draft.removedStopIds ?? []), stopId])],
    deletedStops: {
      ...draft.deletedStops,
      [stopId]: {
        stop,
        edit: draft.stops[stopId],
        index: order.includes(stopId) ? order.indexOf(stopId) : index,
        deletedAt: new Date().toISOString(),
      },
    },
  };
}

export function restoreDraftStop(
  draft: GuidedTourDraft,
  stopId: string,
): GuidedTourDraft {
  const entry = draft.deletedStops?.[stopId];
  if (!entry || draft.tourState) return draft;
  const deletedStops = { ...draft.deletedStops };
  delete deletedStops[stopId];
  const order = [...draft.order];
  if (!order.includes(stopId))
    order.splice(Math.min(entry.index, order.length), 0, stopId);
  return {
    ...draft,
    order,
    ...(draft.frozenStopIds !== undefined
      ? {
          frozenStopIds: [...new Set([...draft.frozenStopIds, stopId])],
          serverStopDefaults: {
            ...draft.serverStopDefaults,
            [stopId]: entry.stop,
          },
        }
      : {}),
    stops: entry.edit ? { ...draft.stops, [stopId]: entry.edit } : draft.stops,
    customStops: stopId.startsWith("custom:")
      ? { ...draft.customStops, [stopId]: entry.stop }
      : draft.customStops,
    removedStopIds: draft.removedStopIds?.filter((id) => id !== stopId),
    deletedStopIds: draft.deletedStopIds?.filter((id) => id !== stopId),
    deletedStops,
  };
}

export function permanentlyDeleteDraftStop(
  draft: GuidedTourDraft,
  stopId: string,
): GuidedTourDraft {
  if (!draft.deletedStops?.[stopId]) return draft;
  const deletedStops = { ...draft.deletedStops };
  const stops = { ...draft.stops };
  const customStops = { ...draft.customStops };
  delete deletedStops[stopId];
  delete stops[stopId];
  delete customStops[stopId];
  const serverStopDefaults = { ...draft.serverStopDefaults };
  delete serverStopDefaults[stopId];
  return {
    ...draft,
    order: draft.order.filter((id) => id !== stopId),
    locationStopIds: draft.locationStopIds?.filter((id) => id !== stopId),
    ...(draft.frozenStopIds !== undefined
      ? {
          frozenStopIds: draft.frozenStopIds.filter((id) => id !== stopId),
          serverStopDefaults,
        }
      : {}),
    stops,
    customStops,
    deletedStops,
    removedStopIds: [...new Set([...(draft.removedStopIds ?? []), stopId])],
  };
}

export function trashDraftTour(draft: GuidedTourDraft): GuidedTourDraft {
  if (draft.tourState) return draft;
  return {
    ...draft,
    tourState: "deleted",
    tourDeletedAt: new Date().toISOString(),
  };
}

export function restoreDraftTour(draft: GuidedTourDraft): GuidedTourDraft {
  if (draft.tourState !== "deleted") return draft;
  const { tourState: _state, tourDeletedAt: _date, ...restored } = draft;
  return restored;
}

export function permanentlyDeleteDraftTour(
  draft: GuidedTourDraft,
): GuidedTourDraft {
  if (draft.tourState !== "deleted") return draft;
  return {
    order: [],
    stops: {},
    tourState: "removed",
    updatedAt: draft.updatedAt,
  };
}

export function createDraftTour(draft: GuidedTourDraft): GuidedTourDraft {
  if (draft.tourState !== "removed") return draft;
  return {
    itinerary: "custom",
    frozenStopIds: [],
    serverStopDefaults: {},
    order: [],
    stops: {},
    removedStopIds: DRAFT_TOUR_STOPS.map((stop) => stop.id),
    updatedAt: draft.updatedAt,
  };
}
