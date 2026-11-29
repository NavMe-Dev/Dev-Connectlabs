import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  MapPin,
  Pencil,
  Play,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import {
  DRAFT_TOUR_STOPS,
  QUICK_TOUR_IDS,
  buildDraftNarratedTour,
  orderedDraftTourStops,
  isCanonicalDraftItinerary,
} from "../lib/draft-tour-content";
import {
  backupGuidedTourDraft,
  type CapturedTourViewpoint,
  type GuidedTourDraft,
  type DraftStopEdit,
} from "../lib/guided-tour-draft";
import { TOUR_LANGUAGES, type TourLanguage } from "../lib/narrated-tour";
import { roomViewpoint } from "../lib/room-navigation";
import type { Data } from "../lib/data";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";
import { GuidedTourDeletedBin } from "./GuidedTourDeletedBin";
import { GuidedTourStopBuilder } from "./GuidedTourStopBuilder";
import { GuidedTourMigration, downloadTourText } from "./GuidedTourMigration";
import { GuidedTourHome } from "./GuidedTourHome";
import { GuidedTourPublishing } from "./GuidedTourPublishing";
import { NarrationApprovalPanel } from "./NarrationApprovalPanel";
import { GuidedTourAutomatedNarration } from "./GuidedTourAutomatedNarration";
import { useGuidedTourStore } from "../lib/use-guided-tour-store";
import { getGuidedTourStore } from "../lib/guided-tour-store";
import { client } from "../lib/client";
import { hydrateGuidedTourDocument } from "../lib/guided-tour-document";
import { canonicalTourJson } from "../lib/guided-tour-rpc";
import { guidedTourGeneration } from "../lib/guided-tour-generation";
import {
  materializeGuidedTourDraft,
  evaluateGuidedTourReadiness,
} from "../lib/guided-tour-readiness";
import {
  listGuidedTourMedia,
  guidedTourScriptHash,
  guidedTourAssetBlockers,
  type GuidedTourMediaAsset,
} from "../lib/guided-tour-media";
import {
  resolveTourLocation,
  presentationForCameraSequence,
  syncDraftPointOfInterest,
} from "../lib/guided-tour-locations";
import {
  clearDraftTourInsights,
  readDraftTourInsights,
} from "../lib/guided-tour-insights";
import {
  CameraSequenceEditor,
  type CameraPreviewScope,
} from "./CameraSequenceEditor";
import {
  createCameraSequence,
  compileCameraSequence,
  hasAdvancedCameraSequence,
  isDraftCameraSequence,
  invalidateCameraCueTimings,
} from "../lib/guided-camera-sequence";
import {
  trashDraftStop,
  restoreDraftStop,
  permanentlyDeleteDraftStop,
  trashDraftTour,
  restoreDraftTour,
  permanentlyDeleteDraftTour,
} from "../lib/guided-tour-bin";
import "./NarratedTourManager.css";
const editorTabs = [
  "Quick setup",
  "Overview",
  "Viewpoints",
  "Camera Sequence",
  "Narration",
  "Review",
] as const;
type EditorTab = (typeof editorTabs)[number];
type StopFilter =
  | "All Stops"
  | "Ready"
  | "Pending Location"
  | "Missing Audio"
  | "Review Required";
const stopFilters: StopFilter[] = [
  "All Stops",
  "Ready",
  "Pending Location",
  "Missing Audio",
  "Review Required",
];
const safeThumbnail = (value: string | undefined) =>
  value &&
  value.length < 70_000 &&
  /^data:image\/(?:png|jpeg|webp);base64,/i.test(value)
    ? value
    : undefined;

export function NarratedTourManager({
  data,
  scan,
  userId,
  initialStopId,
  initialTab,
  tourId,
  onSelectTour,
  onClose,
  onPreview,
  onPreviewStop,
  onCapture,
  onCaptureSequencePoint,
}: {
  data: Data;
  scan: Row;
  userId: string;
  initialStopId?: string;
  initialTab?: "Camera Sequence";
  tourId?: string;
  onSelectTour?: (id: string) => void;
  onClose: () => void;
  onPreview: () => void;
  onPreviewStop: (stopId: string, scope?: CameraPreviewScope) => void;
  onCaptureSequencePoint: (
    stopId: string,
    title: string,
    floorId: string,
    pointId?: string,
  ) => void;
  onCapture: (
    stopId: string,
    title: string,
    floorId: string,
    target?: "opposite",
    quick?: boolean,
  ) => void;
}) {
  const { state: sync, store } = useGuidedTourStore({
    userId,
    scanId: String(scan.id),
    modelId: String(scan.model_id),
    tourId,
  });
  const activeNarrationTour = useRef(sync.snapshot?.tour_id);
  activeNarrationTour.current = sync.snapshot?.tour_id;
  const emptyDraft = (): GuidedTourDraft => ({
    itinerary: "custom",
    playbackMode: "browser-speech",
    order: [],
    stops: {},
    customStops: {},
    removedStopIds: DRAFT_TOUR_STOPS.map((stop) => stop.id),
    updatedAt: "",
  });
  const [draft, setDraft] = useState<GuidedTourDraft>(emptyDraft);
  const browserSpeech = draft.playbackMode !== "recorded";
  const [mediaAssets, setMediaAssets] = useState<GuidedTourMediaAsset[]>([]);
  const [screen, setScreen] = useState<"home" | "builder">(
    initialStopId ? "builder" : "home",
  );
  const [showBackupRecovery, setShowBackupRecovery] = useState(false);
  const [showPublishPanel, setShowPublishPanel] = useState(false);
  const [pendingPreviewTourId, setPendingPreviewTourId] = useState("");
  useEffect(() => {
    if (
      pendingPreviewTourId &&
      sync.snapshot?.tour_id === pendingPreviewTourId &&
      sync.document &&
      !sync.dirty
    ) {
      setPendingPreviewTourId("");
      onPreview();
    }
  }, [
    pendingPreviewTourId,
    sync.snapshot?.tour_id,
    sync.document,
    sync.dirty,
    onPreview,
  ]);
  useEffect(() => {
    setDraft(
      sync.document
        ? {
            ...hydrateGuidedTourDocument(sync.document),
            playbackMode: sync.document.draft.playbackMode || "browser-speech",
          }
        : emptyDraft(),
    );
    setDirty(sync.dirty);
  }, [sync.document, sync.dirty]);
  useEffect(() => {
    let current = true;
    const id = sync.snapshot?.tour_id;
    if (!id) {
      setMediaAssets([]);
      return;
    }
    void listGuidedTourMedia(id)
      .then((assets) => {
        if (current) setMediaAssets(assets);
      })
      .catch(() => {
        if (current) setMediaAssets([]);
      });
    return () => {
      current = false;
    };
  }, [sync.snapshot?.tour_id, sync.snapshot?.revision]);
  const [selectedId, setSelectedId] = useState(
    initialStopId || DRAFT_TOUR_STOPS[0].id,
  );
  const [language, setLanguage] = useState<TourLanguage>("en-US");
  const [floorId, setFloorId] = useState("");
  const [quickFloorId, setQuickFloorId] = useState("");
  const [showCapture, setShowCapture] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState("");
  const [pendingTourDelete, setPendingTourDelete] = useState(false);
  const [showDeletedBin, setShowDeletedBin] = useState(false);
  const [builder, setBuilder] = useState<{
    mode: "single" | "bulk";
    stopId?: string;
    nonce: number;
  } | null>(null);
  const [insightRevision, setInsightRevision] = useState(0);
  const [showInsights, setShowInsights] = useState(false);
  const analyticsScope = {
    userId,
    scanId: String(scan.id),
    modelId: String(scan.model_id),
  };
  const insights = useMemo(
    () =>
      readDraftTourInsights({
        userId,
        scanId: String(scan.id),
        modelId: String(scan.model_id),
      }),
    [userId, scan.id, scan.model_id, insightRevision],
  );
  const presentationInsights = Object.values(insights.stops).reduce<
    Record<string, { viewed: number; completed: number }>
  >((groups, stop) => {
    const type = stop.presentation || "single_view";
    const group = groups[type] || { viewed: 0, completed: 0 };
    groups[type] = {
      viewed: group.viewed + stop.arrivals,
      completed: group.completed + stop.completed,
    };
    return groups;
  }, {});
  useEffect(() => {
    const refresh = () => setInsightRevision((value) => value + 1);
    window.addEventListener(
      "connectlabs:guided-tour-preview-insights",
      refresh,
    );
    return () =>
      window.removeEventListener(
        "connectlabs:guided-tour-preview-insights",
        refresh,
      );
  }, []);
  const [dirty, setDirty] = useState(false);
  const [activeTab, setActiveTab] = useState<EditorTab>(
    initialTab || "Quick setup",
  );
  const [backupError, setBackupError] = useState("");
  useEffect(() => {
    try {
      backupGuidedTourDraft(userId, String(scan.id), String(scan.model_id));
      setBackupError("");
    } catch {
      setBackupError(
        "The draft backup could not be saved. Free some browser storage before changing the camera sequence.",
      );
    }
  }, [userId, scan.id, scan.model_id]);
  const legacyBackupBlocked = Boolean(backupError && !sync.document);
  const [stopFilter, setStopFilter] = useState<StopFilter>("All Stops");
  const [storyboardHidden, setStoryboardHidden] = useState(false);
  const [editorHidden, setEditorHidden] = useState(false);
  const [storyboardWidth, setStoryboardWidth] = useState(330);
  const [editorWidth, setEditorWidth] = useState(400);
  const [message, setMessage] = useState("");
  const orderedStops = orderedDraftTourStops(draft);
  const canonical = isCanonicalDraftItinerary(draft);
  const canReorder = !canonical || Boolean(draft.locationStopIds?.length);
  const tourInactive = Boolean(draft.tourState) || !sync.document;
  const syncServiceUnavailable =
    sync.status === "error" &&
    /schema cache|could not find the function|function .* does not exist/i.test(
      sync.error || "",
    );
  const deletedCount =
    Object.keys(draft.deletedStops ?? {}).length +
    (draft.tourState === "deleted" ? 1 : 0);
  const order = orderedStops.map((stop) => stop.id);
  const activeId = order.includes(selectedId) ? selectedId : order[0] || "";
  const selected = orderedStops.find((stop) => stop.id === activeId);
  const edit = draft.stops[activeId] || {};
  const advancedSequence = hasAdvancedCameraSequence(edit.cameraSequence);
  const confirmedSequencePoints = isDraftCameraSequence(edit.cameraSequence)
    ? edit.cameraSequence.points.filter((point) => point.reviewed).length
    : 0;
  const rooms = useMemo(
    () =>
      data.spaces.filter(
        (room) =>
          room.building_id === scan.building_id &&
          room.public_published === true &&
          data.floors.some(
            (floor) =>
              floor.id === room.floor_id && floor.public_published === true,
          ) &&
          data.scan_floors.some(
            (link) =>
              link.scan_id === scan.id && link.floor_id === room.floor_id,
          ) &&
          !room.archived_at &&
          roomViewpoint(data, scan, String(room.id)),
      ),
    [data, scan],
  );
  const floors = data.floors.filter(
    (floor) =>
      floor.building_id === scan.building_id &&
      floor.public_published === true &&
      data.scan_floors.some(
        (link) => link.scan_id === scan.id && link.floor_id === floor.id,
      ),
  );
  const selectedRoom = rooms.find((room) => room.id === edit.roomId);
  const roomPose =
    selectedRoom && roomViewpoint(data, scan, String(selectedRoom.id));
  const sequenceBaseViewpoint: CapturedTourViewpoint | undefined =
    edit.viewpoint ||
    edit.cameraSequence?.points[0]?.viewpoint ||
    (roomPose
      ? {
          buildingId: String(scan.building_id),
          scanId: String(scan.id),
          modelId: String(scan.model_id),
          floorId: String(selectedRoom!.floor_id),
          sweepId: String(roomPose.sweep_id),
          rotationX: Number(roomPose.rotation_x),
          rotationY: Number(roomPose.rotation_y),
          positionX: Number(roomPose.position_x),
          positionY: Number(roomPose.position_y),
          positionZ: Number(roomPose.position_z),
        }
      : undefined);
  const locationMapped = Boolean(
    edit.viewpoint || selectedRoom || edit.cameraSequence?.points.length,
  );
  const locationResolution = edit.locationSource
    ? resolveTourLocation(
        data,
        scan,
        edit.locationSource,
        draft.pointsOfInterest,
      )
    : undefined;
  const missingEquipmentViews =
    edit.locationSource?.type === "existing_equipment" &&
    (edit.locationSource.equipmentIds?.length || 0) > 1 &&
    !locationResolution?.error
      ? (edit.locationSource.equipmentIds || [])
          .filter(
            (id) =>
              !edit.cameraSequence?.points.some(
                (point) => point.id === `equipment:${id}`,
              ),
          )
          .map((id) => data.equipment.find((item) => item.id === id))
          .filter((item): item is Row => Boolean(item))
      : [];
  const readiness = evaluateGuidedTourReadiness({
    data,
    scan,
    draft,
    assets: mediaAssets,
    serverConfigured: Boolean(sync.snapshot?.tour_id),
  });
  const fullPreview = {
    tour: readiness.tour,
    missing: readiness.stops
      .filter((stop) => !stop.previewReady)
      .map((stop) => stop.title),
  };
  const mappedCount = readiness.counts.locationReady;
  const selectedPreview = fullPreview.tour.stops.find(
    (stop) => stop.id === `draft:${activeId}`,
  );
  const englishNarration =
    edit.scripts?.["en-US"] ?? selected?.scripts["en-US"] ?? "";
  const englishFemaleAsset = mediaAssets.find(
    (asset) =>
      asset.stop_id === activeId &&
      asset.language === "en-US" &&
      asset.voice === "female" &&
      asset.script_hash === guidedTourScriptHash(englishNarration),
  );
  const englishFemaleReady = Boolean(
    englishFemaleAsset &&
    !guidedTourAssetBlockers(
      englishFemaleAsset,
      englishNarration,
      selectedPreview?.tracks["en-US"],
    ).length,
  );
  const englishFemaleRecordingValid = Boolean(
    englishFemaleAsset &&
    guidedTourAssetBlockers(englishFemaleAsset, englishNarration).every(
      (blocker) =>
        blocker ===
        "An authorized administrator must review and approve this revision.",
    ),
  );
  const queuedNarration = useRef(new Set<string>());
  const narrationRequests = useRef(new Map<string, string>());
  const narrationSources = useRef(new Map<string, string>());
  useEffect(() => {
    const tourId = sync.snapshot?.tour_id;
    if (
      sync.document?.draft.playbackMode !== "recorded" ||
      !tourId ||
      sync.status !== "saved" ||
      sync.dirty
    )
      return;
    let current = true;
    let busy = false;
    const queueSavedDescriptions = async () => {
      if (!current || busy) return;
      const state = store.getState();
      if (
        state.dirty ||
        state.status !== "saved" ||
        state.snapshot?.tour_id !== tourId ||
        !state.snapshot.document
      )
        return;
      busy = true;
      try {
        const status = await guidedTourGeneration.status(tourId);
        if (!status.enabled || !current) return;
        for (const stop of state.snapshot.document.resolved_stops) {
          const latest = store.getState();
          if (
            !current ||
            latest.dirty ||
            latest.status !== "saved" ||
            latest.snapshot?.revision !== state.snapshot.revision
          )
            return;
          const script = stop.tracks["en-US"]?.narration || "";
          if (!script.trim() || script.length > 2400) continue;
          const hash = guidedTourScriptHash(script);
          const key = `${tourId}:${stop.id}:${hash}`;
          const sourceKey = `${tourId}:${stop.id}`;
          if (narrationSources.current.get(sourceKey) !== hash) {
            narrationSources.current.set(sourceKey, hash);
            queuedNarration.current.delete(key);
          }
          if (queuedNarration.current.has(key)) continue;
          // Stable identifiers also deduplicate an accepted request whose HTTP
          // response was lost. The server independently verifies saved content.
          const requestId =
            narrationRequests.current.get(key) || crypto.randomUUID();
          narrationRequests.current.set(key, requestId);
          try {
            await guidedTourGeneration.generate({
              tourId,
              stopId: stop.id,
              script,
              language: "en-US",
              voice: "female",
              requestId,
            });
            queuedNarration.current.add(key);
            narrationRequests.current.delete(key);
          } catch {
            // Retain this stop's request ID for a safe retry, while allowing
            // independently saved descriptions at other stops to proceed.
          }
        }
      } catch {
        // Description persistence is independent of worker connectivity. The
        // durable queue and this reconnect loop resume without another edit.
      } finally {
        busy = false;
      }
    };
    void queueSavedDescriptions();
    const timer = window.setInterval(
      () => void queueSavedDescriptions(),
      15_000,
    );
    window.addEventListener("online", queueSavedDescriptions);
    return () => {
      current = false;
      window.clearInterval(timer);
      window.removeEventListener("online", queueSavedDescriptions);
    };
  }, [
    store,
    sync.snapshot?.tour_id,
    sync.snapshot?.revision,
    sync.status,
    sync.dirty,
  ]);
  const playableCount = fullPreview.tour.stops.length;
  const readyAudioCount = readiness.counts.audioReady;
  const quickPreview = fullPreview;
  const quickMappedCount = mappedCount;
  const nextPendingStop = quickPreview.tour.stops.find(
    (stop) =>
      stop.locationStatus !== "verified" &&
      !hasAdvancedCameraSequence(
        draft.stops[stop.id.replace(/^draft:/, "")]?.cameraSequence,
      ),
  );
  const nextPendingId = nextPendingStop?.id.replace(/^draft:/, "");
  const nextPendingEdit = nextPendingId
    ? draft.stops[nextPendingId]
    : undefined;
  const nextPendingRoom = rooms.find(
    (room) => room.id === nextPendingEdit?.roomId,
  );
  const quickFloor =
    [
      quickFloorId,
      nextPendingEdit?.viewpoint?.floorId,
      nextPendingRoom?.floor_id,
    ]
      .map((id) => floors.find((floor) => floor.id === id))
      .find((floor) => floor !== undefined) ||
    (floors.length === 1 ? floors[0] : undefined);
  const nextPendingTitle = nextPendingId
    ? draft.stops[nextPendingId]?.titles?.["en-US"] ||
      orderedStops.find((stop) => stop.id === nextPendingId)?.title
    : "";

  function stage(next: GuidedTourDraft) {
    if (!sync.document) return;
    let prepared = { ...next, updatedAt: new Date().toISOString() };
    for (const id of Object.keys(prepared.stops))
      prepared = syncDraftPointOfInterest(prepared, id);
    setDraft(prepared);
    setDirty(true);
    store.stage(materializeGuidedTourDraft(data, scan, prepared, mediaAssets));
    setMessage("Unsaved changes. Shared autosave is pending.");
  }
  async function persist(
    next: GuidedTourDraft,
    confirmation = "Saved to server. Draft changes are separate from the published tour.",
  ) {
    try {
      let prepared = { ...next, updatedAt: new Date().toISOString() };
      for (const id of Object.keys(prepared.stops))
        prepared = syncDraftPointOfInterest(prepared, id);
      const saved = await store.save(
        materializeGuidedTourDraft(data, scan, prepared, mediaAssets),
      );
      const current = store.getState();
      if (current.document && !current.dirty) {
        setDraft(hydrateGuidedTourDocument(current.document));
        setDirty(false);
        setMessage(confirmation);
      } else {
        setDraft(
          current.document
            ? hydrateGuidedTourDocument(current.document)
            : prepared,
        );
        setDirty(Boolean(current.dirty));
        setMessage("The save completed while newer edits remain pending.");
      }
      return true;
    } catch {
      setMessage(
        "The server save was not confirmed. Your changes are retained for retry or conflict review.",
      );
      return false;
    }
  }
  async function close() {
    if (
      dirty &&
      !(await persist(draft)) &&
      !window.confirm(
        "The server save is not confirmed. Close while keeping your unsaved recovery copy?",
      )
    )
      return;
    onClose();
  }
  function downloadDraft() {
    const payload = {
      format: "connectlabs-guided-tour-draft",
      version: 1,
      scanId: String(scan.id),
      modelId: String(scan.model_id),
      exportedAt: new Date().toISOString(),
      draft,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `connectlabs-guided-tour-${String(scan.id)}-${Date.now()}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("The current shared draft was exported for recovery.");
  }
  function downloadSequenceBackup() {
    try {
      const key = backupGuidedTourDraft(
        userId,
        String(scan.id),
        String(scan.model_id),
      );
      const raw = key && localStorage.getItem(key);
      if (!raw) {
        setMessage(
          "There was no earlier saved draft to back up. Export draft keeps a copy of the current tour.",
        );
        return;
      }
      const payload = {
        format: "connectlabs-guided-tour-draft",
        version: 1,
        scanId: String(scan.id),
        modelId: String(scan.model_id),
        exportedAt: new Date().toISOString(),
        draft: JSON.parse(raw),
      };
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(payload, null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `connectlabs-before-camera-sequence-${String(scan.id)}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        "The original draft backup was downloaded. Import draft can restore it to this scan.",
      );
    } catch {
      setMessage(
        "The draft backup could not be downloaded. Check browser storage.",
      );
    }
  }
  function retrySequenceBackup() {
    try {
      backupGuidedTourDraft(userId, String(scan.id), String(scan.model_id));
      setBackupError("");
    } catch {
      setBackupError(
        "The draft backup could not be saved. Free some browser storage and retry.",
      );
    }
  }
  function updateStop(patch: Partial<DraftStopEdit>) {
    stage({
      ...draft,
      stops: { ...draft.stops, [activeId]: { ...edit, ...patch } },
    });
  }
  function beginCapture() {
    if (!selected) return;
    if (advancedSequence) {
      setActiveTab("Camera Sequence");
      setMessage(
        "Custom camera sequence configured. Edit the existing storytelling points or confirm their location.",
      );
      return;
    }
    const resolvedFloor = String(
      selectedRoom?.floor_id ||
        edit.viewpoint?.floorId ||
        locationResolution?.choice?.floorId ||
        floorId ||
        "",
    );
    if (!resolvedFloor) {
      setActiveTab("Viewpoints");
      setMessage("Choose a published floor before capturing this viewpoint.");
      return;
    }
    if (dirty) {
      setMessage("Save changes before capturing a viewpoint.");
      return;
    }
    onCapture(
      activeId,
      edit.titles?.["en-US"] || selected.title,
      resolvedFloor,
    );
  }
  async function beginQuickSetup() {
    if (!nextPendingId || !quickFloor || tourInactive) return;
    if (hasAdvancedCameraSequence(draft.stops[nextPendingId]?.cameraSequence)) {
      setSelectedId(nextPendingId);
      setActiveTab("Camera Sequence");
      setMessage(
        "Custom camera sequence configured. Confirm its existing storytelling points.",
      );
      return;
    }
    if (dirty && !(await persist(draft))) return;
    onCapture(
      nextPendingId,
      nextPendingTitle || "Tour stop",
      String(quickFloor.id),
      undefined,
      true,
    );
  }
  async function confirmAdvancedLocation() {
    if (!isDraftCameraSequence(edit.cameraSequence)) {
      setMessage(
        "Open Camera Sequence to repair the existing sequence before confirming it.",
      );
      return;
    }
    const next = {
      ...draft,
      stops: {
        ...draft.stops,
        [activeId]: {
          ...edit,
          locationReviewed: true,
          cameraSequence: { ...edit.cameraSequence, reviewed: true },
        },
      },
    };
    const check = evaluateGuidedTourReadiness({ data, scan, draft: next });
    const stop = check.byId.get(activeId);
    if (!stop?.locationReady || !stop.cameraSequenceValid) {
      setMessage(
        stop?.blockers.find((item) =>
          ["location", "camera_sequence"].includes(item.code),
        )?.message ||
          "Confirm every captured storytelling point before confirming the location.",
      );
      return;
    }
    await persist(
      next,
      "Location confirmed. All storytelling viewpoints and camera settings are preserved.",
    );
  }
  function customizeCameraSequence() {
    if (legacyBackupBlocked) return;
    if (!edit.cameraSequence) {
      updateStop({
        cameraSequence: createCameraSequence(
          sequenceBaseViewpoint,
          edit.locationReviewed === true,
        ),
      });
    }
    setActiveTab("Camera Sequence");
  }
  async function captureSequencePoint(
    captureFloorId: string,
    pointId?: string,
  ) {
    if (!selected || legacyBackupBlocked) return;
    if (dirty && !(await persist(draft))) return;
    onCaptureSequencePoint(
      activeId,
      edit.titles?.["en-US"] || selected.title,
      captureFloorId,
      pointId,
    );
  }
  function updateText(
    field: "scripts" | "titles" | "descriptions" | "audioDescriptions",
    value: string,
  ) {
    updateStop(
      field === "scripts"
        ? {
            scripts: { ...edit.scripts, [language]: value },
            audio: { ...edit.audio, [language]: undefined },
            ...(edit.cameraSequence
              ? {
                  cameraSequence: invalidateCameraCueTimings(
                    edit.cameraSequence,
                    language,
                  ),
                }
              : {}),
          }
        : { [field]: { ...edit[field], [language]: value } },
    );
  }
  function move(id: string, step: number) {
    const index = order.indexOf(id);
    const target = index + step;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    stage({ ...draft, order: next });
  }
  async function openBuilder(mode: "single" | "bulk", stopId?: string) {
    if (tourInactive || legacyBackupBlocked) return;
    if (dirty && !(await persist(draft))) return;
    setShowDeletedBin(false);
    setBuilder({ mode, stopId, nonce: Date.now() });
  }
  async function saveBuilderStop(
    next: GuidedTourDraft,
    stopId: string,
    action: "save" | "next" | "preview" | "capture" | "sequence",
  ) {
    if (
      !(await persist(
        next,
        "Tour stop saved to the shared server. Existing inventory is unchanged.",
      ))
    )
      return false;
    setSelectedId(stopId);
    setStopFilter("All Stops");
    setEditorHidden(false);
    setStoryboardHidden(false);
    if (action === "next") {
      setBuilder({ mode: "single", nonce: Date.now() });
      return true;
    }
    setBuilder(null);
    setActiveTab(action === "sequence" ? "Camera Sequence" : "Overview");
    if (action === "preview") onPreviewStop(stopId);
    if (action === "capture") {
      const stop = next.stops[stopId];
      const built = buildDraftNarratedTour(
        data,
        scan,
        "complete",
        next,
      ).tour.stops.find((item) => item.id === `draft:${stopId}`);
      const source = stop?.locationSource;
      const sourceFloor =
        source?.type === "custom_poi"
          ? next.pointsOfInterest?.[source.id]?.floorId
          : source?.type === "existing_space"
            ? data.spaces.find((item) => item.id === source.id)?.floor_id
            : source?.type === "existing_equipment"
              ? data.equipment.find((item) => item.id === source.id)?.floor_id
              : undefined;
      const captureFloor =
        stop?.cameraSequence?.points[0]?.viewpoint.floorId ||
        stop?.viewpoint?.floorId ||
        sourceFloor ||
        built?.floorId ||
        (floors.length === 1 ? floors[0]?.id : undefined);
      if (captureFloor)
        onCapture(
          stopId,
          stop?.titles?.["en-US"] ||
            next.customStops?.[stopId]?.title ||
            "Tour stop",
          String(captureFloor),
        );
      else {
        setActiveTab("Viewpoints");
        setMessage("Choose a published floor before capturing this location.");
      }
    }
    return true;
  }
  function createStop() {
    openBuilder("single");
  }
  async function deleteStop() {
    if (!selected) return;
    const nextOrder = order.filter((id) => id !== activeId);
    if (
      !(await persist(
        trashDraftStop(draft, activeId),
        "Stop moved to the Deleted bin. You can restore it from there.",
      ))
    )
      return;
    setSelectedId(
      nextOrder[Math.min(order.indexOf(activeId), nextOrder.length - 1)] || "",
    );
    setPendingDeleteId("");
    setFloorId("");
    setShowCapture(false);
  }
  async function deleteTour() {
    if (
      !(await persist(trashDraftTour(draft), "Tour moved to the Deleted bin."))
    )
      return;
    setPendingTourDelete(false);
    setPendingDeleteId("");
    setShowDeletedBin(true);
  }
  async function restoreStop(id: string) {
    const restored = restoreDraftStop(draft, id);
    if (
      !(await persist(
        id.startsWith("custom:") && !draft.locationStopIds?.includes(id)
          ? { ...restored, itinerary: "custom" }
          : restored,
        "Stop restored from the Deleted bin.",
      ))
    )
      return false;
    setSelectedId(id);
    setPendingDeleteId("");
    setFloorId("");
    setShowCapture(false);
    setStopFilter("All Stops");
    setEditorHidden(false);
    setStoryboardHidden(false);
    setShowDeletedBin(false);
    return true;
  }
  function sharedStoreFor(id: string) {
    return getGuidedTourStore({
      userId,
      scanId: String(scan.id),
      modelId: String(scan.model_id),
      tourId: id,
    });
  }
  function openTour(
    id: string,
    destination: "edit" | "preview" | "publish" = "edit",
  ) {
    setBuilder(null);
    setShowDeletedBin(false);
    setShowPublishPanel(destination === "publish");
    setPendingPreviewTourId(destination === "preview" ? id : "");
    setScreen("builder");
    if (sync.snapshot?.tour_id !== id) onSelectTour?.(id);
  }
  async function duplicateTour(id: string) {
    const source = await sharedStoreFor(id).refresh();
    if (!source.document) throw new Error("The source tour is unavailable.");
    const summary = source.tours.find((tour) => tour.id === id);
    const created = await store.createTour(
      `${summary?.title || "Guided Tour"} copy`,
      summary?.description || "",
    );
    if (!created.tour_id || !created.document)
      throw new Error("The copy was not created.");
    const copiedStore = sharedStoreFor(created.tour_id);
    await copiedStore.refresh();
    const copiedDraft = hydrateGuidedTourDocument(source.document);
    delete copiedDraft.tourState;
    delete copiedDraft.tourDeletedAt;
    await copiedStore.saveFromRevision(
      materializeGuidedTourDraft(data, scan, copiedDraft),
      created.revision,
      created.tour_id,
    );
    await store.refresh();
    openTour(created.tour_id);
  }
  async function unpublishTour(id: string) {
    const target = sharedStoreFor(id);
    const snapshot = await target.refresh();
    if (!snapshot.published_version_id) return;
    const { data: result, error } = await client().rpc(
      "guided_tour_unpublish",
      {
        p_tour_id: id,
        p_expected_revision: snapshot.revision,
      },
    );
    if (error || result?.status !== "unpublished")
      throw error || new Error("The publication changed. Refresh and retry.");
    await target.refresh();
    await store.refresh();
  }
  async function archiveTour(id: string) {
    const target = sharedStoreFor(id);
    const snapshot = await target.refresh();
    if (!snapshot.document) throw new Error("The tour is unavailable.");
    if (snapshot.published_version_id) await unpublishTour(id);
    const current = await target.refresh();
    if (!current.document) throw new Error("The tour is unavailable.");
    await target.saveFromRevision(
      materializeGuidedTourDraft(
        data,
        scan,
        trashDraftTour(hydrateGuidedTourDocument(current.document)),
      ),
      current.revision,
      id,
    );
    await store.refresh();
  }
  return (
    <Modal
      title="Guided Tours"
      drawer
      interactive
      className="narrated-tour-manager"
      onClose={close}
    >
      <div className="narrated-manager-content">
        {screen === "home" ? (
          <GuidedTourHome
            tours={sync.snapshot?.tours || []}
            status={sync.status}
            serviceUnavailable={syncServiceUnavailable}
            buildingName={String(
              data.buildings.find(
                (building) => building.id === scan.building_id,
              )?.name || "ConnectLabs",
            )}
            onRefresh={() => void store.refresh().catch(() => undefined)}
            onCreate={async (name, description) => {
              const created = await store.createTour(name, description);
              if (!created.tour_id)
                throw new Error("Tour creation was not confirmed.");
              setScreen("builder");
              onSelectTour?.(created.tour_id);
            }}
            onEdit={(id) => openTour(id)}
            onPreview={(id) => openTour(id, "preview")}
            onDuplicate={duplicateTour}
            onPublish={(id) => openTour(id, "publish")}
            onUnpublish={unpublishTour}
            onArchive={archiveTour}
            onRecovery={() => {
              setShowBackupRecovery(true);
              setScreen("builder");
            }}
          />
        ) : (
          <>
            <section
              className="guided-tour-sync-status"
              aria-label="Shared draft synchronization"
            >
              <p role="status">
                <strong>
                  {
                    (
                      {
                        loading: "Loading shared draft…",
                        empty: "No shared tour yet",
                        saved: "Synced to server",
                        unsaved: "Unsaved changes · sync pending",
                        saving: "Saving to server…",
                        offline: "Offline · changes kept for recovery",
                        error: "Save / sync failed",
                        conflict: "Conflict detected",
                      } as const
                    )[sync.status]
                  }
                </strong>
                {sync.snapshot?.tour_id
                  ? ` · Revision ${sync.snapshot.revision}`
                  : ""}
                {sync.snapshot?.updated_at
                  ? ` · Last server save ${new Date(sync.snapshot.updated_at).toLocaleString()}`
                  : ""}
              </p>
              <div className="narrated-manager-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={async () => {
                    if (dirty && !(await persist(draft))) return;
                    setScreen("home");
                    setBuilder(null);
                    setShowDeletedBin(false);
                  }}
                >
                  ← All tours
                </button>
                {sync.snapshot?.tours.length ? (
                  <label>
                    Shared tour
                    <select
                      aria-label="Shared tour"
                      value={sync.snapshot.tour_id || ""}
                      onChange={async (e) => {
                        const id = e.target.value;
                        if (
                          builder &&
                          !window.confirm(
                            "Switch tours and discard the unsaved stop form?",
                          )
                        )
                          return;
                        if (dirty && !(await persist(draft))) return;
                        setBuilder(null);
                        setShowDeletedBin(false);
                        onSelectTour?.(id);
                      }}
                    >
                      {sync.snapshot.tours.map((tour) => (
                        <option key={tour.id} value={tour.id}>
                          {tour.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <button
                  type="button"
                  className="button secondary"
                  disabled={
                    sync.status === "loading" || sync.status === "saving"
                  }
                  onClick={() => void store.refresh().catch(() => undefined)}
                >
                  Refresh Draft
                </button>
              </div>
              {sync.error && (
                <div className="guided-tour-sync-error" role="alert">
                  <strong>
                    {syncServiceUnavailable
                      ? "Guided tours need a server update"
                      : "Guided tour sync is unavailable"}
                  </strong>
                  <p>
                    {syncServiceUnavailable
                      ? "This site is connected to Supabase, but the guided-tour database functions are not installed yet. Editing and publishing will be enabled after the reviewed migration is applied."
                      : "The shared tour could not be loaded. Refresh to retry; no changes were marked as saved."}
                  </p>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => void store.refresh().catch(() => undefined)}
                  >
                    Retry connection
                  </button>
                </div>
              )}
              {sync.recoveryError && <p role="status">{sync.recoveryError}</p>}
              {sync.conflict && (
                <div role="alert">
                  <p>
                    Another administrator saved revision{" "}
                    {sync.conflict.revision}. Your unsaved work is retained and
                    has not overwritten the server.
                  </p>
                  <div className="narrated-manager-actions">
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        downloadTourText(
                          JSON.stringify(
                            {
                              format: "connectlabs-guided-tour-draft",
                              version: 1,
                              scanId: scan.id,
                              modelId: scan.model_id,
                              draft,
                            },
                            null,
                            2,
                          ),
                          `connectlabs-unsaved-${scan.id}.json`,
                        )
                      }
                    >
                      Export my unsaved changes
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        void store.reloadLatest().catch(() => undefined)
                      }
                    >
                      Reload latest server draft
                    </button>
                  </div>
                  <details>
                    <summary>Review conflicting stop changes</summary>
                    <ul>
                      {[
                        ...new Set([
                          ...Object.keys(draft.stops),
                          ...Object.keys(
                            sync.conflict.document?.draft.stops || {},
                          ),
                        ]),
                      ]
                        .filter(
                          (id) =>
                            JSON.stringify(draft.stops[id]) !==
                            JSON.stringify(
                              sync.conflict!.document?.draft.stops[id],
                            ),
                        )
                        .map((id) => (
                          <li key={id}>
                            {draft.stops[id]?.titles?.["en-US"] || id}: local
                            edits differ from the shared revision.
                          </li>
                        ))}
                    </ul>
                  </details>
                </div>
              )}
              {sync.recovery && !sync.dirty && (
                <div>
                  <p>
                    A previous unsaved recovery copy is available from revision{" "}
                    {sync.recovery.baseRevision}.
                  </p>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() =>
                      downloadTourText(
                        JSON.stringify(
                          {
                            format: "connectlabs-guided-tour-draft",
                            version: 1,
                            scanId: scan.id,
                            modelId: scan.model_id,
                            draft: sync.recovery!.document.draft,
                          },
                          null,
                          2,
                        ),
                        `connectlabs-recovery-${scan.id}.json`,
                      )
                    }
                  >
                    Export recovery for comparison
                  </button>
                </div>
              )}
            </section>
            <details
              className="guided-tour-backup-settings"
              open={showBackupRecovery}
              onToggle={(event) =>
                setShowBackupRecovery(event.currentTarget.open)
              }
            >
              <summary>Backup &amp; recovery</summary>
              <p>
                Optional tools for an older browser draft or a manual backup.
                New tours do not need an import.
              </p>
              <button
                type="button"
                className="button secondary"
                disabled={dirty}
                onClick={downloadDraft}
              >
                Download current draft backup
              </button>
              <GuidedTourMigration
                data={data}
                scan={scan}
                legacyExport={sync.legacyExport}
                serverDocument={sync.snapshot?.document || null}
                revision={sync.snapshot?.revision || 0}
                onImport={async (source, document) => {
                  try {
                    if (!store.getState().snapshot?.tour_id)
                      await store.createTour("Imported Guided Tour");
                    await store.importDraft(source, document);
                    setMessage(
                      "Import confirmed by the server. The source backup is retained.",
                    );
                    return true;
                  } catch {
                    setMessage(
                      "Import was not confirmed. Existing local and shared data were preserved.",
                    );
                    return false;
                  }
                }}
              />
            </details>
            <div className="narrated-manager-toolbar">
              <div className="narrated-manager-draft">
                <strong>
                  {tourInactive ? "No active tour" : "Draft tour"}
                </strong>
                <span>{orderedStops.length} stops</span>
                <span>{mappedCount} locations ready</span>
                <span>{readyAudioCount} audio ready</span>
              </div>
              <div className="narrated-manager-actions">
                <button
                  type="button"
                  className="button primary"
                  disabled={tourInactive || legacyBackupBlocked}
                  onClick={() => openBuilder("single")}
                >
                  <Plus size={16} /> Add tour stop
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={tourInactive || legacyBackupBlocked}
                  onClick={() => openBuilder("bulk")}
                >
                  Bulk add spaces
                </button>
                <button
                  type="button"
                  className="button secondary"
                  aria-expanded={showInsights}
                  onClick={() => setShowInsights((value) => !value)}
                >
                  Preview insights
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={!dirty || tourInactive}
                  onClick={() => persist(draft)}
                >
                  <Save size={16} /> Save changes <small>to server</small>
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={dirty || !playableCount}
                  title={
                    dirty
                      ? "Save changes before opening the preview."
                      : undefined
                  }
                  onClick={onPreview}
                >
                  <Play size={16} /> Preview full tour ({playableCount})
                </button>
                <button
                  type="button"
                  className="button secondary"
                  aria-expanded={showDeletedBin}
                  aria-controls="guided-tour-deleted-bin"
                  onClick={() => {
                    setShowDeletedBin((value) => !value);
                    setPendingTourDelete(false);
                    setPendingDeleteId("");
                  }}
                >
                  <Trash2 size={16} /> Deleted bin ({deletedCount})
                </button>
                {!tourInactive && (
                  <button
                    type="button"
                    className="button secondary narrated-manager-delete"
                    onClick={() => {
                      setPendingTourDelete(true);
                      setPendingDeleteId("");
                    }}
                  >
                    <Trash2 size={16} /> Delete tour
                  </button>
                )}
              </div>
              <label className="field">
                Playback
                <select
                  value={browserSpeech ? "browser-speech" : "recorded"}
                  onChange={(event) =>
                    stage({
                      ...draft,
                      playbackMode: event.target.value as
                        "browser-speech" | "recorded",
                    })
                  }
                >
                  <option value="browser-speech">English browser speech</option>
                  <option value="recorded">Approved recordings</option>
                </select>
              </label>
              {!syncServiceUnavailable && (
                <GuidedTourPublishing
                  initialOpen={showPublishPanel}
                  tourId={sync.snapshot?.tour_id || null}
                  scanId={String(scan.id)}
                  modelId={String(scan.model_id)}
                  revision={sync.snapshot?.revision || 0}
                  publishedVersionId={sync.snapshot?.published_version_id}
                  dirty={sync.dirty}
                  onSave={async () => {
                    try {
                      const current = store.getState();
                      if (!current.document || !current.snapshot?.tour_id)
                        return null;
                      const assets = await listGuidedTourMedia(
                        current.snapshot.tour_id,
                      );
                      setMediaAssets(assets);
                      const materialized = materializeGuidedTourDraft(
                        data,
                        scan,
                        {
                          ...hydrateGuidedTourDocument(current.document),
                          playbackMode: draft.playbackMode || "browser-speech",
                        },
                        assets,
                      );
                      if (
                        canonicalTourJson(materialized.resolved_stops) !==
                        canonicalTourJson(current.document.resolved_stops)
                      )
                        store.stage(materialized);
                      if (store.getState().dirty) await store.save();
                      return store.getState().snapshot?.revision ?? null;
                    } catch {
                      setMessage(
                        "Publication could not confirm the current draft and recording approvals. Retry after resolving the server error.",
                      );
                      return null;
                    }
                  }}
                  onRefresh={() => store.refresh()}
                  onFix={(blocker) => {
                    if (blocker.stop_id)
                      setSelectedId(blocker.stop_id.replace(/^draft:/, ""));
                    if (blocker.language) setLanguage(blocker.language);
                    setBuilder(null);
                    setEditorHidden(false);
                    setShowDeletedBin(false);
                    setActiveTab(
                      /camera|cue|sequence/.test(blocker.code)
                        ? "Camera Sequence"
                        : /audio|caption|narration|translation|script|license/.test(
                              blocker.code,
                            )
                          ? "Narration"
                          : "Viewpoints",
                    );
                    setMessage(blocker.message);
                  }}
                />
              )}
              {pendingTourDelete && (
                <div className="narrated-manager-delete-confirm" role="alert">
                  <p>
                    Move this entire tour to the Deleted bin? Its stops,
                    narration, and viewpoints will be kept so you can restore
                    it. Current changes will be saved to the shared server.
                  </p>
                  <div>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setPendingTourDelete(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={deleteTour}
                    >
                      Move tour to Deleted bin
                    </button>
                  </div>
                </div>
              )}
              {fullPreview.missing.length > 0 && (
                <details className="narrated-manager-preview-missing">
                  <summary>
                    {fullPreview.missing.length} stops have content, location or
                    camera sequence settings pending
                  </summary>
                  <ul>
                    {fullPreview.missing.map((title, index) => (
                      <li key={`${title}:${index}`}>{title}</li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="muted">
                Confirmed changes are saved to the shared draft. Publication
                uses an independently reviewed immutable version.
              </p>
            </div>
            {showDeletedBin && (
              <GuidedTourDeletedBin
                draft={draft}
                disabled={
                  sync.status === "saving" || sync.status === "conflict"
                }
                onBack={() => setShowDeletedBin(false)}
                onRestoreStop={restoreStop}
                onRestoreTour={async () => {
                  if (
                    !(await persist(
                      restoreDraftTour(draft),
                      "Tour restored from the Deleted bin.",
                    ))
                  )
                    return false;
                  setShowDeletedBin(false);
                  setEditorHidden(false);
                  setStoryboardHidden(false);
                  return true;
                }}
                onPermanentlyDeleteStop={(id) =>
                  persist(
                    permanentlyDeleteDraftStop(draft, id),
                    "Stop permanently deleted from the Deleted bin.",
                  )
                }
                onPermanentlyDeleteTour={() =>
                  persist(
                    permanentlyDeleteDraftTour(draft),
                    "Tour permanently deleted from the Deleted bin.",
                  )
                }
              />
            )}
            {!showDeletedBin && tourInactive && (
              <section className="narrated-manager-empty">
                <Trash2 size={28} aria-hidden="true" />
                <h3>No active tour</h3>
                <p>
                  {draft.tourState === "deleted"
                    ? "Your tour is in the Deleted bin. Restore it to continue editing."
                    : syncServiceUnavailable
                      ? "Tour creation requires the Guided Tour database update. Return to All tours after it is installed."
                      : "Create a new tour from All tours to start with an empty shared draft."}
                </p>
                {draft.tourState === "deleted" ? (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setShowDeletedBin(true)}
                  >
                    Open Deleted bin
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setScreen("home")}
                  >
                    ← All tours
                  </button>
                )}
              </section>
            )}
            {showInsights && (
              <section
                className="narrated-manager-preview-insights"
                aria-label="Draft preview insights"
              >
                <h3>Draft preview insights</h3>
                <p className="muted">
                  Actual previews in this admin browser only. Visitor analytics
                  will be available through the reviewed publication workflow.
                </p>
                <p>
                  {insights.starts} starts · {insights.completions} completed
                  tours · {insights.exits} exits
                </p>
                {Object.keys(insights.stops).length ? (
                  <div className="narrated-manager-insights-table">
                    <table>
                      <thead>
                        <tr>
                          <th>Stop / presentation</th>
                          <th>Viewed</th>
                          <th>Completed</th>
                          <th>Skipped</th>
                          <th>Failures</th>
                          <th>Contact opens</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(insights.stops)
                          .sort(([, a], [, b]) => b.arrivals - a.arrivals)
                          .map(([id, counts]) => (
                            <tr key={id}>
                              <th>
                                {draft.stops[id]?.titles?.["en-US"] ||
                                  orderedStops.find((stop) => stop.id === id)
                                    ?.title ||
                                  "Earlier draft stop"}
                                <small>
                                  {counts.presentation?.replaceAll("_", " ") ||
                                    "Single-view preview"}
                                </small>
                              </th>
                              <td>{counts.arrivals}</td>
                              <td>{counts.completed}</td>
                              <td>{counts.skipped}</td>
                              <td>{counts.failures}</td>
                              <td>{counts.enquiries}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>No preview activity has been recorded in this browser.</p>
                )}
                {Object.keys(presentationInsights).length > 0 && (
                  <ul aria-label="Presentation completion rates">
                    {Object.entries(presentationInsights).map(
                      ([type, counts]) => (
                        <li key={type}>
                          {type.replaceAll("_", " ")}: {counts.completed}{" "}
                          completed / {counts.viewed} viewed
                          {counts.viewed
                            ? ` (${Math.round((100 * counts.completed) / counts.viewed)}%)`
                            : ""}
                        </li>
                      ),
                    )}
                  </ul>
                )}
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => clearDraftTourInsights(analyticsScope)}
                >
                  Clear local preview counts
                </button>
              </section>
            )}
            {builder && !tourInactive && (
              <GuidedTourStopBuilder
                key={`${builder.nonce}:${builder.stopId || "new"}`}
                data={data}
                scan={scan}
                userId={userId}
                draft={draft}
                poiLibrary={sync.snapshot?.poi_library || {}}
                initialStopId={builder.stopId}
                initialMode={builder.mode}
                onClose={() => setBuilder(null)}
                onSave={saveBuilderStop}
              />
            )}
            <div
              className="narrated-manager-grid"
              hidden={showDeletedBin || tourInactive || Boolean(builder)}
              style={
                {
                  "--studio-left": storyboardHidden
                    ? "0px"
                    : `${storyboardWidth}px`,
                  "--studio-right": editorHidden ? "0px" : `${editorWidth}px`,
                } as CSSProperties
              }
            >
              <div
                className="narrated-manager-list-pane"
                hidden={storyboardHidden}
              >
                <div className="narrated-manager-list-head">
                  <h3>Tour stops</h3>
                  <label className="narrated-manager-width-control">
                    Width
                    <input
                      type="range"
                      min={260}
                      max={480}
                      step={10}
                      aria-label="Storyboard width"
                      value={storyboardWidth}
                      onChange={(event) =>
                        setStoryboardWidth(Number(event.target.value))
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setStoryboardHidden(true)}
                  >
                    Hide
                  </button>
                  {!canonical && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={createStop}
                    >
                      <Plus size={16} /> Create stop
                    </button>
                  )}
                </div>
                <div
                  className="narrated-manager-filters"
                  role="group"
                  aria-label="Filter tour stops"
                >
                  {stopFilters
                    .filter(
                      (filter) => !browserSpeech || filter !== "Missing Audio",
                    )
                    .map((filter) => (
                      <button
                        type="button"
                        key={filter}
                        aria-pressed={stopFilter === filter}
                        onClick={() => setStopFilter(filter)}
                      >
                        {filter}
                      </button>
                    ))}
                </div>
                <div
                  className="narrated-manager-stops"
                  role="list"
                  aria-label="Tour stops"
                >
                  {orderedStops.map((stop, index) => {
                    const id = stop.id;
                    const override = draft.stops[id];
                    const title = override?.titles?.["en-US"] || stop.title;
                    const ready =
                      fullPreview.tour.stops.find(
                        (item) => item.id === `draft:${id}`,
                      )?.locationStatus === "verified";
                    const previewStop = fullPreview.tour.stops.find(
                      (item) => item.id === `draft:${id}`,
                    );
                    const captured = Boolean(override?.viewpoint);
                    const audioReady =
                      (browserSpeech
                        ? readiness.byId.get(id)?.scriptsAvailable
                        : readiness.byId.get(id)?.audioReady) === true;
                    const reviewRequired = ready && !audioReady;
                    if (
                      (stopFilter === "Ready" && !(ready && audioReady)) ||
                      (stopFilter === "Pending Location" && ready) ||
                      (stopFilter === "Missing Audio" && audioReady) ||
                      (stopFilter === "Review Required" && !reviewRequired)
                    )
                      return null;
                    return (
                      <div
                        role="listitem"
                        key={id}
                        className={activeId === id ? "selected" : ""}
                        draggable={canReorder}
                        onDragStart={(event) =>
                          event.dataTransfer.setData("text/plain", id)
                        }
                        onDragOver={(event) => {
                          if (canReorder) event.preventDefault();
                        }}
                        onDrop={(event) => {
                          if (!canReorder) return;
                          event.preventDefault();
                          const source =
                            event.dataTransfer.getData("text/plain");
                          const from = order.indexOf(source);
                          const to = order.indexOf(id);
                          if (from < 0 || to < 0 || from === to) return;
                          const next = [...order];
                          next.splice(from, 1);
                          next.splice(to, 0, source);
                          stage({ ...draft, order: next });
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(id);
                            setFloorId("");
                            setShowCapture(false);
                            setPendingDeleteId("");
                            if (activeTab === "Quick setup")
                              setActiveTab("Overview");
                          }}
                          aria-current={activeId === id ? "step" : undefined}
                        >
                          <span
                            className="narrated-manager-thumb"
                            aria-hidden="true"
                          >
                            {safeThumbnail(
                              override?.viewpoint?.thumbnailDataUrl,
                            ) ? (
                              <img
                                src={safeThumbnail(
                                  override?.viewpoint?.thumbnailDataUrl,
                                )}
                                alt=""
                              />
                            ) : (
                              <MapPin size={19} strokeWidth={1.5} />
                            )}
                          </span>
                          <span className="narrated-manager-stop-copy">
                            <strong>
                              {index + 1}. {title}
                            </strong>
                            <small
                              className={ready ? "is-ready" : "is-pending"}
                            >
                              {ready
                                ? "Location reviewed"
                                : captured
                                  ? "Review captured view"
                                  : "Location Pending"}
                            </small>
                            <small className="narrated-manager-stop-meta">
                              {previewStop?.tracks[language]?.durationMs
                                ? `${(previewStop.tracks[language]!.durationMs / 1000).toFixed(1)}s narration`
                                : "Duration pending"}
                              <span aria-hidden="true">·</span>
                              {browserSpeech
                                ? "Browser speech"
                                : audioReady
                                  ? "Audio ready"
                                  : "Audio pending"}
                            </small>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="narrated-manager-edit-button"
                          aria-label={`Edit ${title}`}
                          title={`Edit ${title}`}
                          onClick={() => {
                            setSelectedId(id);
                            setFloorId("");
                            setShowCapture(false);
                            setPendingDeleteId("");
                            if (activeTab === "Quick setup")
                              setActiveTab("Overview");
                          }}
                        >
                          <Pencil size={14} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="narrated-manager-edit-button narrated-manager-delete"
                          aria-label={`Delete ${title}`}
                          onClick={() => {
                            setSelectedId(id);
                            setPendingDeleteId(id);
                            setPendingTourDelete(false);
                            setEditorHidden(false);
                          }}
                        >
                          <Trash2 size={14} />
                          <span>Delete</span>
                        </button>
                        <button
                          type="button"
                          className="narrated-manager-edit-button"
                          aria-label={`Preview ${title}`}
                          disabled={dirty}
                          onClick={() => onPreviewStop(id)}
                        >
                          <Play size={14} />
                          <span>Preview</span>
                        </button>
                        {canReorder && (
                          <span
                            className="narrated-manager-drag-handle"
                            title="Drag to reorder"
                            aria-hidden="true"
                          >
                            <GripVertical size={15} />
                          </span>
                        )}
                        {canReorder && (
                          <button
                            type="button"
                            aria-label={`Move ${title} up`}
                            disabled={index === 0}
                            onClick={() => move(id, -1)}
                          >
                            <ArrowUp size={16} />
                          </button>
                        )}
                        {canReorder && (
                          <button
                            type="button"
                            aria-label={`Move ${title} down`}
                            disabled={index === order.length - 1}
                            onClick={() => move(id, 1)}
                          >
                            <ArrowDown size={16} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div
                className="narrated-manager-preview-surface"
                hidden={activeTab === "Quick setup"}
                aria-label="Existing Matterport preview"
              >
                <div className="narrated-manager-capture-toolbar">
                  {storyboardHidden && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setStoryboardHidden(false)}
                    >
                      Show stops
                    </button>
                  )}
                  <span>Editing the current Matterport view</span>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => beginCapture()}
                  >
                    <MapPin size={15} /> Capture view
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={dirty}
                    onClick={() => activeId && onPreviewStop(activeId)}
                  >
                    <Play size={15} /> Preview stop
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={dirty}
                    onClick={() => {
                      void document.documentElement
                        .requestFullscreen?.()
                        .catch(() => {
                          // Continue in the normal viewer when fullscreen is unavailable.
                        });
                      if (activeId) onPreviewStop(activeId);
                    }}
                  >
                    Full-screen preview
                  </button>
                  {editorHidden && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setEditorHidden(false)}
                    >
                      Show editor
                    </button>
                  )}
                </div>
              </div>
              <div
                className="narrated-manager-editor"
                hidden={editorHidden}
                dir={language === "ar" ? "rtl" : undefined}
              >
                {selected ? (
                  <>
                    <div className="narrated-manager-editor-head">
                      <h3>{edit.titles?.["en-US"] || selected.title}</h3>
                      <label className="narrated-manager-width-control">
                        Width
                        <input
                          type="range"
                          min={320}
                          max={540}
                          step={10}
                          aria-label="Editor width"
                          value={editorWidth}
                          onChange={(event) =>
                            setEditorWidth(Number(event.target.value))
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setEditorHidden(true)}
                      >
                        Hide
                      </button>
                      <button
                        type="button"
                        className="button secondary narrated-manager-delete"
                        onClick={() => {
                          setPendingDeleteId(activeId);
                          setPendingTourDelete(false);
                        }}
                      >
                        <Trash2 size={16} /> Delete stop
                      </button>
                    </div>
                    {browserSpeech && (
                      <label className="field">
                        Description
                        <textarea
                          rows={6}
                          value={
                            edit.scripts?.["en-US"] ??
                            selected.scripts["en-US"] ??
                            ""
                          }
                          onChange={(event) =>
                            updateStop({
                              scripts: {
                                ...edit.scripts,
                                "en-US": event.target.value,
                              },
                            })
                          }
                          onBlur={() =>
                            void store.save().catch(() => undefined)
                          }
                        />
                        <span role="status">
                          {!dirty && sync.status === "saved"
                            ? "Description saved"
                            : "Saving description…"}
                        </span>
                      </label>
                    )}
                    <div
                      className="narrated-manager-tabs"
                      role="tablist"
                      aria-label="Stop editor"
                    >
                      {editorTabs
                        .filter((tab) => !browserSpeech || tab !== "Narration")
                        .map((tab) => (
                          <button
                            type="button"
                            key={tab}
                            role="tab"
                            aria-selected={activeTab === tab}
                            onClick={() => setActiveTab(tab)}
                          >
                            {tab}
                          </button>
                        ))}
                    </div>
                    <section
                      className="narrated-manager-tab-panel narrated-manager-quick-setup"
                      aria-label="Quick setup"
                      hidden={activeTab !== "Quick setup"}
                    >
                      <div className="narrated-manager-setup-intro">
                        <span className="narrated-manager-overview-eyebrow">
                          Walk through once
                        </span>
                        <h4>Capture your tour, one stop at a time</h4>
                        <p>
                          Walk to each subject and face the view you want
                          visitors to see. Choose{" "}
                          <strong>Save view &amp; next</strong> to confirm it
                          and continue. Each stop saves automatically.
                        </p>
                      </div>
                      <div className="narrated-manager-setup-progress">
                        <strong>
                          {quickMappedCount} of {orderedStops.length} locations
                          ready
                        </strong>
                        <progress
                          aria-label="Tour location setup"
                          max={Math.max(orderedStops.length, 1)}
                          value={quickMappedCount}
                        />
                        <p>
                          {nextPendingStop
                            ? `Next: ${nextPendingTitle}`
                            : quickMappedCount === orderedStops.length
                              ? "All stop locations are ready. Preview your tour to check the complete route."
                              : "Review the existing custom camera sequences to finish location setup."}
                        </p>
                      </div>
                      {advancedSequence && (
                        <section
                          className="narrated-manager-setup-included"
                          aria-label="Custom camera sequence"
                        >
                          <strong>Custom camera sequence configured.</strong>
                          <p>
                            {confirmedSequencePoints} of{" "}
                            {edit.cameraSequence?.points?.length || 0}{" "}
                            storytelling points confirmed.
                          </p>
                          <div className="narrated-manager-actions">
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => setActiveTab("Camera Sequence")}
                            >
                              Edit Camera Sequence
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={dirty}
                              onClick={() => onPreviewStop(activeId)}
                            >
                              Preview Camera Sequence
                            </button>
                            <button
                              type="button"
                              className="button primary"
                              onClick={() => void confirmAdvancedLocation()}
                            >
                              Confirm Location
                            </button>
                          </div>
                        </section>
                      )}
                      {nextPendingStop && (
                        <>
                          {floors.length > 1 ? (
                            <label>
                              Quick setup floor
                              <select
                                value={quickFloor ? String(quickFloor.id) : ""}
                                onChange={(event) =>
                                  setQuickFloorId(event.target.value)
                                }
                              >
                                <option value="">Choose floor</option>
                                {floors.map((floor) => (
                                  <option key={floor.id} value={floor.id}>
                                    {String(floor.name || floor.id)}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            <p className="muted">
                              {quickFloor
                                ? `Floor: ${String(quickFloor.name || quickFloor.id)}`
                                : "Link a published floor to this scan to start capturing."}
                            </p>
                          )}
                          <button
                            type="button"
                            className="button primary"
                            disabled={!quickFloor}
                            onClick={beginQuickSetup}
                          >
                            <MapPin size={16} />
                            {quickMappedCount
                              ? "Continue quick setup"
                              : "Start quick setup"}
                          </button>
                        </>
                      )}
                      <div className="narrated-manager-setup-included">
                        <strong>Fewer settings to fill in</strong>
                        <p>
                          Your draft scripts are kept. Quick setup captures the
                          one camera position and the direction you choose for
                          each stop. During playback, it makes one forward sweep
                          and then holds the view. Preview the description and
                          camera movement before publishing.
                        </p>
                        <p>
                          {browserSpeech
                            ? "The browser reads each saved English description. No recording is required."
                            : "Prepare and approve each recording in the Narration tab."}
                        </p>
                      </div>
                      {!nextPendingStop && (
                        <button
                          type="button"
                          className="button primary"
                          disabled={dirty}
                          onClick={onPreview}
                        >
                          <Play size={16} /> Preview guided tour
                        </button>
                      )}
                      <button
                        type="button"
                        className="button secondary"
                        disabled={legacyBackupBlocked}
                        onClick={customizeCameraSequence}
                      >
                        Customize Camera Sequence
                      </button>
                      {backupError && <p role="alert">{backupError}</p>}
                    </section>
                    {pendingDeleteId === activeId && (
                      <div
                        className="narrated-manager-delete-confirm"
                        role="alert"
                      >
                        <p>
                          Move this stop to the Deleted bin? You can restore its
                          narration and viewpoints later. Current changes will
                          be saved to the shared server.
                        </p>
                        <div>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => setPendingDeleteId("")}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={deleteStop}
                          >
                            Move to Deleted bin
                          </button>
                        </div>
                      </div>
                    )}
                    <section
                      className="narrated-manager-tab-panel"
                      hidden={activeTab !== "Overview"}
                    >
                      <div className="narrated-manager-overview-hero">
                        <span className="narrated-manager-overview-eyebrow">
                          Stop {order.indexOf(activeId) + 1} of{" "}
                          {orderedStops.length}
                        </span>
                        <h4>{edit.titles?.["en-US"] || selected.title}</h4>
                        <p>
                          {edit.descriptions?.["en-US"] ||
                            selected.scripts["en-US"] ||
                            "Add a short description for this stop."}
                        </p>
                      </div>
                      {selectedPreview?.locationPendingReason && (
                        <p className="narrated-manager-needed">
                          {selectedPreview.locationPendingReason}
                        </p>
                      )}
                      <div className="narrated-manager-overview-checks">
                        <button
                          type="button"
                          onClick={() => openBuilder("single", activeId)}
                        >
                          <span>Location & presentation</span>
                          <strong>
                            {edit.presentationType?.replaceAll("_", " ") ||
                              "Choose a presentation"}
                          </strong>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab("Viewpoints")}
                        >
                          <span>Location</span>
                          <strong>
                            {selectedPreview?.locationStatus === "verified"
                              ? "Reviewed"
                              : "Needs review"}
                          </strong>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveTab(
                              browserSpeech ? "Quick setup" : "Narration",
                            )
                          }
                        >
                          <span>
                            {browserSpeech ? "Description" : "Narration"}
                          </span>
                          <strong>
                            {selectedPreview?.tracks[language]?.durationMs
                              ? `${(selectedPreview.tracks[language]!.durationMs / 1000).toFixed(1)}s draft`
                              : "Draft · duration pending"}
                          </strong>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab("Review")}
                        >
                          <span>Publication</span>
                          <strong>Approval pending</strong>
                        </button>
                      </div>
                      <button
                        type="button"
                        className="button primary narrated-manager-overview-action"
                        onClick={() => setActiveTab("Viewpoints")}
                      >
                        {selectedPreview?.locationStatus === "verified"
                          ? "Change saved view"
                          : "Set this stop’s location"}
                      </button>
                    </section>
                    <div
                      className="narrated-manager-tab-panel"
                      hidden={activeTab !== "Narration"}
                    >
                      {!browserSpeech && sync.snapshot?.tour_id && (
                        <GuidedTourAutomatedNarration
                          key={`${sync.snapshot.tour_id}:${activeId}`}
                          tourId={sync.snapshot.tour_id}
                          stopId={activeId}
                          title={
                            selectedPreview?.tracks["en-US"]?.title ||
                            selected.title
                          }
                          script={
                            edit.scripts?.["en-US"] ??
                            selected.scripts["en-US"] ??
                            ""
                          }
                          saved={!dirty && sync.status === "saved"}
                          saveStatus={
                            sync.status === "error" ||
                            sync.status === "conflict"
                              ? "Description not saved. Resolve the sync issue above; your edit is retained."
                              : !dirty && sync.status === "saved"
                                ? "Description saved"
                                : "Saving description…"
                          }
                          hasRecording={englishFemaleRecordingValid}
                          automaticGeneration={false}
                          active={activeTab === "Narration"}
                          onFinishEditing={() => {
                            void store.save().catch(() => undefined);
                          }}
                          onScriptChange={(script) =>
                            updateStop({
                              scripts: { ...edit.scripts, "en-US": script },
                              audio: { ...edit.audio, "en-US": undefined },
                              ...(edit.cameraSequence
                                ? {
                                    cameraSequence: invalidateCameraCueTimings(
                                      edit.cameraSequence,
                                      "en-US",
                                    ),
                                  }
                                : {}),
                            })
                          }
                          onComplete={async (completedTourId) => {
                            if (activeNarrationTour.current !== completedTourId)
                              return;
                            const assets =
                              await listGuidedTourMedia(completedTourId);
                            if (activeNarrationTour.current !== completedTourId)
                              return;
                            await store.refresh();
                            if (activeNarrationTour.current === completedTourId)
                              setMediaAssets(assets);
                          }}
                        />
                      )}
                      {!browserSpeech && sync.snapshot?.tour_id && (
                        <NarrationApprovalPanel
                          key={sync.snapshot.tour_id}
                          tourId={sync.snapshot.tour_id}
                          active={activeTab === "Narration"}
                          refreshKey={mediaAssets
                            .map((asset) => asset.id)
                            .sort()
                            .join(":")}
                          buildingId={String(scan.building_id)}
                          stopId={activeId}
                          title={
                            selectedPreview?.tracks["en-US"]?.title ||
                            selected.title
                          }
                          scripts={{
                            "en-US":
                              edit.scripts?.["en-US"] ??
                              selected.scripts["en-US"],
                          }}
                          saved={!dirty && sync.status === "saved"}
                          onAssetsChange={(assets) => {
                            setMediaAssets(assets);
                            const current = store.getState();
                            if (!current.document) return;
                            const materialized = materializeGuidedTourDraft(
                              data,
                              scan,
                              {
                                ...hydrateGuidedTourDocument(current.document),
                                playbackMode:
                                  draft.playbackMode || "browser-speech",
                              },
                              assets,
                            );
                            const bindings = (document: typeof materialized) =>
                              document.resolved_stops.map((stop) => [
                                stop.id,
                                stop.media,
                              ]);
                            if (
                              canonicalTourJson(bindings(materialized)) !==
                              canonicalTourJson(bindings(current.document))
                            )
                              store.stage(materialized);
                          }}
                        />
                      )}
                      {selected.id.startsWith("custom:") &&
                        !(
                          edit.scripts?.["en-US"] || selected.scripts["en-US"]
                        )?.trim() && (
                          <p className="narrated-manager-needed">
                            Add an English narration script before this stop can
                            play.
                          </p>
                        )}
                      {!canonical && (
                        <label className="narrated-manager-quick">
                          <input
                            type="checkbox"
                            checked={
                              edit.includeInQuick ??
                              QUICK_TOUR_IDS.includes(activeId)
                            }
                            onChange={(event) =>
                              updateStop({
                                includeInQuick: event.target.checked,
                              })
                            }
                          />
                          Include in quick tour
                        </label>
                      )}
                    </div>
                    <div
                      className="narrated-manager-tab-panel"
                      hidden={activeTab !== "Viewpoints"}
                    >
                      <section
                        className="narrated-manager-location"
                        aria-label="Tour location"
                      >
                        <h4>Saved viewpoint</h4>
                        <div className="narrated-manager-viewpoint-card">
                          {safeThumbnail(edit.viewpoint?.thumbnailDataUrl) ? (
                            <img
                              src={safeThumbnail(
                                edit.viewpoint?.thumbnailDataUrl,
                              )}
                              alt="Saved Matterport view"
                            />
                          ) : (
                            <span>No viewpoint image available</span>
                          )}
                          <p>
                            {edit.viewpoint?.capturedAt
                              ? `Captured ${new Date(edit.viewpoint.capturedAt).toLocaleDateString()}`
                              : selectedRoom
                                ? `Existing room view · ${String(selectedRoom.name || selectedRoom.office_number)}`
                                : "Capture a view to start"}
                          </p>
                        </div>
                        {edit.viewpoint ? (
                          <>
                            <p className="muted">
                              Viewpoint captured. Confirm that it shows the
                              intended space.
                            </p>
                            <details>
                              <summary>Advanced details</summary>
                              <p className="muted">
                                Sweep {edit.viewpoint.sweepId} · model{" "}
                                {edit.viewpoint.modelId}
                              </p>
                            </details>
                          </>
                        ) : selectedRoom ? (
                          <p className="muted">
                            This stop already uses the{" "}
                            {String(
                              selectedRoom.office_number || selectedRoom.name,
                            )}{" "}
                            room view as a candidate. Confirm that it shows this
                            stop.
                          </p>
                        ) : (
                          <p className="narrated-manager-needed">
                            Location confirmation pending. This stop stays in
                            the sequence without moving the camera to a guessed
                            location.
                          </p>
                        )}
                        {!edit.locationSource && (
                          <label>
                            Use an existing room view
                            <select
                              value={
                                edit.viewpoint
                                  ? ""
                                  : edit.roomId || selectedRoom?.id || ""
                              }
                              onChange={(event) => {
                                updateStop({
                                  roomId: event.target.value,
                                  viewpoint: undefined,
                                  locationReviewed: false,
                                });
                                setShowCapture(false);
                              }}
                            >
                              <option value="">Choose a room</option>
                              {rooms.map((room) => (
                                <option key={room.id} value={room.id}>
                                  {String(
                                    room.office_number || room.name || room.id,
                                  )}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        {edit.locationSource && (
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => openBuilder("single", activeId)}
                          >
                            Edit location and presentation
                          </button>
                        )}
                        <label className="narrated-manager-quick">
                          <input
                            type="checkbox"
                            disabled={advancedSequence || !locationMapped}
                            checked={
                              advancedSequence
                                ? readiness.byId.get(activeId)
                                    ?.locationReady === true
                                : edit.locationReviewed === true
                            }
                            onChange={(event) =>
                              updateStop({
                                locationReviewed: event.target.checked,
                                ...(edit.cameraSequence?.points.length === 1
                                  ? {
                                      cameraSequence: {
                                        ...edit.cameraSequence,
                                        reviewed: event.target.checked,
                                        points: edit.cameraSequence.points.map(
                                          (point) => ({
                                            ...point,
                                            reviewed: event.target.checked,
                                          }),
                                        ),
                                      },
                                    }
                                  : {}),
                              })
                            }
                          />
                          I checked that this panorama and camera direction show
                          this tour stop
                        </label>
                        <label>
                          Placement evidence or video timestamp (optional)
                          <textarea
                            rows={2}
                            value={edit.locationReviewNote ?? ""}
                            placeholder="Describe the visible subject or source reference."
                            onChange={(event) =>
                              updateStop({
                                locationReviewNote: event.target.value,
                              })
                            }
                          />
                        </label>
                        {edit.locationReviewed &&
                          selectedPreview?.locationStatus !== "verified" && (
                            <p className="narrated-manager-needed">
                              This saved view is invalid for the active scan or
                              floor. Choose or capture a new view.
                            </p>
                          )}
                        {locationMapped && !showCapture && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setShowCapture(true)}
                          >
                            Capture a different view
                          </button>
                        )}
                        {(!locationMapped || showCapture) && (
                          <div className="narrated-manager-capture">
                            <p className="muted">
                              For a location without a suitable saved room view,
                              choose its floor and capture the current
                              Matterport scene.
                            </p>
                            <label>
                              Floor for a new viewpoint
                              <select
                                value={floorId}
                                onChange={(event) =>
                                  setFloorId(event.target.value)
                                }
                              >
                                <option value="">Choose floor</option>
                                {floors.map((floor) => (
                                  <option key={floor.id} value={floor.id}>
                                    {String(floor.name || floor.id)}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={!floorId || dirty}
                              title={
                                dirty
                                  ? "Save changes before capturing a viewpoint."
                                  : undefined
                              }
                              onClick={() =>
                                onCapture(
                                  activeId,
                                  edit.titles?.["en-US"] || selected.title,
                                  floorId,
                                )
                              }
                            >
                              <MapPin size={16} /> Capture current Matterport
                              view
                            </button>
                          </div>
                        )}
                      </section>
                    </div>
                    <div
                      className="narrated-manager-tab-panel"
                      hidden={activeTab !== "Camera Sequence"}
                    >
                      {legacyBackupBlocked ? (
                        <div>
                          <p role="alert">{backupError}</p>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={retrySequenceBackup}
                          >
                            Retry draft backup
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="text-button"
                          onClick={downloadSequenceBackup}
                        >
                          Download original draft backup
                        </button>
                      )}
                      {missingEquipmentViews.length > 0 && (
                        <section aria-label="Equipment views to capture">
                          <h4>Capture missing equipment views</h4>
                          <p className="muted">
                            Each selected item needs its own confirmed subject
                            view. Multiple items can use the same panorama with
                            different orientations.
                          </p>
                          {missingEquipmentViews.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className="button secondary"
                              disabled={legacyBackupBlocked}
                              onClick={() =>
                                captureSequencePoint(
                                  String(item.floor_id),
                                  `equipment:${item.id}`,
                                )
                              }
                            >
                              Capture view for{" "}
                              {String(item.name || "Equipment")}
                            </button>
                          ))}
                        </section>
                      )}
                      {edit.cameraSequence &&
                      !isDraftCameraSequence(edit.cameraSequence) ? (
                        <div>
                          <p role="alert">
                            This saved camera sequence is incomplete or damaged.
                            Your saved draft and Deleted bin are kept. Import a
                            valid backup or use the simple saved view for this
                            stop.
                          </p>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={legacyBackupBlocked}
                            onClick={() =>
                              window.confirm(
                                "Replace the existing camera sequence with a single Quick Setup view? This removes the current sequence when saved.",
                              ) && updateStop({ cameraSequence: undefined })
                            }
                          >
                            Use Quick setup for this stop
                          </button>
                        </div>
                      ) : (
                        <CameraSequenceEditor
                          key={activeId}
                          sequence={edit.cameraSequence}
                          baseViewpoint={sequenceBaseViewpoint}
                          baseReviewed={edit.locationReviewed === true}
                          floors={floors}
                          scan={scan}
                          dirty={dirty}
                          disabled={legacyBackupBlocked}
                          onChange={(cameraSequence) =>
                            updateStop({
                              cameraSequence,
                              ...(cameraSequence
                                ? {
                                    locationReviewed: Boolean(
                                      compileCameraSequence(cameraSequence, {
                                        buildingId: String(scan.building_id),
                                        scanId: String(scan.id),
                                        modelId: String(scan.model_id),
                                        publishedFloorIds: floors.map((floor) =>
                                          String(floor.id),
                                        ),
                                      }).plan,
                                    ),
                                  }
                                : {}),
                              ...(edit.presentationType && cameraSequence
                                ? {
                                    presentationType:
                                      presentationForCameraSequence(
                                        cameraSequence,
                                        edit.presentationType,
                                      ),
                                  }
                                : edit.presentationType
                                  ? { presentationType: undefined }
                                  : {}),
                            })
                          }
                          narrationAssets={mediaAssets.filter(
                            (asset) =>
                              asset.stop_id === activeId &&
                              asset.script_hash ===
                                guidedTourScriptHash(
                                  selectedPreview?.tracks[asset.language]
                                    ?.narration || "",
                                ),
                          )}
                          onCapture={captureSequencePoint}
                          onPreview={(scope) => onPreviewStop(activeId, scope)}
                          onPreviewTour={onPreview}
                        />
                      )}
                    </div>
                    <div
                      className="narrated-manager-tab-panel"
                      hidden={activeTab !== "Review"}
                    >
                      <section
                        className="narrated-manager-readiness"
                        aria-label="Stop publishing readiness"
                      >
                        <h4>Publishing readiness</h4>
                        {edit.cameraSequence && (
                          <button
                            type="button"
                            onClick={() => setActiveTab("Camera Sequence")}
                          >
                            {selectedPreview?.cameraSequence
                              ? "✓ Camera sequence reviewed"
                              : "○ Camera sequence needs review"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab("Viewpoints")}
                        >
                          {selectedPreview?.locationStatus === "verified"
                            ? "✓"
                            : "○"}{" "}
                          Saved viewpoint{" "}
                          {selectedPreview?.locationStatus === "verified"
                            ? "reviewed"
                            : "needs review"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveTab(
                              browserSpeech ? "Quick setup" : "Narration",
                            )
                          }
                        >
                          {englishNarration.trim() ? "✓" : "○"} English
                          narration script{" "}
                          {englishNarration.trim() ? "available" : "needed"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveTab(
                              browserSpeech ? "Quick setup" : "Narration",
                            )
                          }
                        >
                          {browserSpeech
                            ? "Browser speech — recording approval is not required"
                            : englishFemaleReady
                              ? "✓ English female narration and captions approved"
                              : "○ Listen to and approve English female narration and captions"}
                        </button>
                        <p>
                          {browserSpeech
                            ? "Publication uses each saved English description."
                            : "Publication requires one approved English female recording per stop."}
                        </p>
                        <p>
                          Use Check readiness to publish to validate the current
                          shared revision. Each blocker links to the location,
                          camera, language or narration setting that needs
                          attention.
                        </p>
                      </section>
                      <details className="narrated-manager-advanced">
                        <summary>
                          More options: description and accessibility
                        </summary>
                        <p className="muted">
                          These fields are optional while reviewing the
                          browser-voice draft.
                        </p>
                        <label>
                          Short visitor description
                          <textarea
                            rows={3}
                            value={
                              edit.descriptions?.[language] ??
                              edit.scripts?.[language] ??
                              selected.scripts[language]
                            }
                            onChange={(event) =>
                              updateText("descriptions", event.target.value)
                            }
                          />
                        </label>
                        <label>
                          Audio description for accessibility
                          <textarea
                            rows={3}
                            value={edit.audioDescriptions?.[language] ?? ""}
                            onChange={(event) =>
                              updateText(
                                "audioDescriptions",
                                event.target.value,
                              )
                            }
                          />
                        </label>
                        <p className="muted">
                          An audio description explains the visual scene for
                          visitors who cannot see it. It is separate from the
                          spoken tour script.
                        </p>
                        <p className="muted">
                          {browserSpeech
                            ? "The saved description is spoken by the visitor’s browser."
                            : edit.audio?.[language]
                              ? `Draft recorded audio: ${edit.audio[language]?.durationMs} ms · approval pending.`
                              : "Narration is generated and saved automatically. Listen and approve it in the Narration tab."}
                        </p>
                      </details>
                    </div>
                  </>
                ) : (
                  <p className="muted">
                    Create a stop to start editing this draft tour.
                  </p>
                )}
              </div>
            </div>
            {message && <p role="status">{message}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
