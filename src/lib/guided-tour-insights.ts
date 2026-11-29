import type { GuidedTourDraft } from "./guided-tour-draft";

export type DraftTourAnalyticsScope = {
  userId: string;
  scanId: string;
  modelId: string;
};
export type DraftStopInsights = {
  arrivals: number;
  completed: number;
  skipped: number;
  failures: number;
  enquiries: number;
  presentation?: string;
  sourceType?: string;
  sourceId?: string;
  category?: string;
};
export type DraftTourInsights = {
  version: 1;
  starts: number;
  completions: number;
  exits: number;
  stops: Record<string, DraftStopInsights>;
};
const empty = (): DraftTourInsights => ({
  version: 1,
  starts: 0,
  completions: 0,
  exits: 0,
  stops: {},
});
const key = (scope: DraftTourAnalyticsScope) =>
  `connectlabs:guided-tour-preview-insights:${scope.userId}:${scope.scanId}:${scope.modelId}`;
const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? Math.min(value, 1_000_000_000)
    : 0;

export function readDraftTourInsights(
  scope: DraftTourAnalyticsScope,
): DraftTourInsights {
  try {
    const value = JSON.parse(localStorage.getItem(key(scope)) || "null");
    if (
      !value ||
      value.version !== 1 ||
      !value.stops ||
      typeof value.stops !== "object"
    )
      return empty();
    const result = empty();
    result.starts = count(value.starts);
    result.completions = count(value.completions);
    result.exits = count(value.exits);
    for (const [id, raw] of Object.entries(value.stops).slice(0, 500)) {
      if (
        !raw ||
        typeof raw !== "object" ||
        ["__proto__", "constructor", "prototype"].includes(id)
      )
        continue;
      const stop = raw as Record<string, unknown>;
      result.stops[id] = {
        arrivals: count(stop.arrivals),
        completed: count(stop.completed),
        skipped: count(stop.skipped),
        failures: count(stop.failures),
        enquiries: count(stop.enquiries),
        ...Object.fromEntries(
          ["presentation", "sourceType", "sourceId", "category"]
            .filter(
              (field) =>
                typeof stop[field] === "string" &&
                String(stop[field]).length <= 200,
            )
            .map((field) => [field, stop[field]]),
        ),
      };
    }
    return result;
  } catch {
    return empty();
  }
}

/** Local aggregate preview evidence only. Never sends visitor or draft data to a backend. */
export function recordDraftTourEvent(
  scope: DraftTourAnalyticsScope | undefined,
  event: string,
  stopId?: string,
  draft?: GuidedTourDraft,
) {
  if (!scope) return;
  const fields: Record<string, keyof DraftStopInsights> = {
    guided_tour_stop_arrived: "arrivals",
    guided_tour_stop_completed: "completed",
    guided_tour_stop_skipped: "skipped",
    guided_tour_error: "failures",
    guided_tour_enquiry: "enquiries",
  };
  if (
    ![
      "guided_tour_started",
      "guided_tour_completed",
      "guided_tour_exited",
    ].includes(event) &&
    !fields[event]
  )
    return;
  try {
    const next = readDraftTourInsights(scope);
    if (event === "guided_tour_started") next.starts++;
    if (event === "guided_tour_completed") next.completions++;
    if (event === "guided_tour_exited") next.exits++;
    const id = stopId?.replace(/^draft:/, "");
    if (
      id &&
      fields[event] &&
      !["__proto__", "constructor", "prototype"].includes(id)
    ) {
      if (!next.stops[id] && Object.keys(next.stops).length >= 500) return;
      const stop = next.stops[id] || {
        arrivals: 0,
        completed: 0,
        skipped: 0,
        failures: 0,
        enquiries: 0,
      };
      const field = fields[event] as
        "arrivals" | "completed" | "skipped" | "failures" | "enquiries";
      stop[field] = Math.min(stop[field] + 1, 1_000_000_000);
      const edit = draft?.stops[id];
      if (edit?.presentationType) stop.presentation = edit.presentationType;
      if (edit?.locationSource) {
        stop.sourceType = edit.locationSource.type;
        stop.sourceId = edit.locationSource.id;
      }
      const poi =
        edit?.locationSource?.type === "custom_poi" &&
        draft?.pointsOfInterest?.[edit.locationSource.id];
      if (poi) stop.category = poi.category;
      next.stops[id] = stop;
    }
    localStorage.setItem(key(scope), JSON.stringify(next));
    window.dispatchEvent(
      new CustomEvent("connectlabs:guided-tour-preview-insights"),
    );
  } catch {
    // Analytics must never interrupt camera movement, narration, or storage recovery.
  }
}

export function clearDraftTourInsights(scope: DraftTourAnalyticsScope) {
  localStorage.removeItem(key(scope));
  window.dispatchEvent(
    new CustomEvent("connectlabs:guided-tour-preview-insights"),
  );
}
