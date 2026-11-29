import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Layers,
  MapPin,
  Play,
  Plus,
  Search,
  X,
} from "lucide-react";
import type { Data } from "../lib/data";
import type { Row } from "../lib/types";
import type { GuidedTourDraft } from "../lib/guided-tour-draft";
import {
  createLocationStopDraft,
  equipmentShowcaseNarration,
  listTourLocationChoices,
  presentationCameraSequence,
  readTourPoiLibrary,
  recommendTourPresentation,
  TOUR_PRESENTATIONS,
  type PresentationType,
  type TourLocationChoice,
} from "../lib/guided-tour-locations";
import {
  cameraSequenceActions,
  type CameraSequenceAction,
} from "../lib/guided-camera-sequence";
import { TOUR_LANGUAGES, type TourLanguage } from "../lib/narrated-tour";
import "./GuidedTourStopBuilder.css";

export type TourStopBuilderAction =
  "save" | "next" | "preview" | "capture" | "sequence";

type Props = {
  data: Data;
  scan: Row;
  userId: string;
  draft: GuidedTourDraft;
  poiLibrary?: Record<
    string,
    import("../lib/guided-tour-locations").TourPointOfInterest
  >;
  initialStopId?: string;
  initialMode?: "single" | "bulk";
  onClose: () => void;
  onSave: (
    draft: GuidedTourDraft,
    stopId: string,
    action: TourStopBuilderAction,
  ) => boolean | void | Promise<boolean | void>;
};

const poiCategories = [
  "Reception",
  "Entrance",
  "Painting",
  "Mural",
  "Artwork collection",
  "Signage",
  "Branding",
  "Corridor",
  "Architectural feature",
  "Collaborative area",
  "Cafe",
  "Other",
];
const sourceNames = {
  existing_space: "Existing Space",
  existing_equipment: "Existing Equipment",
  custom_poi: "Custom Point of Interest",
} as const;
const seconds = (milliseconds: number) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(
    milliseconds / 1000,
  ) + " seconds";

export function GuidedTourStopBuilder({
  data,
  scan,
  userId,
  draft,
  initialStopId,
  initialMode = "single",
  onClose,
  onSave,
  poiLibrary,
}: Props) {
  const edit = initialStopId ? draft.stops[initialStopId] : undefined;
  const [localLibrary] = useState(() => {
    try {
      return readTourPoiLibrary(
        userId,
        String(scan.building_id),
        String(scan.model_id),
      );
    } catch {
      // Imported entities remain usable if this browser's separate library is
      // unavailable. Saving will still use the editor's normal storage errors.
      return {};
    }
  });
  const library = poiLibrary ?? localLibrary;
  const choices = useMemo(
    () =>
      listTourLocationChoices(data, scan, {
        ...library,
        ...draft.pointsOfInterest,
      }),
    [data, scan, library, draft.pointsOfInterest],
  );
  const [bulk, setBulk] = useState(initialMode === "bulk");
  const [step, setStep] = useState(1);
  const [source, setSource] = useState<
    "existing_space" | "existing_equipment" | "custom_poi"
  >(edit?.locationSource?.type || "existing_space");
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() =>
    edit?.locationSource
      ? edit.locationSource.equipmentIds?.length
        ? edit.locationSource.equipmentIds.map(
            (id) => "existing_equipment:" + id,
          )
        : [edit.locationSource.type + ":" + edit.locationSource.id]
      : [],
  );
  const [search, setSearch] = useState("");
  const [floorFilter, setFloorFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [poiId, setPoiId] = useState(
    edit?.locationSource?.type === "custom_poi" ? edit.locationSource.id : "",
  );
  const [poiTitle, setPoiTitle] = useState("");
  const [poiCategory, setPoiCategory] = useState("Reception");
  const [poiDescription, setPoiDescription] = useState("");
  const floors = useMemo(
    () =>
      data.floors.filter(
        (floor) =>
          floor.building_id === scan.building_id &&
          floor.public_published === true &&
          data.scan_floors.some(
            (link) => link.scan_id === scan.id && link.floor_id === floor.id,
          ),
      ),
    [data, scan],
  );
  const [poiFloorId, setPoiFloorId] = useState(() =>
    floors.length === 1 ? floors[0].id : "",
  );
  const [style, setStyle] = useState<PresentationType>(
    edit?.presentationType || "room_360",
  );
  const [styleChosen, setStyleChosen] = useState(
    Boolean(edit?.presentationType),
  );
  const [bulkStyleOverride, setBulkStyleOverride] = useState(false);
  const [title, setTitle] = useState(
    edit?.titles?.["en-US"] ||
      (initialStopId ? draft.customStops?.[initialStopId]?.title : "") ||
      "",
  );
  const [scripts, setScripts] = useState<Partial<Record<TourLanguage, string>>>(
    {
      ...(initialStopId ? draft.customStops?.[initialStopId]?.scripts : {}),
      ...edit?.scripts,
    },
  );
  const language: TourLanguage = "en-US";
  const [editedScripts, setEditedScripts] = useState<
    Partial<Record<TourLanguage, boolean>>
  >({});
  const [editedTitle, setEditedTitle] = useState(false);
  const [reviewed, setReviewed] = useState(() => {
    const reference = edit?.locationSource;
    if (!reference || edit.locationReviewed !== true) return false;
    const fingerprint = reference.equipmentIds?.length
      ? JSON.stringify(
          reference.equipmentIds.map(
            (id) =>
              choices.find(
                (choice) =>
                  choice.type === "existing_equipment" && choice.id === id,
              )?.fingerprint,
          ),
        )
      : choices.find(
          (choice) =>
            choice.type === reference.type && choice.id === reference.id,
        )?.fingerprint;
    return fingerprint === reference.fingerprint;
  });
  const initialRotation = edit?.cameraSequence?.points[0]?.rotation;
  const [direction, setDirection] = useState<1 | -1>(
    initialRotation?.direction || 1,
  );
  const [speed, setSpeed] = useState(initialRotation?.speed || 6);
  const [angle, setAngle] = useState(initialRotation?.angle || 110);
  const [rotationSeconds, setRotationSeconds] = useState(
    initialRotation?.durationMs ? initialRotation.durationMs / 1000 : 30,
  );
  const [holdSeconds, setHoldSeconds] = useState(
    (edit?.cameraSequence?.points[0]?.holdMs ?? 2000) / 1000,
  );
  const [motionChanged, setMotionChanged] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const selected = selectedKeys
    .map((key) => choices.find((choice) => choice.key === key))
    .filter((choice): choice is TourLocationChoice => Boolean(choice));
  const selectedChoice = selected[0];
  const recommended = recommendTourPresentation(
    source === "custom_poi" && !poiId
      ? poiCategory
      : selectedChoice || poiCategory,
  );
  const presentation = TOUR_PRESENTATIONS.find((item) => item.id === style)!;
  const isNewPoi = !bulk && source === "custom_poi" && !poiId;
  const relevantChoices = choices.filter((choice) =>
    bulk ? choice.type !== "custom_poi" : choice.type === source,
  );
  const categories = [
    ...new Set(relevantChoices.map((choice) => choice.category)),
  ]
    .filter(Boolean)
    .sort();
  const filtered = relevantChoices.filter(
    (choice) =>
      (!floorFilter || choice.floorId === floorFilter) &&
      (!categoryFilter || choice.category === categoryFilter) &&
      (!search.trim() ||
        [
          choice.title,
          choice.roomNumber,
          choice.roomType,
          choice.category,
          choice.floorName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase())),
  );
  const grouped = new Map<string, TourLocationChoice[]>();
  for (const choice of filtered) {
    const group = [
      choice.buildingName,
      choice.floorName,
      choice.category || sourceNames[choice.type],
    ]
      .filter(Boolean)
      .join(" · ");
    grouped.set(group, [...(grouped.get(group) || []), choice]);
  }
  const canContinue = isNewPoi
    ? Boolean(poiTitle.trim() && poiFloorId)
    : selected.length > 0;
  const retainedSource =
    selectedChoice &&
    edit?.locationSource?.type === selectedChoice.type &&
    edit.locationSource.id === selectedChoice.id &&
    JSON.stringify(edit.locationSource.equipmentIds || []) ===
      JSON.stringify(
        selected.length > 1 ? selected.map((choice) => choice.id) : [],
      );
  const retainedPointCount = retainedSource
    ? edit?.cameraSequence?.points.length || (edit?.viewpoint ? 1 : 0)
    : 0;
  const pointCount = isNewPoi
    ? 0
    : retainedPointCount ||
      selected.reduce(
        (count, choice) =>
          count + (choice.points?.length || (choice.viewpoint ? 1 : 0)),
        0,
      );
  const missing = selected.filter(
    (choice) =>
      !choice.viewpoint &&
      !choice.points?.length &&
      !(retainedSource && retainedPointCount && selected.length === 1),
  );
  const existingAudio =
    scripts[language] === edit?.scripts?.[language]
      ? edit?.audio?.[language]
      : undefined;
  const equipmentWithoutDescription = selected.filter(
    (choice) =>
      choice.type === "existing_equipment" && !choice.description.trim(),
  );
  const summaryPoints =
    retainedSource && edit?.cameraSequence?.points.length
      ? edit.cameraSequence.points
      : selected.flatMap((choice) =>
          choice.points?.length
            ? choice.points
            : choice.viewpoint
              ? [
                  {
                    id: choice.key,
                    name: choice.title,
                    viewpoint: choice.viewpoint,
                    reviewed,
                    holdMs: 0,
                    transition: "smooth" as const,
                  },
                ]
              : [],
        );
  const summarySequence =
    retainedSource &&
    edit?.cameraSequence &&
    edit.presentationType === style &&
    !motionChanged
      ? edit.cameraSequence
      : presentationCameraSequence(
          style,
          summaryPoints,
          reviewed,
          ["room_360", "panoramic_reveal"].includes(style)
            ? {
                direction,
                rotationSpeed: speed,
                angle,
                rotationDurationMs: rotationSeconds * 1000,
                holdMs: holdSeconds * 1000,
              }
            : undefined,
        );
  const summaryActions = cameraSequenceActions(summarySequence);
  function actionDescription(action: CameraSequenceAction) {
    const point = summarySequence.points.find(
      (point) => point.id === action.pointId,
    );
    switch (action.type) {
      case "navigate":
        return point?.name || "Go to saved view";
      case "rotate":
        return (
          "Rotate " +
          action.angle +
          "° " +
          (action.direction === -1 ? "anticlockwise" : "clockwise")
        );
      case "hold":
        return "Hold " + seconds(action.durationMs || 0);
      case "orient":
        return "Focus on captured orientation";
      case "framing":
        return "Adjust framing";
      case "wait-cue":
        return "Wait for subject narration cue";
      case "wait-narration":
        return "Wait for narration completion";
    }
  }
  function changeMotion() {
    setMotionChanged(true);
    setReviewed(false);
  }

  function changeSource(value: typeof source) {
    if (value === source) return;
    setSource(value);
    setSelectedKeys([]);
    setPoiId("");
    setSearch("");
    setCategoryFilter("");
    setFloorFilter("");
    setReviewed(false);
    setStyleChosen(false);
    setError("");
    if (!initialStopId) {
      if (!editedTitle) setTitle("");
      suggestScripts({});
      setPoiTitle("");
      setPoiDescription("");
    }
  }

  function suggestScripts(suggested: Partial<Record<TourLanguage, string>>) {
    setScripts((current) => {
      const next = { ...suggested };
      for (const code of TOUR_LANGUAGES)
        if (editedScripts[code] && current[code] !== undefined)
          next[code] = current[code];
      return next;
    });
  }

  function selectChoice(choice: TourLocationChoice) {
    const multiple = bulk || source === "existing_equipment";
    const keys = multiple
      ? selectedKeys.includes(choice.key)
        ? selectedKeys.filter((key) => key !== choice.key)
        : [...selectedKeys, choice.key]
      : [choice.key];
    setSelectedKeys(keys);
    setReviewed(false);
    if (!styleChosen) setStyle(recommendTourPresentation(choice));
    if (!bulk && !initialStopId) {
      const picked = keys
        .map((key) => choices.find((item) => item.key === key))
        .filter((item): item is TourLocationChoice => Boolean(item));
      if (!editedTitle)
        setTitle(
          choice.type === "existing_equipment"
            ? picked.length > 1
              ? "Equipment Showcase"
              : picked[0]?.title || ""
            : choice.title,
        );
      suggestScripts(
        choice.type === "existing_equipment"
          ? { "en-US": equipmentShowcaseNarration(picked) }
          : {
              ...choice.scripts,
              ...(!choice.scripts?.["en-US"] && choice.description
                ? { "en-US": choice.description }
                : {}),
            },
      );
    }
    if (choice.type === "custom_poi") setPoiId(choice.id);
  }

  function nextStep() {
    setError("");
    if (step === 1) {
      if (!canContinue) return;
      if (!styleChosen) setStyle(recommended);
      if (isNewPoi && !title.trim()) setTitle(poiTitle.trim());
      if (isNewPoi && !scripts["en-US"] && poiDescription.trim())
        setScripts({ ...scripts, "en-US": poiDescription.trim() });
    }
    setStep(Math.min(3, step + 1));
  }

  async function save(action: TourStopBuilderAction) {
    if (saving || !canContinue) return;
    setError("");
    setSaving(true);
    try {
      let next = draft;
      if (
        selectedChoice?.type === "custom_poi" &&
        library[selectedChoice.id] &&
        !draft.pointsOfInterest?.[selectedChoice.id]
      )
        next = {
          ...draft,
          pointsOfInterest: {
            ...draft.pointsOfInterest,
            [selectedChoice.id]: library[selectedChoice.id],
          },
        };
      let firstId = "";
      const entries = bulk ? selected : [selectedChoice];
      for (const choice of entries) {
        const result = createLocationStopDraft(next, data, scan, {
          choice,
          poi: isNewPoi
            ? {
                id: poiId || undefined,
                title: poiTitle.trim(),
                category: poiCategory,
                description: poiDescription.trim(),
                floorId: poiFloorId,
              }
            : undefined,
          equipmentChoices:
            !bulk && source === "existing_equipment" && selected.length > 1
              ? selected
              : undefined,
          presentation:
            bulk && !bulkStyleOverride && choice
              ? recommendTourPresentation(choice)
              : style,
          title: bulk
            ? undefined
            : title.trim() || poiTitle.trim() || undefined,
          scripts: bulk ? undefined : scripts,
          reviewed,
          id: bulk ? undefined : initialStopId,
          presentationOptions:
            (!initialStopId ||
              motionChanged ||
              edit?.presentationType !== style) &&
            ["room_360", "panoramic_reveal"].includes(style)
              ? {
                  direction,
                  rotationSpeed: speed,
                  angle,
                  rotationDurationMs: rotationSeconds * 1000,
                  holdMs: holdSeconds * 1000,
                }
              : undefined,
        });
        next = result.draft;
        firstId ||= result.stopId;
      }
      if (!firstId)
        throw new Error("Select a location before saving this stop.");
      const saved = await onSave(next, firstId, action);
      if (saved === false)
        setError(
          "The server save was not confirmed. Your entries are kept for retry.",
        );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "This stop could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="tour-stop-builder"
      aria-label={bulk ? "Bulk add spaces" : "Tour stop builder"}
    >
      <header className="tour-stop-builder-heading">
        <div>
          <span className="tour-stop-builder-eyebrow">
            {initialStopId ? "Edit tour stop" : "Build your tour"}
          </span>
          <h3>
            {bulk
              ? "Bulk add spaces"
              : initialStopId
                ? "Edit location and presentation"
                : "Add a tour stop"}
          </h3>
          <p>
            Reuse mapped locations or capture a custom subject in the current
            viewer.
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          aria-label="Close tour stop builder"
          onClick={onClose}
          disabled={saving}
        >
          <X size={17} /> Close
        </button>
      </header>
      <ol className="tour-stop-builder-steps" aria-label="Add stop steps">
        {["Select Location", "Choose Presentation", "Preview and Save"].map(
          (label, index) => (
            <li
              key={label}
              aria-current={step === index + 1 ? "step" : undefined}
              className={step > index + 1 ? "complete" : ""}
            >
              <span>{step > index + 1 ? <Check size={14} /> : index + 1}</span>
              {label}
            </li>
          ),
        )}
      </ol>
      {error && (
        <p className="tour-stop-builder-error" role="alert">
          {error}
        </p>
      )}
      {step === 1 && (
        <div className="tour-stop-builder-body">
          {!initialStopId && (
            <div className="tour-stop-builder-mode">
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setBulk(!bulk);
                  setSelectedKeys([]);
                  setReviewed(false);
                }}
              >
                {bulk ? <MapPin size={15} /> : <Layers size={15} />}
                {bulk ? "Add one location instead" : "Select several locations"}
              </button>
              {bulk && <span>Only your selected records will be added.</span>}
            </div>
          )}
          {!bulk && (
            <div
              className="tour-stop-builder-sources"
              role="group"
              aria-label="Location source"
            >
              {Object.entries(sourceNames).map(([value, name]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={source === value}
                  onClick={() => changeSource(value as typeof source)}
                >
                  <MapPin size={18} />
                  <strong>{name}</strong>
                  <small>
                    {value === "existing_space"
                      ? "Reuse a published room and its saved view."
                      : value === "existing_equipment"
                        ? "Focus on equipment already in your inventory."
                        : "Reception, artwork, murals, and other subjects."}
                  </small>
                </button>
              ))}
            </div>
          )}
          {!bulk && source === "custom_poi" && (
            <div className="tour-stop-builder-poi">
              <div className="tour-stop-builder-poi-choice">
                <button
                  type="button"
                  className="button secondary"
                  aria-pressed={!poiId}
                  onClick={() => {
                    setPoiId("");
                    setSelectedKeys([]);
                    setReviewed(false);
                    setStyleChosen(false);
                    if (!initialStopId) {
                      setPoiTitle("");
                      setPoiDescription("");
                      if (!editedTitle) setTitle("");
                      suggestScripts({});
                    }
                  }}
                >
                  <Plus size={16} /> Add Custom Point
                </button>
                {relevantChoices.length > 0 && (
                  <span>Or select a reusable point below.</span>
                )}
              </div>
              {!poiId && (
                <div className="tour-stop-builder-fields">
                  <label>
                    Point name
                    <input
                      value={poiTitle}
                      maxLength={200}
                      placeholder="For example, Innovation mural"
                      onChange={(event) => {
                        setPoiTitle(event.target.value);
                        setTitle(event.target.value);
                      }}
                    />
                  </label>
                  <label>
                    Point category
                    <select
                      value={poiCategory}
                      onChange={(event) => {
                        setPoiCategory(event.target.value);
                        if (!styleChosen)
                          setStyle(
                            recommendTourPresentation(event.target.value),
                          );
                      }}
                    >
                      {poiCategories.map((category) => (
                        <option key={category}>{category}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Point floor
                    <select
                      value={poiFloorId}
                      onChange={(event) => setPoiFloorId(event.target.value)}
                    >
                      <option value="">Choose a published floor</option>
                      {floors.map((floor) => (
                        <option key={floor.id} value={floor.id}>
                          {String(floor.name || floor.id)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="tour-stop-builder-wide">
                    Point description
                    <textarea
                      rows={3}
                      value={poiDescription}
                      maxLength={8000}
                      placeholder="Describe the subject you want to show."
                      onChange={(event) =>
                        setPoiDescription(event.target.value)
                      }
                    />
                  </label>
                  <p className="tour-stop-builder-note tour-stop-builder-wide">
                    Save and capture the view in the current Matterport viewer.
                    This point stays separate from rooms, equipment, and
                    availability counts.
                  </p>
                </div>
              )}
            </div>
          )}
          {(source !== "custom_poi" || relevantChoices.length > 0 || bulk) && (
            <>
              <div className="tour-stop-builder-filters">
                <label className="tour-stop-builder-search">
                  <span>
                    <Search size={15} /> Search{" "}
                    {source === "existing_space" && !bulk
                      ? "rooms"
                      : "locations"}
                  </span>
                  <input
                    type="search"
                    value={search}
                    placeholder="Room number or approved name"
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <label>
                  Floor
                  <select
                    value={floorFilter}
                    onChange={(event) => setFloorFilter(event.target.value)}
                  >
                    <option value="">All published floors</option>
                    {floors.map((floor) => (
                      <option key={floor.id} value={floor.id}>
                        {String(floor.name || floor.id)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Category
                  <select
                    value={categoryFilter}
                    onChange={(event) => setCategoryFilter(event.target.value)}
                  >
                    <option value="">All categories</option>
                    {categories.map((category) => (
                      <option key={category}>{category}</option>
                    ))}
                  </select>
                </label>
              </div>
              {bulk && (
                <p className="tour-stop-builder-count" role="status">
                  {selected.length} locations selected
                </p>
              )}
              {source === "existing_equipment" && !bulk && (
                <p className="tour-stop-builder-note">
                  Choose Equipment Showcase in the next step to combine several
                  items. A marker alone is not a viewing position.
                </p>
              )}
              <div
                className="tour-stop-builder-catalog"
                aria-label="Published location choices"
              >
                {[...grouped].map(([group, groupChoices]) => (
                  <fieldset key={group}>
                    <legend>{group}</legend>
                    {groupChoices.map((choice) => (
                      <label
                        key={choice.key}
                        className={
                          "tour-stop-builder-location" +
                          (selectedKeys.includes(choice.key) ? " selected" : "")
                        }
                      >
                        <input
                          type={
                            bulk || source === "existing_equipment"
                              ? "checkbox"
                              : "radio"
                          }
                          name="tour-location"
                          checked={selectedKeys.includes(choice.key)}
                          onChange={() => selectChoice(choice)}
                        />
                        <span>
                          <strong>
                            {choice.roomNumber &&
                            !choice.title.includes(choice.roomNumber)
                              ? choice.roomNumber + " · "
                              : ""}
                            {choice.title}
                          </strong>
                          <small>
                            {[choice.roomType, choice.occupancy]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                          <small
                            className={
                              choice.warning ||
                              (!choice.viewpoint && !choice.points?.length)
                                ? "tour-stop-builder-warning"
                                : ""
                            }
                          >
                            {choice.warning ||
                              (choice.viewpoint || choice.points?.length
                                ? "Saved viewing position available"
                                : "Viewing position needed — capture after saving")}
                          </small>
                        </span>
                        {(choice.viewpoint?.thumbnailDataUrl ||
                          choice.points?.[0]?.viewpoint.thumbnailDataUrl) && (
                          <img
                            alt={"Saved view of " + choice.title}
                            src={
                              choice.viewpoint?.thumbnailDataUrl ||
                              choice.points?.[0]?.viewpoint.thumbnailDataUrl
                            }
                          />
                        )}
                      </label>
                    ))}
                  </fieldset>
                ))}
                {filtered.length === 0 && (
                  <p className="tour-stop-builder-note">
                    {search || categoryFilter || floorFilter
                      ? "No published locations match these filters."
                      : source === "custom_poi" && !bulk
                        ? "No reusable custom points yet. Add your first point above."
                        : "No published locations are available for this scan. Publish the intended inventory location first, or add a Custom Point of Interest."}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {step === 2 && (
        <div className="tour-stop-builder-body">
          <div className="tour-stop-builder-step-intro">
            <h4>Choose how to show this location</h4>
            <p>
              {bulk
                ? "Each selected record has a recommended style. You can change it later."
                : "Choose a presentation; your existing captured views are preserved."}
            </p>
            {bulk && (
              <label className="tour-stop-builder-check">
                <input
                  type="checkbox"
                  checked={bulkStyleOverride}
                  onChange={(event) =>
                    setBulkStyleOverride(event.target.checked)
                  }
                />
                Use one presentation style for all selected locations
              </label>
            )}
          </div>
          {bulk && !bulkStyleOverride ? (
            <ul className="tour-stop-builder-bulk-summary">
              {selected.map((choice) => (
                <li key={choice.key}>
                  <strong>{choice.title}</strong>
                  <span>
                    {
                      TOUR_PRESENTATIONS.find(
                        (item) => item.id === recommendTourPresentation(choice),
                      )?.title
                    }
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <div
                className="tour-stop-builder-presentations"
                role="group"
                aria-label="Presentation Style"
              >
                {TOUR_PRESENTATIONS.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={style === item.id}
                    onClick={() => {
                      setStyle(item.id);
                      setStyleChosen(true);
                      setReviewed(false);
                    }}
                  >
                    <span className="tour-stop-builder-card-heading">
                      <strong>{item.title}</strong>
                      {item.id === recommended && <small>Recommended</small>}
                    </span>
                    <span>{item.description}</span>
                    <small>{item.viewpoints}</small>
                    <small>{item.useCases}</small>
                  </button>
                ))}
              </div>
              {(style === "room_360" || style === "panoramic_reveal") && (
                <fieldset className="tour-stop-builder-fields tour-stop-builder-motion">
                  <legend>
                    {style === "room_360"
                      ? "Room rotation"
                      : "Panoramic reveal"}
                  </legend>
                  <label>
                    Rotation direction
                    <select
                      value={direction}
                      onChange={(event) => {
                        setDirection(Number(event.target.value) as 1 | -1);
                        changeMotion();
                      }}
                    >
                      <option value={1}>Clockwise</option>
                      <option value={-1}>Anticlockwise</option>
                    </select>
                  </label>
                  {style === "room_360" ? (
                    <label>
                      Rotation speed
                      <input
                        type="range"
                        min={2}
                        max={12}
                        step={1}
                        value={speed}
                        onChange={(event) => {
                          setSpeed(Number(event.target.value));
                          changeMotion();
                        }}
                      />
                      <small>
                        {speed}° per second · one turn in{" "}
                        {Math.round(360 / speed)} seconds
                      </small>
                    </label>
                  ) : (
                    <>
                      <label>
                        Reveal angle (degrees)
                        <input
                          type="number"
                          min={1}
                          max={360}
                          value={angle}
                          onChange={(event) => {
                            setAngle(
                              Math.max(
                                1,
                                Math.min(360, Number(event.target.value) || 1),
                              ),
                            );
                            changeMotion();
                          }}
                        />
                      </label>
                      <label>
                        Reveal duration (seconds)
                        <input
                          type="number"
                          min={1}
                          max={240}
                          value={rotationSeconds}
                          onChange={(event) => {
                            setRotationSeconds(
                              Math.max(
                                1,
                                Math.min(240, Number(event.target.value) || 1),
                              ),
                            );
                            changeMotion();
                          }}
                        />
                      </label>
                      <label>
                        Final hold (seconds)
                        <input
                          type="number"
                          min={0}
                          max={300}
                          value={holdSeconds}
                          onChange={(event) => {
                            setHoldSeconds(
                              Math.max(
                                0,
                                Math.min(300, Number(event.target.value) || 0),
                              ),
                            );
                            changeMotion();
                          }}
                        />
                      </label>
                    </>
                  )}
                  <p className="tour-stop-builder-note tour-stop-builder-wide">
                    {style === "room_360"
                      ? "One continuous turn shows the surroundings visible from this viewpoint. It may not show every part of the room. Reduced motion keeps the view still."
                      : "The camera turns once and holds its final view. Reduced motion keeps the captured view still."}
                  </p>
                </fieldset>
              )}
              {style === "static_focus" &&
                source === "existing_equipment" &&
                selected.length > 1 && (
                  <p className="tour-stop-builder-note">
                    Static Focus plays only the first saved view. Choose
                    Equipment Showcase to visit each selected equipment item.
                  </p>
                )}
              {style === "equipment_showcase" &&
                source === "existing_equipment" &&
                !bulk && (
                  <p className="tour-stop-builder-note">
                    To combine more equipment, go back to Select Location and
                    select the items in viewing order. Each item needs a
                    suitable viewing position.
                  </p>
                )}
              {[
                "sequential_walkthrough",
                "multi_point_storytelling",
                "cinematic_combination",
                "custom_sequence",
              ].includes(style) && (
                <p className="tour-stop-builder-note">
                  After saving, use Edit Camera Sequence to capture, order, and
                  review additional views. Different subjects can share one
                  panorama with different camera directions.
                </p>
              )}
            </>
          )}
        </div>
      )}
      {step === 3 && (
        <div className="tour-stop-builder-body">
          <div className="tour-stop-builder-review-grid">
            <section
              className="tour-stop-builder-summary"
              aria-label="Stop review summary"
            >
              <h4>
                {bulk
                  ? selected.length + " selected locations"
                  : title || poiTitle || selectedChoice?.title}
              </h4>
              <dl>
                <div>
                  <dt>Location</dt>
                  <dd>
                    {bulk
                      ? "Published spaces and equipment"
                      : sourceNames[source]}
                  </dd>
                </div>
                <div>
                  <dt>Presentation</dt>
                  <dd>
                    {bulk && !bulkStyleOverride
                      ? "Recommended for each location"
                      : presentation.title}
                  </dd>
                </div>
                <div>
                  <dt>Saved views</dt>
                  <dd>{pointCount || "Capture needed"}</dd>
                </div>
                <div>
                  <dt>Narration duration</dt>
                  <dd>
                    {existingAudio?.durationMs
                      ? seconds(existingAudio.durationMs)
                      : "Available after narration is prepared"}
                  </dd>
                </div>
                <div>
                  <dt>Review</dt>
                  <dd>
                    {reviewed && pointCount
                      ? "Viewing position confirmed for this stop"
                      : "Draft · review required"}
                  </dd>
                </div>
              </dl>
              <div
                className="tour-stop-builder-storyboard"
                aria-label="Configured presentation storyboard"
              >
                {bulk ? (
                  <span>Review each generated stop in its editor.</span>
                ) : (
                  summaryActions.map((action, index) => (
                    <span key={action.id} className="tour-stop-builder-action">
                      {index > 0 && <ArrowRight size={14} />}
                      <span>{actionDescription(action)}</span>
                    </span>
                  ))
                )}
                {!bulk && summaryActions.length === 0 && (
                  <p className="tour-stop-builder-note">
                    Capture a view to create this stop's camera storyboard.
                  </p>
                )}
              </div>
              {!bulk && summarySequence.points.length > 0 && (
                <ul
                  className="tour-stop-builder-views"
                  aria-label="Saved viewpoints"
                >
                  {summarySequence.points.map((point) => (
                    <li key={point.id}>
                      {point.viewpoint.thumbnailDataUrl && (
                        <img
                          src={point.viewpoint.thumbnailDataUrl}
                          alt={"Saved view of " + point.name}
                        />
                      )}
                      <span>{point.name}</span>
                    </li>
                  ))}
                </ul>
              )}
              {!bulk && (
                <p className="tour-stop-builder-note">
                  The stop ends after its required camera actions, holds, and
                  narration finish.
                </p>
              )}
              {missing.length > 0 && (
                <p className="tour-stop-builder-warning">
                  {missing.length} selected{" "}
                  {missing.length === 1 ? "location needs" : "locations need"} a
                  viewing position. Save the draft, then capture and review each
                  missing view.
                </p>
              )}
              {isNewPoi && (
                <p className="tour-stop-builder-note">
                  Save and Capture opens the existing viewer. Face the subject,
                  capture its view, and add more views in Camera Sequence if
                  needed.
                </p>
              )}
              {pointCount > 0 && (
                <label className="tour-stop-builder-check">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(event) => setReviewed(event.target.checked)}
                  />
                  {bulk
                    ? "I checked that each saved viewing position shows its subject, and room-showcase views are inside the room."
                    : style === "room_360"
                      ? "I checked that the saved view is inside the room and suitable for this showcase."
                      : "I checked that the saved viewing positions and directions show the intended subjects."}
                </label>
              )}
            </section>
            {!bulk && (
              <section
                className="tour-stop-builder-narration"
                aria-label="Stop narration"
              >
                <label>
                  Tour stop title
                  <input
                    value={title}
                    maxLength={200}
                    onChange={(event) => {
                      setTitle(event.target.value);
                      setEditedTitle(true);
                    }}
                  />
                </label>
                <label>
                  Description
                  <textarea
                    rows={7}
                    value={scripts[language] || ""}
                    maxLength={2400}
                    onChange={(event) => {
                      setScripts({
                        ...scripts,
                        [language]: event.target.value,
                      });
                      setEditedScripts({ ...editedScripts, [language]: true });
                    }}
                  />
                </label>
                <p className="tour-stop-builder-note">
                  English female audio and captions are generated automatically
                  after this stop is saved. Listen and approve them in
                  Narration.
                </p>
                {source === "existing_equipment" &&
                  selected.length > 1 &&
                  style !== "static_focus" && (
                    <p className="tour-stop-builder-note">
                      This showcase uses one continuous narration. Review each
                      subject's language and voice cue in Camera Sequence so its
                      view matches the relevant narration.
                    </p>
                  )}
                {equipmentWithoutDescription.length > 0 && (
                  <p className="tour-stop-builder-warning">
                    No approved inventory description for{" "}
                    {equipmentWithoutDescription
                      .map((choice) => choice.title)
                      .join(", ")}
                    . Review and add suitable narration for these items.
                  </p>
                )}
              </section>
            )}
          </div>
          {bulk && (
            <ul className="tour-stop-builder-bulk-summary">
              {selected.map((choice) => (
                <li key={choice.key}>
                  <strong>{choice.title}</strong>
                  <span>
                    {choice.warning ||
                      (choice.viewpoint || choice.points?.length
                        ? "Saved view available · confirm suitability"
                        : "Capture needed")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <footer className="tour-stop-builder-footer">
        <div>
          {step > 1 && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setStep(step - 1);
                setError("");
              }}
              disabled={saving}
            >
              <ArrowLeft size={16} />
              Back
            </button>
          )}
          {step === 1 && (
            <button
              type="button"
              className="button secondary"
              onClick={onClose}
            >
              Cancel
            </button>
          )}
        </div>
        <div className="tour-stop-builder-footer-actions">
          {step < 3 ? (
            <button
              type="button"
              className="button primary"
              disabled={!canContinue || saving}
              onClick={nextStep}
            >
              Continue
              <ArrowRight size={16} />
            </button>
          ) : (
            <>
              <button
                type="button"
                className="button secondary"
                onClick={() => save("preview")}
                disabled={saving || !canContinue}
              >
                <Play size={15} />
                Preview Current Stop
              </button>
              {!bulk && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => save("sequence")}
                  disabled={saving || !canContinue}
                >
                  Edit Camera Sequence
                </button>
              )}
              {!bulk && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => save("capture")}
                  disabled={saving || !canContinue}
                >
                  <MapPin size={15} />
                  {pointCount
                    ? "Capture tour-specific view"
                    : "Save and Capture"}
                </button>
              )}
              <button
                type="button"
                className="button secondary"
                onClick={() => save("next")}
                disabled={saving || !canContinue}
              >
                Save and Add Next Stop
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => save("save")}
                disabled={saving || !canContinue}
              >
                <Check size={16} />
                {bulk ? "Add selected draft stops" : "Save Stop"}
              </button>
            </>
          )}
        </div>
      </footer>
    </section>
  );
}
