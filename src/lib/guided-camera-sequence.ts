import type {
  CapturedTourViewpoint,
  GuidedTourDraft,
} from "./guided-tour-draft";
import { TOUR_LANGUAGES, type TourLanguage } from "./narrated-tour";
import type { TourVoiceProfile } from "./tour-voice-catalog";

export type CameraNarrationTimeline = {
  source?: "browser-speech" | "recorded";
  language: TourLanguage;
  profile: TourVoiceProfile;
};
export type CameraCueTimings = Partial<
  Record<
    TourLanguage,
    Partial<
      Record<
        TourVoiceProfile,
        {
          atMs: number;
          reviewed: boolean;
          assetId?: string;
          assetChecksum?: string;
          scriptHash?: string;
        }
      >
    >
  >
>;

/** Location readiness must retain advanced viewpoints in every editor surface. */
export function quickSetupDraft(draft: GuidedTourDraft): GuidedTourDraft {
  return draft;
}

/** Single-view capture must not replace authored multi-point or custom work. */
export function hasAdvancedCameraSequence(sequence: unknown): boolean {
  if (sequence === undefined) return false;
  if (!isDraftCameraSequence(sequence)) return true;
  if (!sequence.points.length && !sequence.actions.length) return false;
  return (
    sequence.points.length > 1 ||
    !["static", "panorama"].includes(sequence.movementType) ||
    sequence.actions.length > 0 ||
    sequence.points.some((point) =>
      Boolean(
        point.startOrientation ||
        point.endOrientation ||
        point.framing ||
        point.cueTimings ||
        point.cueMs !== undefined,
      ),
    )
  );
}

export const CAMERA_MOVEMENT_TYPES = [
  "static",
  "panorama",
  "walkthrough",
  "showcase",
  "cinematic",
  "custom",
] as const;
export type CameraMovementType = (typeof CAMERA_MOVEMENT_TYPES)[number];
export type CameraTransition = "smooth" | "direct" | "fade";
export const MAX_CAMERA_SEQUENCE_POINTS = 32;
export const MAX_CAMERA_SEQUENCE_ACTIONS = 192;

export type CameraSequencePoint = {
  id: string;
  name: string;
  viewpoint: CapturedTourViewpoint;
  reviewed: boolean;
  holdMs: number;
  transition: CameraTransition;
  rotation?: {
    enabled: boolean;
    angle: number;
    direction: 1 | -1;
    durationMs: number;
    speed: number;
  };
  startOrientation?: { x: number; y: number };
  endOrientation?: { x: number; y: number };
  framing?: { zoom: number };
  cueMs?: number;
  /** When present, generic timestamps are never substituted for a missing variant. */
  cueTimings?: CameraCueTimings;
  waitForNarration?: boolean;
};

export type CameraSequenceAction = {
  id: string;
  type:
    | "navigate"
    | "rotate"
    | "hold"
    | "orient"
    | "framing"
    | "wait-cue"
    | "wait-narration";
  pointId?: string;
  angle?: number;
  direction?: 1 | -1;
  durationMs?: number;
  speed?: number;
  rotationX?: number;
  rotationY?: number;
  zoom?: number;
  atMs?: number;
  cueTimings?: CameraCueTimings;
  transition?: CameraTransition;
  sync?: "after-previous" | "immediate" | "timestamp" | "narration-complete";
};

export type DraftCameraSequence = {
  version: 1;
  movementType: CameraMovementType;
  maxPoints: number;
  points: CameraSequencePoint[];
  actions: CameraSequenceAction[];
  reviewed: boolean;
  /** New subject showcases need explicit timing for every later subject. */
  subjectCueTimingsRequired?: boolean;
};

export type CameraSequencePlan = {
  movementType: CameraMovementType;
  points: CameraSequencePoint[];
  actions: CameraSequenceAction[];
};

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;
const string = (value: unknown, max = 500) =>
  typeof value === "string" && value.length > 0 && value.length <= max;
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value);
const transition = (value: unknown) =>
  ["smooth", "direct", "fade"].includes(String(value));
const orientation = (value: unknown) =>
  record(value) && finite(value.x, -90, 90) && finite(value.y, -360, 360);
const cueTimings = (value: unknown) =>
  record(value) &&
  Object.entries(value).every(
    ([language, profiles]) =>
      TOUR_LANGUAGES.includes(language as TourLanguage) &&
      record(profiles) &&
      Object.entries(profiles).every(
        ([profile, timing]) =>
          (profile === "female" || profile === "male") &&
          record(timing) &&
          finite(timing.atMs, 0, 3_600_000) &&
          typeof timing.reviewed === "boolean" &&
          optional(timing.assetId, (value) => string(value, 100)) &&
          optional(
            timing.assetChecksum,
            (value) =>
              typeof value === "string" && /^[a-f0-9]{64}$/.test(value),
          ) &&
          optional(
            timing.scriptHash,
            (value) =>
              typeof value === "string" && /^[a-f0-9]{64}$/.test(value),
          ),
      ),
  );

export function isCapturedSequenceViewpoint(
  value: unknown,
): value is CapturedTourViewpoint {
  return (
    record(value) &&
    ["buildingId", "scanId", "modelId", "floorId", "sweepId"].every((key) =>
      string(value[key]),
    ) &&
    finite(value.rotationX, -90, 90) &&
    finite(value.rotationY, -360, 360) &&
    (["positionX", "positionY", "positionZ"].every((key) =>
      finite(value[key], -1e7, 1e7),
    ) ||
      (["positionX", "positionY", "positionZ"].every(
        (key) => value[key] === undefined,
      ) &&
        value.positionSource === "approved-equipment" &&
        string(value.sourceEquipmentId))) &&
    optional(
      value.thumbnailDataUrl,
      (item) =>
        typeof item === "string" &&
        item.length <= 70_000 &&
        /^data:image\/(jpe?g|png|webp);base64,/i.test(item),
    ) &&
    optional(
      value.capturedAt,
      (item) => typeof item === "string" && item.length <= 100,
    )
  );
}

function isPoint(value: unknown): value is CameraSequencePoint {
  return (
    record(value) &&
    string(value.id, 160) &&
    typeof value.name === "string" &&
    value.name.length <= 200 &&
    isCapturedSequenceViewpoint(value.viewpoint) &&
    typeof value.reviewed === "boolean" &&
    finite(value.holdMs, 0, 300_000) &&
    transition(value.transition) &&
    optional(value.startOrientation, orientation) &&
    optional(value.endOrientation, orientation) &&
    optional(
      value.framing,
      (item) => record(item) && finite(item.zoom, 1, 2),
    ) &&
    optional(value.cueMs, (item) => finite(item, 0, 3_600_000)) &&
    optional(value.cueTimings, cueTimings) &&
    optional(value.waitForNarration, (item) => typeof item === "boolean") &&
    optional(
      value.rotation,
      (item) =>
        record(item) &&
        typeof item.enabled === "boolean" &&
        finite(item.angle, 0, 360) &&
        (item.direction === 1 || item.direction === -1) &&
        finite(item.durationMs, 0, 240_000) &&
        finite(item.speed, 0.1, 45),
    )
  );
}

function isAction(value: unknown): value is CameraSequenceAction {
  return (
    record(value) &&
    string(value.id, 160) &&
    [
      "navigate",
      "rotate",
      "hold",
      "orient",
      "framing",
      "wait-cue",
      "wait-narration",
    ].includes(String(value.type)) &&
    optional(value.pointId, (item) => string(item, 160)) &&
    optional(value.angle, (item) => finite(item, 0, 360)) &&
    optional(value.direction, (item) => item === 1 || item === -1) &&
    optional(value.durationMs, (item) => finite(item, 0, 300_000)) &&
    optional(value.speed, (item) => finite(item, 0.1, 45)) &&
    optional(value.rotationX, (item) => finite(item, -90, 90)) &&
    optional(value.rotationY, (item) => finite(item, -360, 360)) &&
    optional(value.zoom, (item) => finite(item, 1, 2)) &&
    optional(value.atMs, (item) => finite(item, 0, 3_600_000)) &&
    optional(value.cueTimings, cueTimings) &&
    optional(value.transition, transition) &&
    optional(value.sync, (item) =>
      [
        "after-previous",
        "immediate",
        "timestamp",
        "narration-complete",
      ].includes(String(item)),
    )
  );
}

/** Structural validation accepts unfinished drafts; the compiler checks review and references. */
export function isDraftCameraSequence(
  value: unknown,
): value is DraftCameraSequence {
  return (
    record(value) &&
    value.version === 1 &&
    CAMERA_MOVEMENT_TYPES.includes(value.movementType as CameraMovementType) &&
    finite(value.maxPoints, 1, MAX_CAMERA_SEQUENCE_POINTS) &&
    Number.isInteger(value.maxPoints) &&
    Array.isArray(value.points) &&
    value.points.length <= Number(value.maxPoints) &&
    value.points.every(isPoint) &&
    Array.isArray(value.actions) &&
    value.actions.length <= MAX_CAMERA_SEQUENCE_ACTIONS &&
    value.actions.every(isAction) &&
    optional(
      value.subjectCueTimingsRequired,
      (item) => typeof item === "boolean",
    ) &&
    typeof value.reviewed === "boolean"
  );
}

export function createCameraSequence(
  viewpoint?: CapturedTourViewpoint,
  reviewed = false,
): DraftCameraSequence {
  return {
    version: 1,
    movementType: "panorama",
    maxPoints: 8,
    points: viewpoint
      ? [
          {
            id: "primary",
            name: "Saved view",
            viewpoint,
            reviewed,
            holdMs: 0,
            transition: "smooth",
            rotation: {
              enabled: true,
              angle: 300,
              direction: 1,
              durationMs: 0,
              speed: 10,
            },
          },
        ]
      : [],
    actions: [],
    reviewed: false,
  };
}

/** This is the actual derived action list used by both the storyboard and playback. */
export function cameraSequenceActions(
  sequence: DraftCameraSequence,
): CameraSequenceAction[] {
  if (!isDraftCameraSequence(sequence)) return [];
  if (sequence.movementType === "custom")
    return sequence.actions.map((action) => ({ ...action }));
  const single =
    sequence.movementType === "static" || sequence.movementType === "panorama";
  const points = single ? sequence.points.slice(0, 1) : sequence.points;
  return points.flatMap((point, index) => {
    const actions: CameraSequenceAction[] = [];
    const add = (
      type: CameraSequenceAction["type"],
      extra: Partial<CameraSequenceAction> = {},
    ) => {
      actions.push({
        id: `${point.id}:${type}`,
        type,
        pointId: point.id,
        ...extra,
      });
    };
    const requiredSubjectCue = sequence.subjectCueTimingsRequired && index > 0;
    if (
      point.cueMs !== undefined ||
      point.cueTimings !== undefined ||
      requiredSubjectCue
    )
      add("wait-cue", {
        atMs: point.cueMs,
        cueTimings: point.cueTimings ?? (requiredSubjectCue ? {} : undefined),
      });
    add("navigate", { transition: point.transition });
    if (point.startOrientation)
      add("orient", {
        rotationX: point.startOrientation.x,
        rotationY: point.startOrientation.y,
      });
    if (point.framing) add("framing", { zoom: point.framing.zoom });
    const rotate =
      sequence.movementType !== "static" && point.rotation?.enabled;
    if (rotate && point.rotation)
      add("rotate", {
        angle: point.rotation.angle,
        direction: point.rotation.direction,
        durationMs: point.rotation.durationMs,
        speed: point.rotation.speed,
      });
    if (point.holdMs) add("hold", { durationMs: point.holdMs });
    if (point.endOrientation && sequence.movementType !== "static")
      actions.push({
        id: `${point.id}:end-orient`,
        type: "orient",
        pointId: point.id,
        rotationX: point.endOrientation.x,
        rotationY: point.endOrientation.y,
      });
    if (point.waitForNarration) add("wait-narration");
    return actions;
  });
}

/** Resolve against the prepared voice, never a different recording's timing. */
export function resolveCameraSequenceTimeline(
  plan: CameraSequencePlan,
  timeline?: CameraNarrationTimeline,
  fromAction = 0,
): { plan?: CameraSequencePlan; error?: string } {
  const actions: CameraSequenceAction[] = [];
  for (const [index, action] of plan.actions.entries()) {
    if (
      index < fromAction ||
      action.cueTimings === undefined ||
      (action.type !== "wait-cue" && action.sync !== "timestamp")
    ) {
      actions.push(action);
      continue;
    }
    if (timeline?.source === "browser-speech") {
      // Device speech has no reviewed recording timeline. Keep an explicitly
      // authored timestamp; otherwise let the existing story pacing place the
      // subject. Retain action indices so pause/resume never skips an action.
      const { cueTimings: _recordingTimings, ...deviceAction } = action;
      if (Number.isFinite(action.atMs) && action.atMs! >= 0) {
        actions.push(deviceAction);
      } else {
        actions.push({
          ...deviceAction,
          ...(action.type === "wait-cue"
            ? { type: "hold" as const, durationMs: 0 }
            : {}),
          ...(action.sync === "timestamp"
            ? { sync: "after-previous" as const }
            : {}),
        });
      }
      continue;
    }
    if (!timeline)
      return {
        error:
          "Select a narration language and voice before previewing timed subjects.",
      };
    const timing = action.cueTimings[timeline.language]?.[timeline.profile];
    if (!timing?.reviewed)
      return {
        error: `Review the ${timeline.language} ${timeline.profile} narration cue for this subject before playback. Other voices' timestamps are not reused.`,
      };
    actions.push({ ...action, atMs: timing.atMs });
  }
  return { plan: { ...plan, actions } };
}

/** Replacing a subject invalidates every cue reviewed against its old view. */
export function invalidateCameraPointCueTimings(
  point: CameraSequencePoint,
): CameraSequencePoint {
  return {
    ...point,
    reviewed: false,
    ...(point.cueTimings === undefined
      ? {}
      : {
          cueTimings: Object.fromEntries(
            Object.entries(point.cueTimings).map(([language, profiles]) => [
              language,
              Object.fromEntries(
                Object.entries(profiles).map(([profile, timing]) => [
                  profile,
                  { ...timing, reviewed: false },
                ]),
              ),
            ]),
          ),
        }),
  };
}

/** Narration edits require a fresh review of that language's subject timing. */
export function invalidateCameraCueTimings(
  sequence: DraftCameraSequence,
  language: TourLanguage,
): DraftCameraSequence {
  const timingNeedsReview =
    sequence.points.some(
      (point) => point.cueTimings?.[language] || point.cueMs !== undefined,
    ) ||
    sequence.actions.some(
      (action) =>
        action.cueTimings?.[language] ||
        action.type === "wait-cue" ||
        action.sync === "timestamp",
    );
  const invalidate = (timings?: CameraCueTimings) => {
    if (!timings?.[language]) return timings;
    return {
      ...timings,
      [language]: Object.fromEntries(
        Object.entries(timings[language]!).map(([profile, timing]) => [
          profile,
          { ...timing, reviewed: false },
        ]),
      ),
    };
  };
  return {
    ...sequence,
    reviewed: timingNeedsReview ? false : sequence.reviewed,
    points: sequence.points.map((point) => ({
      ...point,
      ...(point.cueTimings === undefined
        ? {}
        : { cueTimings: invalidate(point.cueTimings) }),
    })),
    actions: sequence.actions.map((action) => ({
      ...action,
      ...(action.cueTimings === undefined
        ? {}
        : { cueTimings: invalidate(action.cueTimings) }),
    })),
  };
}

export function compileCameraSequence(
  sequence: unknown,
  context: {
    buildingId: string;
    scanId: string;
    modelId: string;
    publishedFloorIds: readonly string[];
  },
): { plan?: CameraSequencePlan; error?: string } {
  const error = (message: string) => ({ error: message });
  if (!isDraftCameraSequence(sequence))
    return error(
      "The camera sequence is incomplete or damaged. Review its points and settings.",
    );
  if (!sequence.points.length)
    return error("Capture a scan point for this camera sequence.");
  if (
    new Set(sequence.points.map((point) => point.id)).size !==
    sequence.points.length
  )
    return error("Camera scan point IDs must be unique.");
  if (
    (sequence.movementType === "walkthrough" ||
      sequence.movementType === "showcase") &&
    sequence.points.length < 2
  )
    return error("Capture at least two scan points for this movement type.");
  if (
    ["walkthrough", "showcase"].includes(sequence.movementType) &&
    new Set(
      sequence.points.map((point) =>
        sequence.movementType === "walkthrough"
          ? point.viewpoint.sweepId
          : JSON.stringify([
              point.viewpoint.sweepId,
              point.viewpoint.rotationX,
              point.viewpoint.rotationY,
            ]),
      ),
    ).size < 2
  )
    return error(
      sequence.movementType === "walkthrough"
        ? "Capture at least two distinct scan points for Sequential Walkthrough."
        : "Capture at least two distinct viewpoints for this movement type.",
    );
  const actions = cameraSequenceActions(sequence);
  if (!actions.length) return error("Add camera actions to this sequence.");
  if (actions.length > MAX_CAMERA_SEQUENCE_ACTIONS)
    return error("This camera sequence has too many actions.");
  if (new Set(actions.map((action) => action.id)).size !== actions.length)
    return error("Camera action IDs must be unique.");
  if (sequence.movementType === "custom" && actions[0].type !== "navigate")
    return error(
      "Start a custom camera sequence by navigating to a captured viewpoint.",
    );
  const used = new Set<string>();
  let currentPoint: string | undefined;
  for (const action of actions) {
    if (action.pointId) {
      if (!sequence.points.some((point) => point.id === action.pointId))
        return error("A camera action refers to a missing scan point.");
      used.add(action.pointId);
    }
    if (action.type === "navigate") {
      if (!action.pointId)
        return error(
          "Choose a captured scan point for every navigation action.",
        );
      currentPoint = action.pointId;
    } else if (
      ["rotate", "orient", "framing", "hold"].includes(action.type) &&
      !currentPoint
    )
      return error(
        "Navigate to a captured scan point before adjusting the camera.",
      );
    if (
      ["rotate", "orient", "framing", "hold"].includes(action.type) &&
      action.pointId &&
      action.pointId !== currentPoint
    )
      return error(
        "Navigate to the associated scan point before applying its camera action.",
      );
    if (
      action.type === "rotate" &&
      (!finite(action.angle, 0, 360) ||
        (action.direction !== 1 && action.direction !== -1))
    )
      return error("Set a valid rotation angle and direction.");
    if (
      action.type === "orient" &&
      (!finite(action.rotationX, -70, 70) ||
        !finite(action.rotationY, -360, 360))
    )
      return error(
        "Set a supported Inside-view orientation: tilt between -70 and 70 degrees and heading between -360 and 360 degrees.",
      );
    if (action.type === "framing" && !finite(action.zoom, 1, 2))
      return error("Set a supported framing zoom between 1 and 2.");
    if (action.type === "hold" && !finite(action.durationMs, 0, 300_000))
      return error("Set a valid camera hold duration.");
    if (
      (action.type === "wait-cue" || action.sync === "timestamp") &&
      action.cueTimings === undefined &&
      !finite(action.atMs, 0, 3_600_000)
    )
      return error("Set a valid narration timestamp for this action.");
  }
  const points = sequence.points.filter((point) => used.has(point.id));
  for (const point of points) {
    if (!point.name.trim())
      return error("Name every active camera scan point before previewing.");
    const view = point.viewpoint;
    if (
      view.buildingId !== context.buildingId ||
      view.scanId !== context.scanId ||
      view.modelId !== context.modelId
    )
      return error(
        `${point.name}: this viewpoint belongs to a different model or scan.`,
      );
    if (!context.publishedFloorIds.includes(view.floorId))
      return error(
        `${point.name}: choose a published floor linked to this scan.`,
      );
    if (!point.reviewed)
      return error(
        `${point.name}: confirm this captured viewpoint before previewing.`,
      );
  }
  if (!sequence.reviewed)
    return error("Review this camera sequence after its latest changes.");
  return { plan: { movementType: sequence.movementType, points, actions } };
}

export type CameraSequenceProgress = {
  actionIndex: number;
  rotationDegrees: number;
  holdElapsedMs: number;
  pointId?: string;
  settledActionId?: string;
  error?: string;
  complete: boolean;
  revision: number;
};
export const createCameraSequenceProgress = (): CameraSequenceProgress => ({
  actionIndex: 0,
  rotationDegrees: 0,
  holdElapsedMs: 0,
  complete: false,
  revision: 0,
});
export function skipCameraSequenceAction(progress: CameraSequenceProgress) {
  progress.revision++;
  progress.actionIndex++;
  progress.rotationDegrees = 0;
  progress.holdElapsedMs = 0;
  progress.error = undefined;
  progress.settledActionId = undefined;
  progress.complete = false;
}

export type CameraSequenceRuntime = {
  isCurrent: () => boolean;
  navigate: (
    point: CameraSequencePoint,
    transition: CameraTransition,
    isCurrent: () => boolean,
  ) => Promise<boolean>;
  rotate: (horizontalDegrees: number, speed: number) => Promise<boolean>;
  orient: (x: number, y: number, isCurrent: () => boolean) => Promise<boolean>;
  frame: (zoom: number, isCurrent: () => boolean) => Promise<boolean>;
  getNarrationMs: () => number;
  isNarrationComplete: () => boolean;
  getNarrationDurationMs?: () => number;
  withoutVoice?: () => boolean;
  narrationTimeline?: CameraNarrationTimeline;
  reducedMotion?: boolean;
  onAction?: (progress: CameraSequenceProgress) => void;
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms));

/** Execute only captured points and configured actions; progress survives safe interruptions. */
export async function runCameraSequence(
  plan: CameraSequencePlan,
  progress: CameraSequenceProgress,
  runtime: CameraSequenceRuntime,
): Promise<"complete" | "interrupted" | "error"> {
  const fail = (message: string) => {
    progress.error = message;
    runtime.onAction?.(progress);
    return "error" as const;
  };
  if (!runtime.withoutVoice?.()) {
    const resolved = resolveCameraSequenceTimeline(
      plan,
      runtime.narrationTimeline,
      progress.actionIndex,
    );
    if (!resolved.plan) return fail(resolved.error!);
    plan = resolved.plan;
  }
  while (progress.actionIndex < plan.actions.length) {
    if (!runtime.isCurrent()) return "interrupted";
    const index = progress.actionIndex;
    const revision = progress.revision;
    const current = () =>
      runtime.isCurrent() &&
      progress.actionIndex === index &&
      progress.revision === revision;
    const ownsProgress = () =>
      progress.actionIndex === index && progress.revision === revision;
    const action = plan.actions[index];
    progress.error = undefined;
    runtime.onAction?.(progress);
    const point = plan.points.find((item) => item.id === action.pointId);
    if (
      ["rotate", "orient", "framing"].includes(action.type) &&
      (!progress.pointId ||
        (action.pointId && action.pointId !== progress.pointId))
    )
      return fail(
        "This action's scan point has not been reached. Retry navigation or skip this action.",
      );
    const waitNarration = async (atMs?: number) => {
      while (current()) {
        if (runtime.withoutVoice?.()) return true;
        if (atMs !== undefined && runtime.getNarrationMs() >= atMs) return true;
        if (runtime.isNarrationComplete())
          return (
            runtime.narrationTimeline?.source === "browser-speech" ||
            atMs === undefined ||
            runtime.getNarrationMs() >= atMs
          );
        await sleep(32);
      }
      return false;
    };
    // A reviewed subject cue takes precedence. For older showcases without
    // cues, spread the captured subjects over the narration instead of racing
    // through every viewpoint before the voice finishes. If device speech
    // finishes earlier than its estimated duration, still visit every point.
    const storytellingPointIndex =
      action.type === "navigate" &&
      (plan.movementType === "showcase" ||
        runtime.narrationTimeline?.source === "browser-speech")
        ? plan.points.findIndex((item) => item.id === action.pointId)
        : -1;
    const hasSubjectCue =
      storytellingPointIndex > 0 &&
      plan.actions.some(
        (item) =>
          item.pointId === action.pointId &&
          (item.type === "wait-cue" ||
            item.sync === "timestamp" ||
            item.sync === "narration-complete"),
      );
    const waitForStoryBeat = async () => {
      if (
        storytellingPointIndex <= 0 ||
        hasSubjectCue ||
        runtime.withoutVoice?.()
      )
        return true;
      const durationMs = runtime.getNarrationDurationMs?.() ?? 30_000;
      const targetMs =
        Number.isFinite(durationMs) && durationMs > 0
          ? (durationMs * 0.85 * storytellingPointIndex) /
            (plan.points.length - 1)
          : 0;
      while (current()) {
        if (
          runtime.getNarrationMs() >= targetMs ||
          runtime.isNarrationComplete()
        )
          return true;
        await sleep(32);
      }
      return false;
    };
    try {
      if (action.sync === "timestamp" && !(await waitNarration(action.atMs))) {
        if (!current()) return "interrupted";
        return fail(
          "Narration ended before this camera action's timestamp. Edit the cue or skip the action.",
        );
      }
      if (action.sync === "narration-complete" && !(await waitNarration()))
        return "interrupted";
      if (action.type === "navigate") {
        if (!point)
          return fail("This camera action has no captured scan point.");
        if (
          storytellingPointIndex > 0 &&
          !hasSubjectCue &&
          !(await waitForStoryBeat())
        )
          return "interrupted";
        const reached =
          progress.settledActionId === action.id ||
          (await runtime.navigate(
            point,
            action.transition ?? point.transition,
            current,
          ));
        if (!ownsProgress()) return "interrupted";
        if (reached) {
          progress.pointId = point.id;
          progress.settledActionId = action.id;
        }
        if (!current()) return "interrupted";
        if (!reached)
          return fail(
            `Could not reach ${point.name}. Retry or skip this action.`,
          );
      } else if (action.type === "rotate" && !runtime.reducedMotion) {
        const angle = action.angle ?? 0;
        const duration = action.durationMs ?? 0;
        const speed =
          duration > 0
            ? angle / (duration / 1000)
            : (action.speed ??
              angle /
                Math.max(
                  1,
                  (runtime.getNarrationDurationMs?.() || 30_000) / 1000,
                ));
        if (!finite(angle, 0, 360) || (angle > 0 && !finite(speed, 0.001, 360)))
          return fail("This rotation has invalid angle or timing settings.");
        while (progress.rotationDegrees < angle && current()) {
          // Keep each provider command short, including very slow rotations,
          // so manual input/pause can safely settle without a long camera fight.
          const segment = Math.min(
            6,
            speed * 0.25,
            angle - progress.rotationDegrees,
          );
          const end = performance.now() + (segment / speed) * 1000;
          const done = await runtime.rotate(
            segment * (action.direction ?? 1),
            speed,
          );
          if (!ownsProgress()) return "interrupted";
          if (!done) {
            if (!current()) return "interrupted";
            return fail(
              "The camera rotation failed. Retry or skip this action.",
            );
          }
          // A completed SDK command still counts if pause occurred while it settled.
          progress.rotationDegrees += segment;
          runtime.onAction?.(progress);
          while (current() && performance.now() < end)
            await sleep(Math.min(32, end - performance.now()));
        }
        if (!current()) return "interrupted";
      } else if (action.type === "hold") {
        const duration = action.durationMs ?? 0;
        while (current() && progress.holdElapsedMs < duration) {
          const start = performance.now();
          await sleep(Math.min(32, duration - progress.holdElapsedMs));
          if (!current()) return "interrupted";
          progress.holdElapsedMs = Math.min(
            duration,
            progress.holdElapsedMs + performance.now() - start,
          );
        }
        if (!current()) return "interrupted";
      } else if (action.type === "orient" && !runtime.reducedMotion) {
        const done = await runtime.orient(
          action.rotationX ?? 0,
          action.rotationY ?? 0,
          current,
        );
        if (!current()) return "interrupted";
        if (!done)
          return fail(
            "This camera orientation could not be applied. Retry or skip the action.",
          );
      } else if (action.type === "framing" && !runtime.reducedMotion) {
        const done = await runtime.frame(action.zoom ?? 1, current);
        if (!current()) return "interrupted";
        if (!done)
          return fail(
            "Framing is unavailable in this viewer. Skip the action or use the captured orientation.",
          );
      } else if (action.type === "wait-cue") {
        if (!(await waitNarration(action.atMs))) {
          if (!current()) return "interrupted";
          return fail(
            "Narration ended before this cue. Edit the timestamp or skip the action.",
          );
        }
      } else if (action.type === "wait-narration" && !(await waitNarration()))
        return "interrupted";
    } catch (error) {
      if (!current()) return "interrupted";
      return fail(
        error instanceof Error
          ? error.message
          : "This camera action could not finish.",
      );
    }
    if (!current()) return "interrupted";
    progress.actionIndex++;
    progress.rotationDegrees = 0;
    progress.holdElapsedMs = 0;
    progress.settledActionId = undefined;
    runtime.onAction?.(progress);
  }
  progress.complete = true;
  progress.error = undefined;
  runtime.onAction?.(progress);
  return runtime.isCurrent() ? "complete" : "interrupted";
}
