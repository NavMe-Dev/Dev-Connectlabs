import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  MapPin,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import {
  createCameraSequence,
  cameraSequenceActions,
  compileCameraSequence,
  resolveCameraSequenceTimeline,
  isCapturedSequenceViewpoint,
  MAX_CAMERA_SEQUENCE_ACTIONS,
  type DraftCameraSequence,
  type CameraSequencePoint,
  type CameraSequenceAction,
  type CameraCueTimings,
  type CameraNarrationTimeline,
} from "../lib/guided-camera-sequence";
import { TOUR_LANGUAGES } from "../lib/narrated-tour";
import type { CapturedTourViewpoint } from "../lib/guided-tour-draft";
import type { Row } from "../lib/types";
import type { GuidedTourMediaAsset } from "../lib/guided-tour-media";
import "./CameraSequenceEditor.css";

export type CameraPreviewScope = {
  pointId?: string;
  actionId?: string;
  autoStart?: boolean;
  withoutVoice?: boolean;
};

const movementTypes = [
  ["static", "Static Focus"],
  ["panorama", "Panoramic Rotation"],
  ["walkthrough", "Sequential Walkthrough"],
  ["showcase", "Point-to-Point Showcase"],
  ["cinematic", "Cinematic Combination"],
  ["custom", "Custom Camera Sequence"],
] as const;
const actionNames: Record<CameraSequenceAction["type"], string> = {
  navigate: "Navigate to viewpoint",
  rotate: "Rotate camera",
  hold: "Hold camera",
  orient: "Focus on orientation",
  framing: "Adjust framing",
  "wait-cue": "Wait for narration cue",
  "wait-narration": "Wait for narration completion",
};
const uid = () => crypto.randomUUID();
const number = (value: string, min: number, max: number) =>
  Math.max(min, Math.min(max, Number(value) || 0));

const cueLanguages = [
  "English",
  "Spanish",
  "French",
  "Arabic",
  "Chinese",
  "Japanese",
  "Portuguese",
];

function CueTimingFields({
  kind,
  value,
  fallback,
  timeline,
  onTimeline,
  onChange,
  required = false,
  narrationAssets,
}: {
  kind: "point" | "action";
  value?: CameraCueTimings;
  fallback?: number;
  timeline: CameraNarrationTimeline;
  onTimeline: (value: CameraNarrationTimeline) => void;
  onChange: (value: CameraCueTimings | undefined) => void;
  required?: boolean;
  narrationAssets?: GuidedTourMediaAsset[];
}) {
  const timing = value?.[timeline.language]?.[timeline.profile];
  const recording = narrationAssets?.find(
    (asset) =>
      asset.language === timeline.language &&
      asset.voice === timeline.profile &&
      asset.approval_status === "approved" &&
      asset.verified_at &&
      asset.playback_validated_at,
  );
  const bound = Boolean(
    recording &&
    timing?.assetId === recording.id &&
    timing.assetChecksum === recording.checksum &&
    timing.scriptHash === recording.script_hash,
  );
  const changeTiming = (atMs?: number, reviewed = false) => {
    const profiles = { ...value?.[timeline.language] };
    if (atMs === undefined) delete profiles[timeline.profile];
    else
      profiles[timeline.profile] = {
        atMs,
        reviewed,
        ...(reviewed && recording
          ? {
              assetId: recording.id,
              assetChecksum: recording.checksum,
              scriptHash: recording.script_hash,
            }
          : {}),
      };
    onChange({ ...value, [timeline.language]: profiles });
  };
  return (
    <div className="camera-sequence-cue-timing">
      <label className="camera-sequence-checkbox">
        <input
          type="checkbox"
          disabled={required}
          checked={value !== undefined}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? {
                    [timeline.language]: {
                      [timeline.profile]: {
                        atMs: fallback ?? 0,
                        reviewed: false,
                      },
                    },
                  }
                : undefined,
            )
          }
        />
        Use language and voice-specific {kind} timing
      </label>
      {value !== undefined && (
        <>
          <div className="camera-sequence-fields">
            <label>
              {kind === "point" ? "Point" : "Action"} cue language
              <select
                value={timeline.language}
                onChange={(event) =>
                  onTimeline({
                    ...timeline,
                    language: event.target
                      .value as CameraNarrationTimeline["language"],
                  })
                }
              >
                {TOUR_LANGUAGES.map((language, index) => (
                  <option key={language} value={language}>
                    {cueLanguages[index]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {kind === "point" ? "Point" : "Action"} cue voice
              <select
                value={timeline.profile}
                onChange={(event) =>
                  onTimeline({
                    ...timeline,
                    profile: event.target
                      .value as CameraNarrationTimeline["profile"],
                  })
                }
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </label>
            <label>
              {kind === "point" ? "Point" : "Action"} variant timestamp
              (seconds)
              <input
                type="number"
                min={0}
                max={3600}
                step={0.1}
                value={timing ? timing.atMs / 1000 : ""}
                placeholder="Not configured"
                onChange={(event) =>
                  changeTiming(
                    event.target.value === ""
                      ? undefined
                      : number(event.target.value, 0, 3600) * 1000,
                  )
                }
              />
            </label>
          </div>
          <label className="camera-sequence-checkbox">
            <input
              type="checkbox"
              disabled={
                !timing ||
                (narrationAssets !== undefined &&
                  (!recording || timing.atMs > recording.duration_ms))
              }
              checked={Boolean(
                timing?.reviewed && (narrationAssets === undefined || bound),
              )}
              onChange={(event) =>
                changeTiming(timing?.atMs, event.target.checked)
              }
            />
            I checked this {kind} cue with the selected language and voice
          </label>
          {narrationAssets !== undefined && (
            <p className="camera-sequence-help">
              {recording
                ? `Approved recording ${recording.id.slice(0, 8)} · ${(recording.duration_ms / 1000).toFixed(1)} seconds. ${bound ? "Cue review matches this recording." : "Review this cue against this exact recording before publishing."}`
                : "Approve the selected language and voice recording before reviewing a production narration cue."}
            </p>
          )}
          <p className="camera-sequence-help">
            Each language and voice has its own timing. Missing or unreviewed
            variants stop playback; another recording's timestamp is never
            substituted. Device speech uses an estimated active-speaking clock.
          </p>
        </>
      )}
      {value === undefined && (
        <p className="camera-sequence-help">
          This legacy timestamp is shared. Enable separate timings when
          narration recordings differ.
        </p>
      )}
    </div>
  );
}

export function CameraSequenceEditor({
  sequence,
  baseViewpoint,
  baseReviewed,
  floors,
  scan,
  dirty,
  disabled,
  onChange,
  onCapture,
  onPreview,
  onPreviewTour,
  narrationAssets,
}: {
  sequence?: DraftCameraSequence;
  baseViewpoint?: CapturedTourViewpoint;
  baseReviewed: boolean;
  floors: Row[];
  scan: Row;
  dirty: boolean;
  disabled: boolean;
  onChange: (sequence: DraftCameraSequence | undefined) => void;
  onCapture: (floorId: string, pointId?: string) => void;
  onPreview: (scope?: CameraPreviewScope) => void;
  onPreviewTour: () => void;
  /** Current stop and script revision assets only; undefined preserves legacy local preview. */
  narrationAssets?: GuidedTourMediaAsset[];
}) {
  const [selectedPointId, setSelectedPointId] = useState("");
  const [selectedActionId, setSelectedActionId] = useState("");
  const [floorId, setFloorId] = useState("");
  const [newActionType, setNewActionType] =
    useState<CameraSequenceAction["type"]>("hold");
  const [cueTimeline, setCueTimeline] = useState<CameraNarrationTimeline>({
    language: "en-US",
    profile: "female",
  });
  if (!sequence)
    return (
      <section
        className="camera-sequence-editor"
        aria-label="Camera sequence setup"
      >
        <h4>Choose how this stop is shown</h4>
        <p>
          Quick setup already works with one captured view. Advanced setup adds
          optional camera movements and more scan points inside this same tour
          stop.
        </p>
        <button
          type="button"
          className="button primary"
          disabled={disabled}
          onClick={() =>
            onChange(createCameraSequence(baseViewpoint, baseReviewed))
          }
        >
          Enable advanced setup
        </button>
      </section>
    );

  const single =
    sequence.movementType === "static" || sequence.movementType === "panorama";
  const visiblePoints = single ? sequence.points.slice(0, 1) : sequence.points;
  const point =
    visiblePoints.find((item) => item.id === selectedPointId) ||
    visiblePoints[0];
  const actions = cameraSequenceActions(sequence);
  const action =
    actions.find((item) => item.id === selectedActionId) || actions[0];
  const custom = sequence.movementType === "custom";
  const resolvedFloor =
    floors.find((item) => item.id === floorId) ||
    floors.find((item) => item.id === point?.viewpoint.floorId) ||
    (floors.length === 1 ? floors[0] : undefined);
  const compiled = compileCameraSequence(sequence, {
    buildingId: String(scan.building_id),
    scanId: String(scan.id),
    modelId: String(scan.model_id),
    publishedFloorIds: floors.map((item) => String(item.id)),
  });
  const resolved = compiled.plan
    ? resolveCameraSequenceTimeline(compiled.plan, cueTimeline)
    : undefined;
  const storyboardActions = resolved?.plan?.actions || actions;
  const previewDisabled = disabled || dirty || !compiled.plan;
  const pointPreviewDisabled =
    disabled ||
    dirty ||
    !point ||
    !isCapturedSequenceViewpoint(point.viewpoint) ||
    point.viewpoint.modelId !== String(scan.model_id) ||
    point.viewpoint.scanId !== String(scan.id) ||
    !floors.some((floor) => floor.id === point.viewpoint.floorId);
  const changed = (patch: Partial<DraftCameraSequence>) =>
    onChange({ ...sequence, ...patch, reviewed: false });
  function updatePoint(patch: Partial<CameraSequencePoint>) {
    if (!point) return;
    changed({
      points: sequence!.points.map((item) =>
        item.id === point.id ? { ...item, ...patch } : item,
      ),
    });
  }
  function movePoint(id: string, delta: number) {
    const index = sequence!.points.findIndex((item) => item.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= sequence!.points.length) return;
    const points = [...sequence!.points];
    [points[index], points[target]] = [points[target], points[index]];
    changed({ points });
  }
  function reorderPoint(source: string, target: string) {
    const points = [...sequence!.points];
    const from = points.findIndex((item) => item.id === source);
    const to = points.findIndex((item) => item.id === target);
    if (from < 0 || to < 0 || from === to) return;
    points.splice(to, 0, points.splice(from, 1)[0]);
    changed({ points });
  }
  function updateAction(patch: Partial<CameraSequenceAction>) {
    if (!action || !custom) return;
    changed({
      actions: sequence!.actions.map((item) =>
        item.id === action.id ? { ...item, ...patch } : item,
      ),
    });
  }
  function moveAction(id: string, delta: number) {
    const index = sequence!.actions.findIndex((item) => item.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= sequence!.actions.length) return;
    const next = [...sequence!.actions];
    [next[index], next[target]] = [next[target], next[index]];
    changed({ actions: next });
  }
  const rotation = point?.rotation || {
    enabled: false,
    angle: 90,
    direction: 1 as const,
    durationMs: 0,
    speed: 10,
  };
  const rotationFields = (
    value: typeof rotation,
    update: (patch: Partial<typeof rotation>) => void,
  ) => (
    <div className="camera-sequence-fields">
      <label>
        Rotation angle
        <input
          type="number"
          min={0}
          max={360}
          step={1}
          value={value.angle}
          onChange={(event) =>
            update({ angle: number(event.target.value, 0, 360) })
          }
        />
      </label>
      <label>
        Rotation direction
        <select
          value={value.direction}
          onChange={(event) =>
            update({ direction: Number(event.target.value) === -1 ? -1 : 1 })
          }
        >
          <option value={1}>Clockwise</option>
          <option value={-1}>Anticlockwise</option>
        </select>
      </label>
      <label>
        Rotation duration (seconds)
        <input
          type="number"
          min={0}
          max={120}
          step={0.5}
          value={(value.durationMs || 0) / 1000}
          onChange={(event) =>
            update({ durationMs: number(event.target.value, 0, 120) * 1000 })
          }
        />
      </label>
      <label>
        Rotation speed (degrees per second)
        <input
          type="number"
          min={1}
          max={45}
          value={value.speed || 10}
          onChange={(event) =>
            update({ speed: number(event.target.value, 1, 45) })
          }
        />
      </label>
      <p className="camera-sequence-help">
        A duration above zero sets the rotation pace. With zero duration, the
        selected speed is used. Each rotation runs once in the chosen direction.
      </p>
    </div>
  );
  const pointOptions = sequence.points.map((item, index) => (
    <option key={item.id} value={item.id}>
      Point {index + 1} — {item.name}
    </option>
  ));

  return (
    <section
      className="camera-sequence-editor"
      aria-label="Camera sequence setup"
    >
      <label>
        Movement type
        <select
          disabled={disabled}
          value={sequence.movementType}
          onChange={(event) => {
            const movementType = event.target
              .value as DraftCameraSequence["movementType"];
            const patch: Partial<DraftCameraSequence> = { movementType };
            if (movementType === "custom" && !sequence.actions.length)
              patch.actions = cameraSequenceActions(sequence).map((item) => ({
                ...item,
                id: uid(),
              }));
            if (
              movementType === "panorama" &&
              sequence.points[0] &&
              !sequence.points[0].rotation?.enabled
            )
              patch.points = sequence.points.map((item, index) =>
                index === 0
                  ? {
                      ...item,
                      rotation: {
                        enabled: true,
                        angle: 300,
                        direction: 1,
                        durationMs: 0,
                        speed: 10,
                      },
                    }
                  : item,
              );
            changed(patch);
          }}
        >
          {movementTypes.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="camera-sequence-help">
        One narration track continues across every point in this stop. Existing
        Quick setup captures and deleted stops are kept.
      </p>
      <fieldset disabled={disabled}>
        <legend>Captured scan points</legend>
        <ol className="camera-sequence-points" aria-label="Camera scan points">
          {visiblePoints.map((item, index) => (
            <li
              key={item.id}
              draggable={!single && !disabled}
              onDragStart={(event) =>
                event.dataTransfer.setData("text/plain", item.id)
              }
              onDragOver={(event) => {
                if (!single) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (!single && !disabled)
                  reorderPoint(
                    event.dataTransfer.getData("text/plain"),
                    item.id,
                  );
              }}
            >
              <button
                type="button"
                className="camera-sequence-point"
                aria-pressed={point?.id === item.id}
                onClick={() => setSelectedPointId(item.id)}
              >
                {item.viewpoint.thumbnailDataUrl &&
                  /^data:image\/(png|jpeg|webp);base64,/i.test(
                    item.viewpoint.thumbnailDataUrl,
                  ) && <img src={item.viewpoint.thumbnailDataUrl} alt="" />}
                <span>
                  <strong>
                    Point {index + 1} — {item.name}
                  </strong>
                  <small>
                    {item.reviewed
                      ? "Viewpoint confirmed"
                      : "Needs viewpoint confirmation"}
                  </small>
                </span>
              </button>
              {!single && (
                <div className="camera-sequence-row-actions">
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`Move ${item.name} up`}
                    disabled={index === 0}
                    onClick={() => movePoint(item.id, -1)}
                  >
                    <ArrowUp size={15} /> Up
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`Move ${item.name} down`}
                    disabled={index === visiblePoints.length - 1}
                    onClick={() => movePoint(item.id, 1)}
                  >
                    <ArrowDown size={15} /> Down
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
        {single && sequence.points.length > 1 && (
          <p className="camera-sequence-help">
            This mode uses Point 1. Your other {sequence.points.length - 1}{" "}
            captured points are kept for multi-point modes.
          </p>
        )}
        {floors.length > 1 && (
          <label>
            Floor for scan point
            <select
              value={resolvedFloor ? String(resolvedFloor.id) : ""}
              onChange={(event) => setFloorId(event.target.value)}
            >
              <option value="">Choose floor</option>
              {floors.map((item) => (
                <option key={item.id} value={item.id}>
                  {String(item.name || item.id)}
                </option>
              ))}
            </select>
          </label>
        )}
        {(!single || !sequence.points.length) && (
          <button
            type="button"
            className="button secondary"
            disabled={
              !resolvedFloor || sequence.points.length >= sequence.maxPoints
            }
            onClick={() => resolvedFloor && onCapture(String(resolvedFloor.id))}
          >
            <Plus size={16} /> Add Scan Point
          </button>
        )}
        {!single && (
          <label>
            Maximum scan points
            <input
              type="number"
              min={2}
              max={32}
              value={sequence.maxPoints}
              onChange={(event) =>
                changed({
                  maxPoints: Math.max(
                    sequence.points.length,
                    number(event.target.value, 2, 32),
                  ),
                })
              }
            />
          </label>
        )}
        {!floors.length && (
          <p>
            No published floor is linked to this scan. Link a floor before
            capturing a point.
          </p>
        )}
      </fieldset>
      {point && (
        <fieldset disabled={disabled}>
          <legend>Selected scan point</legend>
          <label>
            Point name
            <input
              maxLength={120}
              value={point.name}
              onChange={(event) => updatePoint({ name: event.target.value })}
            />
          </label>
          <label className="camera-sequence-checkbox">
            <input
              type="checkbox"
              checked={point.reviewed}
              onChange={(event) =>
                updatePoint({ reviewed: event.target.checked })
              }
            />
            Confirm Viewpoint
          </label>
          <p className="camera-sequence-help">
            Confirm that this captured scene and direction show the intended
            subject. Replacing its view clears this confirmation.
          </p>
          <div className="camera-sequence-row-actions">
            <button
              type="button"
              className="button secondary"
              disabled={!resolvedFloor}
              onClick={() =>
                resolvedFloor && onCapture(String(resolvedFloor.id), point.id)
              }
            >
              <MapPin size={15} /> Replace View
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={pointPreviewDisabled}
              onClick={() =>
                onPreview({
                  pointId: point.id,
                  autoStart: true,
                  withoutVoice: true,
                })
              }
            >
              Go to Point
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={pointPreviewDisabled}
              onClick={() => onPreview({ pointId: point.id })}
            >
              Preview Current Point
            </button>
            {!single && (
              <button
                type="button"
                className="button secondary"
                disabled={sequence.points.length >= sequence.maxPoints}
                onClick={() => {
                  const copy = {
                    ...point,
                    id: uid(),
                    name: `${point.name} copy`,
                    reviewed: false,
                  };
                  changed({ points: [...sequence.points, copy] });
                  setSelectedPointId(copy.id);
                }}
              >
                <Copy size={15} /> Duplicate configuration
              </button>
            )}
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                changed({
                  points: sequence.points.filter(
                    (item) => item.id !== point.id,
                  ),
                });
                setSelectedPointId("");
              }}
            >
              <Trash2 size={15} /> Remove scan point
            </button>
          </div>
          {sequence.movementType !== "static" && !custom && (
            <>
              {sequence.movementType !== "panorama" && (
                <label className="camera-sequence-checkbox">
                  <input
                    type="checkbox"
                    checked={rotation.enabled}
                    onChange={(event) =>
                      updatePoint({
                        rotation: {
                          ...rotation,
                          enabled: event.target.checked,
                        },
                      })
                    }
                  />
                  Rotate at this point
                </label>
              )}
              {(sequence.movementType === "panorama" || rotation.enabled) &&
                rotationFields({ ...rotation, enabled: true }, (patch) =>
                  updatePoint({
                    rotation: { ...rotation, enabled: true, ...patch },
                  }),
                )}
            </>
          )}
          {!custom && (
            <label>
              Hold duration (seconds)
              <input
                type="number"
                min={0}
                max={120}
                step={0.5}
                value={(point.holdMs || 0) / 1000}
                onChange={(event) =>
                  updatePoint({
                    holdMs: number(event.target.value, 0, 120) * 1000,
                  })
                }
              />
            </label>
          )}
          {!single && !custom && (
            <label>
              Transition to this point
              <select
                value={point.transition}
                onChange={(event) =>
                  updatePoint({
                    transition: event.target
                      .value as CameraSequencePoint["transition"],
                  })
                }
              >
                <option value="smooth">Smooth travel</option>
                <option value="direct">Direct viewpoint transition</option>
                <option value="fade">Fade-assisted transition</option>
              </select>
            </label>
          )}
          {!custom && (
            <details>
              <summary>Orientation, framing and narration timing</summary>
              <label className="camera-sequence-checkbox">
                <input
                  type="checkbox"
                  checked={Boolean(point.startOrientation)}
                  onChange={(event) =>
                    updatePoint({
                      startOrientation: event.target.checked
                        ? {
                            x: point.viewpoint.rotationX,
                            y: point.viewpoint.rotationY,
                          }
                        : undefined,
                    })
                  }
                />
                Adjust starting orientation
              </label>
              {point.startOrientation && (
                <div className="camera-sequence-fields">
                  <label>
                    Starting heading
                    <input
                      type="number"
                      min={-360}
                      max={360}
                      value={point.startOrientation.y}
                      onChange={(event) =>
                        updatePoint({
                          startOrientation: {
                            ...point.startOrientation!,
                            y: number(event.target.value, -360, 360),
                          },
                        })
                      }
                    />
                  </label>
                  <label>
                    Starting tilt
                    <input
                      type="number"
                      min={-70}
                      max={70}
                      value={point.startOrientation.x}
                      onChange={(event) =>
                        updatePoint({
                          startOrientation: {
                            ...point.startOrientation!,
                            x: number(event.target.value, -70, 70),
                          },
                        })
                      }
                    />
                  </label>
                </div>
              )}
              {sequence.movementType !== "static" && (
                <label className="camera-sequence-checkbox">
                  <input
                    type="checkbox"
                    checked={Boolean(point.endOrientation)}
                    onChange={(event) =>
                      updatePoint({
                        endOrientation: event.target.checked
                          ? {
                              x: point.viewpoint.rotationX,
                              y: point.viewpoint.rotationY,
                            }
                          : undefined,
                      })
                    }
                  />
                  Set an explicit ending orientation
                </label>
              )}
              {sequence.movementType !== "static" && point.endOrientation && (
                <div className="camera-sequence-fields">
                  <label>
                    Ending heading
                    <input
                      type="number"
                      min={-360}
                      max={360}
                      value={point.endOrientation.y}
                      onChange={(event) =>
                        updatePoint({
                          endOrientation: {
                            ...point.endOrientation!,
                            y: number(event.target.value, -360, 360),
                          },
                        })
                      }
                    />
                  </label>
                  <label>
                    Ending tilt
                    <input
                      type="number"
                      min={-70}
                      max={70}
                      value={point.endOrientation.x}
                      onChange={(event) =>
                        updatePoint({
                          endOrientation: {
                            ...point.endOrientation!,
                            x: number(event.target.value, -70, 70),
                          },
                        })
                      }
                    />
                  </label>
                </div>
              )}
              <label>
                Zoom framing
                <input
                  type="number"
                  min={1}
                  max={2}
                  step={0.1}
                  value={point.framing?.zoom || 1}
                  onChange={(event) =>
                    updatePoint({
                      framing: { zoom: number(event.target.value, 1, 2) },
                    })
                  }
                />
              </label>
              {point.cueTimings === undefined &&
                !(
                  sequence.subjectCueTimingsRequired &&
                  sequence.points.indexOf(point) > 0
                ) && (
                  <label>
                    Start point at narration timestamp (seconds)
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      step={0.5}
                      value={(point.cueMs || 0) / 1000}
                      onChange={(event) =>
                        updatePoint({
                          cueMs: number(event.target.value, 0, 3600) * 1000,
                        })
                      }
                    />
                  </label>
                )}
              <CueTimingFields
                kind="point"
                narrationAssets={narrationAssets}
                value={
                  point.cueTimings ??
                  (sequence.subjectCueTimingsRequired &&
                  sequence.points.indexOf(point) > 0
                    ? {}
                    : undefined)
                }
                required={Boolean(
                  sequence.subjectCueTimingsRequired &&
                  sequence.points.indexOf(point) > 0,
                )}
                fallback={point.cueMs}
                timeline={cueTimeline}
                onTimeline={setCueTimeline}
                onChange={(cueTimings) => updatePoint({ cueTimings })}
              />
              <label className="camera-sequence-checkbox">
                <input
                  type="checkbox"
                  checked={Boolean(point.waitForNarration)}
                  onChange={(event) =>
                    updatePoint({ waitForNarration: event.target.checked })
                  }
                />
                Hold here until narration completes
              </label>
            </details>
          )}
        </fieldset>
      )}
      <fieldset disabled={disabled}>
        <legend>Camera storyboard</legend>
        <p className="camera-sequence-help">
          These actions drive playback in the order shown. A scan point stays
          inside this storytelling stop.
        </p>
        {actions.some((item) => item.cueTimings !== undefined) && (
          <p className="camera-sequence-help">
            Timing shown for {cueTimeline.language} · {cueTimeline.profile}.
            Playback uses the voice selected in the tour player.
          </p>
        )}
        <ol
          className="camera-sequence-storyboard"
          aria-label="Camera storyboard"
        >
          {storyboardActions.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={action?.id === item.id}
                onClick={() => setSelectedActionId(item.id)}
              >
                <strong>
                  {index + 1}. {actionNames[item.type]}
                </strong>
                <span>
                  {sequence.points.find((entry) => entry.id === item.pointId)
                    ?.name || "Current view"}
                  {item.durationMs ? ` · ${item.durationMs / 1000}s` : ""}
                  {item.type === "rotate"
                    ? ` · ${item.angle}° ${item.direction === -1 ? "anticlockwise" : "clockwise"}`
                    : ""}
                  {(item.type === "wait-cue" || item.sync === "timestamp") &&
                  item.atMs !== undefined
                    ? ` · narration ${(item.atMs / 1000).toFixed(1)}s`
                    : ""}
                </span>
                <small>
                  {sequence.reviewed
                    ? "Sequence reviewed"
                    : "Sequence review required"}
                </small>
              </button>
              {custom && (
                <div className="camera-sequence-row-actions">
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`Move action ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => moveAction(item.id, -1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`Move action ${index + 1} down`}
                    disabled={index === actions.length - 1}
                    onClick={() => moveAction(item.id, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`Duplicate action ${index + 1}`}
                    disabled={
                      sequence.actions.length >= MAX_CAMERA_SEQUENCE_ACTIONS
                    }
                    onClick={() => {
                      const copy = { ...item, id: uid() };
                      const next = [...sequence.actions];
                      next.splice(index + 1, 0, copy);
                      changed({ actions: next });
                      setSelectedActionId(copy.id);
                    }}
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`Remove action ${index + 1}`}
                    onClick={() =>
                      changed({
                        actions: sequence.actions.filter(
                          (entry) => entry.id !== item.id,
                        ),
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
        {custom && (
          <div className="camera-sequence-add-action">
            <label>
              New camera action
              <select
                value={newActionType}
                onChange={(event) =>
                  setNewActionType(
                    event.target.value as CameraSequenceAction["type"],
                  )
                }
              >
                {Object.entries(actionNames).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button secondary"
              disabled={sequence.actions.length >= MAX_CAMERA_SEQUENCE_ACTIONS}
              onClick={() => {
                const next: CameraSequenceAction = {
                  id: uid(),
                  type: newActionType,
                  pointId: point?.id,
                  angle: 90,
                  direction: 1,
                  durationMs: newActionType === "hold" ? 2000 : 0,
                  speed: 10,
                  atMs: 0,
                  zoom: 1,
                  rotationX: point?.viewpoint.rotationX || 0,
                  rotationY: point?.viewpoint.rotationY || 0,
                  transition: "smooth",
                  sync: "after-previous",
                };
                changed({ actions: [...sequence.actions, next] });
                setSelectedActionId(next.id);
              }}
            >
              <Plus size={15} /> Add camera action
            </button>
          </div>
        )}
        {custom && action && (
          <div className="camera-sequence-action-settings">
            <h4>Selected action</h4>
            <label>
              Camera action
              <select
                value={action.type}
                onChange={(event) => {
                  const type = event.target
                    .value as CameraSequenceAction["type"];
                  const patch: Partial<CameraSequenceAction> = { type };
                  if (type === "navigate") {
                    patch.pointId = action.pointId || point?.id;
                    patch.transition = action.transition || "smooth";
                  }
                  if (type === "rotate") {
                    patch.angle = action.angle ?? 90;
                    patch.direction = action.direction ?? 1;
                    patch.durationMs = action.durationMs ?? 0;
                    patch.speed = action.speed ?? 10;
                  }
                  if (type === "hold")
                    patch.durationMs = action.durationMs ?? 2000;
                  if (type === "orient") {
                    patch.rotationX =
                      action.rotationX ?? point?.viewpoint.rotationX ?? 0;
                    patch.rotationY =
                      action.rotationY ?? point?.viewpoint.rotationY ?? 0;
                  }
                  if (type === "framing") patch.zoom = action.zoom ?? 1;
                  if (type === "wait-cue") patch.atMs = action.atMs ?? 0;
                  updateAction(patch);
                }}
              >
                {Object.entries(actionNames).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {["navigate", "orient", "framing", "rotate", "hold"].includes(
              action.type,
            ) && (
              <label>
                Action scan point
                <select
                  value={action.pointId || ""}
                  onChange={(event) =>
                    updateAction({ pointId: event.target.value || undefined })
                  }
                >
                  <option value="">
                    {action.type === "navigate"
                      ? "Choose point"
                      : "Current view"}
                  </option>
                  {pointOptions}
                </select>
              </label>
            )}
            {action.type === "navigate" && (
              <label>
                Action transition
                <select
                  value={action.transition || "smooth"}
                  onChange={(event) =>
                    updateAction({
                      transition: event.target
                        .value as CameraSequencePoint["transition"],
                    })
                  }
                >
                  <option value="smooth">Smooth travel</option>
                  <option value="direct">Direct viewpoint transition</option>
                  <option value="fade">Fade-assisted transition</option>
                </select>
              </label>
            )}
            {action.type === "rotate" &&
              rotationFields(
                {
                  enabled: true,
                  angle: action.angle ?? 90,
                  direction: action.direction ?? 1,
                  durationMs: action.durationMs || 0,
                  speed: action.speed || 10,
                },
                updateAction,
              )}
            {action.type === "hold" && (
              <label>
                Action hold (seconds)
                <input
                  type="number"
                  min={0}
                  max={120}
                  step={0.5}
                  value={(action.durationMs || 0) / 1000}
                  onChange={(event) =>
                    updateAction({
                      durationMs: number(event.target.value, 0, 120) * 1000,
                    })
                  }
                />
              </label>
            )}
            {action.type === "orient" && (
              <div className="camera-sequence-fields">
                <label>
                  Action heading
                  <input
                    type="number"
                    min={-360}
                    max={360}
                    value={action.rotationY || 0}
                    onChange={(event) =>
                      updateAction({
                        rotationY: number(event.target.value, -360, 360),
                      })
                    }
                  />
                </label>
                <label>
                  Action tilt
                  <input
                    type="number"
                    min={-70}
                    max={70}
                    value={action.rotationX || 0}
                    onChange={(event) =>
                      updateAction({
                        rotationX: number(event.target.value, -70, 70),
                      })
                    }
                  />
                </label>
              </div>
            )}
            {action.type === "framing" && (
              <label>
                Action zoom
                <input
                  type="number"
                  min={1}
                  max={2}
                  step={0.1}
                  value={action.zoom || 1}
                  onChange={(event) =>
                    updateAction({ zoom: number(event.target.value, 1, 2) })
                  }
                />
              </label>
            )}
            <label>
              Action starts
              <select
                value={action.sync || "after-previous"}
                onChange={(event) =>
                  updateAction({
                    sync: event.target.value as CameraSequenceAction["sync"],
                  })
                }
              >
                <option value="after-previous">After previous action</option>
                <option value="immediate">
                  As soon as this action is reached
                </option>
                <option value="timestamp">At narration timestamp</option>
                <option value="narration-complete">
                  After narration completion
                </option>
              </select>
            </label>
            {(action.type === "wait-cue" || action.sync === "timestamp") && (
              <>
                {action.cueTimings === undefined && (
                  <label>
                    Action narration timestamp (seconds)
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      step={0.5}
                      value={(action.atMs || 0) / 1000}
                      onChange={(event) =>
                        updateAction({
                          atMs: number(event.target.value, 0, 3600) * 1000,
                        })
                      }
                    />
                  </label>
                )}
                <CueTimingFields
                  kind="action"
                  narrationAssets={narrationAssets}
                  value={action.cueTimings}
                  fallback={action.atMs}
                  timeline={cueTimeline}
                  onTimeline={setCueTimeline}
                  onChange={(cueTimings) => updateAction({ cueTimings })}
                />
              </>
            )}
          </div>
        )}
      </fieldset>
      <label className="camera-sequence-checkbox">
        <input
          type="checkbox"
          disabled={disabled}
          checked={sequence.reviewed}
          onChange={(event) =>
            onChange({ ...sequence, reviewed: event.target.checked })
          }
        />
        I reviewed this camera sequence
      </label>
      {compiled.error && (
        <p className="camera-sequence-error" role="status">
          {compiled.error}
        </p>
      )}
      {resolved?.error && (
        <p className="camera-sequence-error" role="status">
          {resolved.error}
        </p>
      )}
      {dirty && (
        <p className="camera-sequence-help">
          Save changes before previewing. Adding or replacing a point saves
          current edits first.
        </p>
      )}
      <div className="camera-sequence-row-actions">
        <button
          type="button"
          className="button primary"
          disabled={previewDisabled}
          onClick={() => onPreview()}
        >
          <Play size={15} /> Preview Complete Stop
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={previewDisabled || !action}
          onClick={() => action && onPreview({ actionId: action.id })}
        >
          Preview Selected Action
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={disabled || dirty}
          onClick={onPreviewTour}
        >
          Preview Full Tour
        </button>
        <button
          type="button"
          className="text-button"
          disabled={disabled}
          onClick={() => {
            if (
              window.confirm(
                "Use the simple Quick setup view for this stop? The advanced sequence will be removed when you save.",
              )
            )
              onChange(undefined);
          }}
        >
          Use Quick setup movement
        </button>
      </div>
    </section>
  );
}
