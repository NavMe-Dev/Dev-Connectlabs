// Signals contain no records or credentials. Every refresh reads the approved API.
export const PUBLICATION_CHANGE_KEY = "connectlabs-publication-change";
export const PUBLICATION_CHANGE_EVENT = "connectlabs:publication-change";
export const EXPERIENCE_REFRESH_MS = 15_000;

export function notifyPublicationChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PUBLICATION_CHANGE_EVENT));
  try {
    localStorage.setItem(
      PUBLICATION_CHANGE_KEY,
      `${Date.now()}:${Math.random()}`,
    );
  } catch {
    // Polling and focus refresh still work if browser storage is unavailable.
  }
}

export const publicationFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url || String(input));
  const method = (init?.method || request?.method || "GET").toUpperCase();
  if (
    response.ok &&
    ["POST", "PATCH", "PUT", "DELETE"].includes(method) &&
    (/\/rest\/v1\/spatial_(buildings|floors|scans|scan_floors|spaces|desks|companies|occupancies|equipment|markers|room_viewpoints|blueprints|room_polygons|building_experiences|space_categories|space_types|amenities)$/.test(
      url.pathname,
    ) ||
      /\/rest\/v1\/rpc\/spatial_(save_scan|seed_master_data|manage_space|end_occupancy|end_assignment)$/.test(
        url.pathname,
      ))
  )
    notifyPublicationChange();
  return response;
};
