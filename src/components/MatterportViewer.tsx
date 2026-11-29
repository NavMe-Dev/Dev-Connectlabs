import {
  applyTourWideFraming,
  hasAuthoredTourFraming,
} from "../lib/guided-tour-framing";
import { PublishedTourSelector } from "./PublishedTourSelector";
import { t, useTranslation } from "../i18n";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { MpSdk } from "@matterport/sdk";
import { createPortal } from "react-dom";
import {
  Box,
  Footprints,
  Map as MapIcon,
  MapPin,
  Maximize,
  Minimize,
  LoaderCircle,
  Layers,
  Route,
  RefreshCw,
  X,
} from "lucide-react";
import { embedUrl, validPosition, type Position } from "../lib/matterport";
import { client, message } from "../lib/client";
import { roomLabel, spaceStatus, spaceTypeLabel, type Data } from "../lib/data";
import { occupancyColors, occupancyStatusLabel } from "../lib/occupancy";
import { floorDisplayName } from "../lib/floor-label";
import { useOccupancyTags } from "../lib/useOccupancyTags";
import { useMobileTagAnchor } from "../lib/use-mobile-tag-anchor";
import { configureCustomTag } from "../lib/custom-tag-actions";
import {
  roomViewpoint,
  captureViewpoint,
  captureTourViewpoint,
  viewpointRoom,
  navigateToRoom,
  viewpointUrl,
} from "../lib/room-navigation";
import { MarkerPopup } from "./MarkerPopup";
import { RoomLabels } from "./RoomLabels";
import { EquipmentMarkers } from "./EquipmentMarkers";
import { EquipmentViewpointPanel } from "./EquipmentViewpointPanel";
import {
  captureEquipmentViewpoint,
  equipmentViewpoint,
} from "../lib/equipment-viewpoint";
import { EquipmentTourIndicator } from "./EquipmentTourIndicator";
import { EquipmentInfoCard } from "./EquipmentInfoCard";
import { OccupancyFilterFooter } from "./OccupancyFilterFooter";
import { ViewerPlatformBrand } from "./ViewerPlatformBrand";
import { ViewerControlDock } from "./ViewerControlDock";
import {
  ViewerNavigationControls,
  type ViewerDirection,
  type PlanNavigation,
} from "./ViewerNavigationControls";
import { ViewerIdentity } from "./ViewerIdentity";
import { RoomViewControls } from "./RoomViewControls";
import { ReceptionBackdrop } from "./ReceptionBackdrop";
import {
  capturePanoramaFrame,
  createPanoramaTransition,
  type PanoramaTransitionSurface,
} from "../lib/panorama-transition";
import { Modal } from "./Dialog";
import {
  guidedEquipmentCandidates,
  guidedStopRevision,
  guidedTourStops,
  type GuidedTourKind,
} from "../lib/guided-tour-stops";
import {
  AccessibilityCenter,
  DraftGuidedTourPlayer,
  PublishedGuidedTourPlayer,
  GuidedTours,
  TourPreviewPlayer,
  preloadAccessibilityPanel,
  preloadDraftGuidedTourPanel,
  preloadPublishedGuidedTourPanel,
  preloadGuidedPanel,
  type TourPreviewNavigationContext,
} from "./DeferredViewerPanels";
import {
  navigateTourViewpoint,
  planTourSweepRoute,
} from "../lib/guided-tour-navigation";
import {
  runCameraSequence,
  type CameraSequencePoint,
  type CameraTransition,
} from "../lib/guided-camera-sequence";
import type { CameraSequencePlayback } from "../lib/guided-tour-controller";
import { runSingleViewTourRotation } from "../lib/guided-tour-rotation";
import {
  listPublishedGuidedTours,
  loadPublishedGuidedTour,
  type PublishedGuidedTourManifest,
  type PublishedGuidedTourOption,
} from "../lib/published-guided-tour";
import { resolveTourLocation } from "../lib/guided-tour-locations";
import {
  destinationLookAround,
  rotateDestination,
  stopNativeTour,
} from "../lib/destination-look-around";
import type { GuidedTourStop } from "../lib/guided-tour-stops";
import {
  hasVerifiedNarratedLocation,
  tourLocale,
  type NarratedTourStop,
} from "../lib/narrated-tour";
import { draftTourPreviewEnabled } from "../lib/draft-tour-preview";
import {
  type GuidedTourDraft,
  type CapturedTourViewpoint,
} from "../lib/guided-tour-draft";
import type { ExperienceDeviceProfile } from "../lib/experience-device";
import { useAccessibility } from "../lib/accessibility";
import { useExperienceProtection } from "../lib/experience-session-context";
import type { Row } from "../lib/types";
import {
  connectMatterport,
  matterportFailure,
  raycastPosition,
  sdkError,
} from "../lib/matterport-sdk";
import {
  focusNativeEquipment,
  nativeTagCandidate,
  hasEquipmentPosition,
  nativeEquipmentForModel,
  nearestEquipmentSweep,
  equipmentFocusPoseReady,
  equipmentLocation,
} from "../lib/equipment";
import type { ViewportRect } from "../lib/viewer-viewport";
import { useOverviewFit } from "../lib/use-overview-fit";
import { validCameraProjection } from "../lib/matterport-fit";
import { poiShareUrl } from "../lib/poi-sharing";
import { createKioskViewerActivityObserver } from "../lib/kiosk-mode";
import { panoramaReady, waitForPanorama } from "../lib/panorama-readiness";
import {
  createPanoramaRenderHealthMonitor,
  waitForPanoramaImage,
} from "../lib/panorama-render-health";
import "./PanoramaTransition.css";
import "./MobileViewerRail.css";
import "./ViewerRecovery.css";

function UniversalAccessIcon({ size = 16 }: { size?: number }) {
  useTranslation();
  const gradientId = `accessibility-${useId().replace(/:/g, "")}`;
  return (
    <svg
      className="universal-access-icon"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="20" y1="6" x2="44" y2="58">
          <stop offset="0" stopColor="#f22b12" />
          <stop offset="0.56" stopColor="#ff6f0d" />
          <stop offset="1" stopColor="#ffb313" />
        </linearGradient>
      </defs>
      <circle
        cx="32"
        cy="32"
        r="28"
        fill="none"
        stroke={`url(#${gradientId})`}
        strokeWidth="4.5"
      />
      <circle cx="32" cy="18" r="5.5" fill={`url(#${gradientId})`} />
      <path
        fill={`url(#${gradientId})`}
        d="M16.5 24.5 29 28h6l12.5-3.5 1.8 6.2-10.8 3v9.2l4.1 13-7 1.3L32 45.5l-3.6 11.7-7-1.3 4.1-13v-9.2l-10.8-3z"
      />
    </svg>
  );
}

export default function MatterportViewer({
  scan,
  data,
  publicMode = false,
  adminPreview = false,
  active = true,
  loadRequested = true,
  editable,
  onRefresh,
  onDetails,
  visibleSpaceIds,
  focusSpaceId,
  directSpaceNavigationId,
  focusRequestId,
  animateDestination = false,
  cinematicRoomFocus = false,
  sharedLookAround,
  selectedSpaceId,
  onSelectSpace,
  addRequest = 0,
  markerSetupRequest = 0,
  moveSpaceId,
  onCreateAt,
  detailsOpen = false,
  viewpointSpaceId,
  onSetViewpoint,
  onFinishViewpoint = () => {},
  occupancyFilter,
  onOccupancyFilterChange,
  onNativeTags,
  focusEquipmentTagId,
  viewportOcclusions,
  onRoomOccluded,
  onStartEditing,
  onAuthoringChange,
  equipmentPlacement = false,
  equipmentViewpointId = "",
  onFinishEquipmentViewpoint = () => {},
  onEquipmentPosition,
  onCancelEquipmentPlacement,
  onEquipmentSelect,
  onBackToEquipment,
  onEquipmentDetailsOpen,
  equipmentDraftPosition,
  onAskCraig,
  mobileDetailsLauncher,
  mobileDetailsSpaceId,
  onSpaceEnquiry,
  onFloorPlan,
  footerHost,
  onActivateView,
  planNavigation,
  onSearchSpaces,
  onExploreTourCategory,
  spaceSearchOpen = false,
  accessibilityPublishedSource = publicMode,
  shareableSpaces,
  shareableEquipment,
  initialOverview = publicMode ? "INSIDE" : "FLOORPLAN",
  onReadinessChange,
  onRoomArrival,
  onEquipmentArrival,
  tourPreview = adminPreview,
  experienceDevice,
  mobileViewer = false,
  mobileEditSlot,
  onTourOpen,
  onEditGuidedTour,
  tourDraftUserId,
  sharedTourDraft,
  captureTourStop,
  onCaptureTourStop,
  onTourCaptureFloorChange,
  onCancelTourCapture,
}: {
  publicMode?: boolean;
  adminPreview?: boolean;
  tourPreview?: boolean;
  experienceDevice?: ExperienceDeviceProfile;
  mobileViewer?: boolean;
  mobileEditSlot?: HTMLElement | null;
  onTourOpen?: () => void;
  onEditGuidedTour?: (kind: GuidedTourKind) => void;
  tourDraftUserId?: string;
  sharedTourDraft?: GuidedTourDraft | null;
  captureTourStop?: {
    id: string;
    title: string;
    floorId: string;
    target?: "opposite";
    quick?: boolean;
    position?: number;
    total?: number;
    sequenceCapture?: boolean;
    sequencePointId?: string;
  } | null;
  onCaptureTourStop?: (
    id: string,
    viewpoint: CapturedTourViewpoint,
    target?: "opposite",
  ) => void | Promise<void>;
  onTourCaptureFloorChange?: (floorId: string) => void;
  onCancelTourCapture?: () => void;
  active?: boolean;
  loadRequested?: boolean;
  scan: Row;
  data: Data;
  editable: boolean;
  onRefresh: () => Promise<void>;
  onDetails: (row: Row) => void;
  visibleSpaceIds?: string[];
  focusSpaceId?: string;
  directSpaceNavigationId?: string;
  focusRequestId?: number;
  animateDestination?: boolean;
  cinematicRoomFocus?: boolean;
  sharedLookAround?: {
    kind: "space" | "equipment";
    id: string;
    explicitPlayback?: boolean;
  };
  selectedSpaceId?: string;
  onSelectSpace?: (spaceId: string) => void;
  addRequest?: number;
  markerSetupRequest?: number;
  moveSpaceId?: string;
  onCreateAt?: (position: Position) => void;
  detailsOpen?: boolean;
  viewpointSpaceId?: string;
  onSetViewpoint?: (room: Row) => void;
  onFinishViewpoint?: () => void;
  occupancyFilter?: string;
  onOccupancyFilterChange?: (value: string) => void;
  onNativeTags?: (tags: Row[]) => void;
  focusEquipmentTagId?: string;
  viewportOcclusions?: readonly ViewportRect[];
  onRoomOccluded?: () => void;
  onStartEditing?: () => void;
  onAuthoringChange?: (authoring: boolean) => void;
  equipmentPlacement?: boolean;
  equipmentViewpointId?: string;
  onFinishEquipmentViewpoint?: () => void;
  onEquipmentPosition?: (position: Position) => void;
  onCancelEquipmentPlacement?: () => void;
  onEquipmentSelect?: (equipment: Row) => void;
  onBackToEquipment?: () => void;
  onEquipmentDetailsOpen?: () => void;
  equipmentDraftPosition?: Position | null;
  onAskCraig?: () => void;
  mobileDetailsLauncher?: ReactNode;
  mobileDetailsSpaceId?: string;
  onSpaceEnquiry?: (space: Row) => void;
  onFloorPlan?: () => void;
  footerHost?: HTMLElement | null;
  onActivateView?: () => void;
  planNavigation?: PlanNavigation;
  onSearchSpaces?: () => void;
  onExploreTourCategory?: (category: "labs" | "offices" | "equipment") => void;
  spaceSearchOpen?: boolean;
  accessibilityPublishedSource?: boolean;
  shareableSpaces?: readonly Row[];
  shareableEquipment?: readonly Row[];
  initialOverview?: "DOLLHOUSE" | "FLOORPLAN" | "INSIDE";
  onReadinessChange?: (
    state: "connecting" | "ready" | "unavailable" | "native",
  ) => void;
  onRoomArrival?: (spaceId: string) => void;
  onEquipmentArrival?: (equipmentId: string, state?: "unavailable") => void;
}) {
  const protectExperience = useExperienceProtection();
  const draftNarratedPreview =
    Boolean(adminPreview) &&
    draftTourPreviewEnabled(
      window.location.search,
      import.meta.env.DEV,
      Boolean(adminPreview && editable && tourDraftUserId),
    );
  const fullDraftTourPreview =
    adminPreview &&
    draftNarratedPreview &&
    new URLSearchParams(window.location.search).get("fullTourPreview") === "1";
  const draftPreviewStopId = fullDraftTourPreview
    ? new URLSearchParams(window.location.search).get("guidedTourStop") ||
      undefined
    : undefined;
  const [tourCaptureError, setTourCaptureError] = useState("");
  const [tourCaptureSaving, setTourCaptureSaving] = useState(false);
  const tourCaptureInFlight = useRef(false);
  const tourCaptureVersion = useRef(0);
  const tourCaptureFloors = data.floors.filter(
    (floor) =>
      floor.building_id === scan.building_id &&
      floor.public_published === true &&
      data.scan_floors.some(
        (link) => link.scan_id === scan.id && link.floor_id === floor.id,
      ),
  );
  useEffect(() => {
    tourCaptureVersion.current += 1;
    tourCaptureInFlight.current = false;
    setTourCaptureSaving(false);
    setTourCaptureError("");
    return () => {
      tourCaptureVersion.current += 1;
    };
  }, [
    captureTourStop?.id,
    captureTourStop?.target,
    captureTourStop?.sequenceCapture,
    captureTourStop?.sequencePointId,
    captureTourStop?.floorId,
    scan.id,
    scan.model_id,
  ]);
  const tourDraft =
    adminPreview && draftNarratedPreview
      ? sharedTourDraft || undefined
      : undefined;
  const { i18n } = useTranslation();
  // The controls and directory work without creating a provider frame. Once
  // requested, retain the same iframe across 2D/3D changes and yield a paint
  // before starting its network and SDK work.
  const [viewerStarted, setViewerStarted] = useState(loadRequested);
  const [webglSupported] = useState(() => {
    if (!publicMode) return true;
    try {
      const canvas = document.createElement("canvas");
      canvas.dataset.connectlabsCapability = "webgl";
      const context = canvas.getContext("webgl2") || canvas.getContext("webgl");
      context?.getExtension?.("WEBGL_lose_context")?.loseContext();
      return Boolean(context);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!loadRequested || viewerStarted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setViewerStarted(true), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [loadRequested, viewerStarted]);
  const { reducedMotion } = useAccessibility();
  const experienceNavigation = publicMode || adminPreview;
  const hasPublicFloorplan =
    (publicMode || (adminPreview && !active)) && Boolean(onFloorPlan);
  // Admin owns the full private catalog. Only explicit, publication-vetted
  // lists from its shell may authorize a visitor-facing share link.
  const publishedShareSpaces =
    publicMode && accessibilityPublishedSource
      ? shareableSpaces
      : adminPreview
        ? shareableSpaces
        : undefined;
  const publishedShareEquipment =
    publicMode && accessibilityPublishedSource
      ? data.equipment
      : adminPreview
        ? shareableEquipment
        : undefined;
  const scanId = scan.id,
    original = String(scan.original_url),
    key = (import.meta.env.VITE_MATTERPORT_SDK_KEY || "").trim();
  const host = useRef<HTMLDivElement>(null),
    iframe = useRef<HTMLIFrameElement>(null);
  const [modelFloors, setModelFloors] = useState<
    { id: string; sequence: number; name: string }[]
  >([]);
  const [canPlace, setCanPlace] = useState(false);
  const [placing, setPlacing] = useState(false),
    [picking, setPicking] = useState(false);
  const [useSdk, setUseSdk] = useState(true);
  const [nativeLocation, setNativeLocation] = useState<{
    scanId: string;
    url: string;
  } | null>(null);
  const [sdkPhase, setSdkPhase] = useState<
    "connecting" | "ready" | "unavailable" | "native"
  >("connecting");
  const initialOverviewRef = useRef(
    publicMode && initialOverview === "FLOORPLAN" ? "INSIDE" : initialOverview,
  );
  useEffect(() => {
    onReadinessChange?.(sdkPhase);
  }, [sdkPhase, onReadinessChange]);
  const [sdk, setSdk] = useState<MpSdk | null>(null),
    [notice, setNotice] = useState(""),
    [loaded, setLoaded] = useState(false),
    [timedOut, setTimedOut] = useState(false);
  // Presentation-only milestones; provider readiness still controls reveal.
  const [iframeFailed, setIframeFailed] = useState(false);
  const [recoveryDismissed, setRecoveryDismissed] = useState(false);
  const viewerUnavailable =
    iframeFailed || sdkPhase === "unavailable" || (!loaded && timedOut);
  useEffect(() => {
    if (!viewerUnavailable) setRecoveryDismissed(false);
    else if (spaceSearchOpen) setRecoveryDismissed(true);
  }, [viewerUnavailable, spaceSearchOpen]);
  const [viewerRevision, setViewerRevision] = useState(0);
  const automaticConnectionRetry = useRef(0);
  useEffect(() => {
    automaticConnectionRetry.current = 0;
  }, [scanId]);
  const [panoramaRenderFailed, setPanoramaRenderFailed] = useState(false);
  const panoramaRenderFailedRef = useRef(panoramaRenderFailed);
  panoramaRenderFailedRef.current = panoramaRenderFailed;
  const [matterportMode, setMatterportMode] = useState<string>("");
  const [pendingMode, setPendingMode] = useState<
    "DOLLHOUSE" | "INSIDE" | "FLOORPLAN" | null
  >(null);
  const pendingModeRef = useRef<typeof pendingMode>(null);
  const [fullView, setFullView] = useState(false);
  const [accessibilityOpen, setAccessibilityOpen] = useState(false);
  const accessibilityOpenRef = useRef(accessibilityOpen);
  const accessibilitySession = useRef(0);
  if (accessibilityOpenRef.current !== accessibilityOpen) {
    accessibilityOpenRef.current = accessibilityOpen;
    accessibilitySession.current++;
  }
  const [guidedToursOpen, setGuidedToursOpen] = useState(false);
  const [publishedTour, setPublishedTour] =
    useState<PublishedGuidedTourManifest | null>(null);
  const [publishedLoading, setPublishedLoading] = useState(false);
  const [publishedError, setPublishedError] = useState("");
  const [publishedOptions, setPublishedOptions] = useState<
    PublishedGuidedTourOption[]
  >([]);
  const [selectedPublishedTourId, setSelectedPublishedTourId] = useState<
    string | null
  >(null);
  const publishedTourRef = useRef(publishedTour);
  publishedTourRef.current = publishedTour;
  const refreshPublishedCatalog = useRef<() => void>(() => {});
  const publishedCache = useRef(
    new Map<string, Promise<PublishedGuidedTourManifest | null>>(),
  );
  const selectedPublishedVersion = publishedOptions.find(
    (option) => option.tourId === selectedPublishedTourId,
  )?.versionId;
  useEffect(() => {
    if (!publicMode) return;
    let current = true;
    let pending: Promise<void> | undefined;
    publishedCache.current.clear();
    setPublishedTour(null);
    setPublishedOptions([]);
    setSelectedPublishedTourId(null);
    setPublishedLoading(true);
    setPublishedError("");
    const refresh = () => {
      if (pending) return pending;
      pending = listPublishedGuidedTours(String(scan.id), String(scan.model_id))
        .then((options) => {
          if (!current) return;
          setPublishedOptions(options);
          // The publication RPC orders the current default first.
          setSelectedPublishedTourId((selected) =>
            options.some((option) => option.tourId === selected)
              ? selected
              : options[0]?.tourId || null,
          );
          for (const version of publishedCache.current.keys())
            if (!options.some((option) => option.versionId === version))
              publishedCache.current.delete(version);
        })
        .catch(() => {
          if (current && !publishedTourRef.current)
            setPublishedError(
              "The guided tour is temporarily unavailable. You can continue exploring the space.",
            );
        })
        .finally(() => {
          pending = undefined;
        });
      return pending;
    };
    refreshPublishedCatalog.current = () => {
      void refresh();
    };
    void refresh().finally(() => {
      if (current) setPublishedLoading(false);
    });
    return () => {
      current = false;
      refreshPublishedCatalog.current = () => {};
    };
  }, [publicMode, scan.id, scan.model_id]);
  useEffect(() => {
    if (!publicMode || !guidedToursOpen) return;
    const refresh = () => {
      if (!document.hidden) refreshPublishedCatalog.current();
    };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [publicMode, guidedToursOpen]);
  useEffect(() => {
    if (
      !publicMode ||
      !guidedToursOpen ||
      !selectedPublishedTourId ||
      !selectedPublishedVersion
    )
      return;
    let current = true;
    setPublishedLoading(true);
    setPublishedTour(null);
    setPublishedError("");
    let request = publishedCache.current.get(selectedPublishedVersion);
    if (!request) {
      request = loadPublishedGuidedTour(
        String(scan.id),
        String(scan.model_id),
        selectedPublishedVersion,
        selectedPublishedTourId,
      );
      publishedCache.current.set(selectedPublishedVersion, request);
    }
    void request
      .then((tour) => {
        if (current) setPublishedTour(tour);
        if (!tour) publishedCache.current.delete(selectedPublishedVersion);
      })
      .catch(() => {
        publishedCache.current.delete(selectedPublishedVersion);
        if (current)
          setPublishedError(
            "The guided tour is temporarily unavailable. You can continue exploring the space.",
          );
      })
      .finally(() => {
        if (current) setPublishedLoading(false);
      });
    return () => {
      current = false;
    };
  }, [
    publicMode,
    guidedToursOpen,
    scan.id,
    scan.model_id,
    selectedPublishedTourId,
    selectedPublishedVersion,
  ]);
  const [tourEquipment, setTourEquipment] = useState<Row | null>(null);
  const [tourEquipmentGroup, setTourEquipmentGroup] = useState<Row[]>([]);
  const previewMode = useRef(tourPreview);
  previewMode.current = tourPreview;
  const [destinationMotion, setDestinationMotion] = useState<{
    phase: "traveling" | "looking" | "ready";
    label: string;
  } | null>(null);
  const destinationRequest = useRef<{ play?: () => void } | null>(null);
  const handledFocusRequest = useRef<number | undefined>(undefined);
  const [revealedRoomRequest, setRevealedRoomRequest] = useState<{
    spaceId: string;
    requestId: number;
  }>();
  const pendingFocus = useRef({
    spaceId: focusSpaceId,
    requestId: focusRequestId,
    cinematic: cinematicRoomFocus,
  });
  pendingFocus.current = {
    spaceId: focusSpaceId,
    requestId: focusRequestId,
    cinematic: cinematicRoomFocus,
  };
  function stopDestinationMotion() {
    destinationRequest.current = null;
    setDestinationMotion(null);
  }
  const guidedToursOpenRef = useRef(guidedToursOpen);
  const guidedTourSession = useRef(0);
  guidedToursOpenRef.current = guidedToursOpen;
  useEffect(
    () => () => {
      guidedToursOpenRef.current = false;
      guidedTourSession.current++;
      accessibilityOpenRef.current = false;
      accessibilitySession.current++;
    },
    [],
  );
  function closeGuidedTours() {
    setTourEquipment(null);
    setTourEquipmentGroup([]);
    guidedToursOpenRef.current = false;
    guidedTourSession.current++;
    setGuidedToursOpen(false);
    if (!publicMode) {
      setSelectedPublishedTourId(null);
      setPublishedTour(null);
    }
  }
  function openGuidedTours() {
    if (authoringActive.current || (tourPreview && guidedToursOpenRef.current))
      return;
    stopDestinationMotion();
    if (!active) onActivateView?.();
    if (draftNarratedPreview) preloadDraftGuidedTourPanel();
    else if (publicMode) preloadPublishedGuidedTourPanel();
    else preloadGuidedPanel(tourPreview);
    setTourEquipment(null);
    guidedTourSession.current++;
    guidedToursOpenRef.current = true;
    onTourOpen?.();
    setGuidedToursOpen(true);
  }
  useEffect(() => {
    if (!tourPreview || !active) return;
    const open = () => openGuidedTours();
    const close = () => closeGuidedTours();
    window.addEventListener("connectlabs:open-guided-tour", open);
    window.addEventListener("connectlabs:close-guided-tour", close);
    return () => {
      window.removeEventListener("connectlabs:open-guided-tour", open);
      window.removeEventListener("connectlabs:close-guided-tour", close);
    };
  }, [tourPreview, active]);
  const [edit, setEdit] = useState(false),
    [workflow, setWorkflow] = useState<"create" | "existing" | "move" | null>(
      null,
    ),
    [position, setPosition] = useState<Position | null>(null),
    [selectedSpace, setSelectedSpace] = useState(""),
    [moving, setMoving] = useState(""),
    [busy, setBusy] = useState(false),
    [popup, setPopup] = useState<Row | null>(null);
  const authoring =
    adminPreview &&
    (edit ||
      placing ||
      equipmentPlacement ||
      !!viewpointSpaceId ||
      !!equipmentViewpointId);
  const authoringActive = useRef(authoring);
  authoringActive.current = authoring;
  useEffect(() => {
    onAuthoringChange?.(authoring);
    return () => onAuthoringChange?.(false);
  }, [authoring, onAuthoringChange]);
  useEffect(() => {
    if (authoring) {
      navigationVersion.current++;
      arrivalTransition.cancel();
      pendingModeRef.current = null;
      setPendingMode(null);
      stopDestinationMotion();
      closeGuidedTours();
      setAccessibilityOpen(false);
    }
  }, [authoring]);
  const autoOpenedDraftTour = useRef("");
  const autoOpenDraftKey = fullDraftTourPreview ? String(scanId) : "";
  useEffect(() => {
    if (!autoOpenDraftKey) {
      autoOpenedDraftTour.current = "";
      return;
    }
    if (
      !active ||
      authoring ||
      autoOpenedDraftTour.current === autoOpenDraftKey
    )
      return;
    autoOpenedDraftTour.current = autoOpenDraftKey;
    openGuidedTours();
  }, [active, authoring, autoOpenDraftKey]);
  const [roomSearch, setRoomSearch] = useState("");
  const [skippedSpaces, setSkippedSpaces] = useState<string[]>([]);
  const [configuredThisSession, setConfiguredThisSession] = useState(0);
  const cameraPose = useRef<MpSdk.Camera.Pose | null>(null);
  const floorplanZoom = useRef(experienceNavigation ? 3 : 5);
  const [overviewFitRequest, setOverviewFitRequest] = useState(0);
  const currentSweep = useRef<MpSdk.Sweep.ObservableSweepData | null>(null);
  const sweeps = useRef<MpSdk.Sweep.ObservableSweepData[]>([]);
  const [sweepsReady, setSweepsReady] = useState(false);
  const tourData = useRef(data);
  tourData.current = data;
  const tourScan = useRef(scan);
  tourScan.current = scan;
  const tourSourceValidation = useRef<{
    data: Data;
    scan: Row;
    draft: typeof tourDraft;
    results: Map<string, boolean>;
  } | null>(null);
  const arrivalCallback = useRef(onRoomArrival);
  arrivalCallback.current = onRoomArrival;
  const equipmentArrivalCallback = useRef(onEquipmentArrival);
  equipmentArrivalCallback.current = onEquipmentArrival;
  const arrivedRoom = useRef("");
  const [reachedEquipmentId, setReachedEquipmentId] = useState("");
  const reachedEquipment = useRef<{
    id: string;
    sweepId: string;
    targetKey: string;
  } | null>(null);
  function equipmentArrivalKey(item: Row) {
    return JSON.stringify([
      item.matterport_tag_id,
      item.position_x,
      item.position_y,
      item.position_z,
      item.viewpoint_sweep_id,
      item.viewpoint_model_id,
      item.viewpoint_rotation_x,
      item.viewpoint_rotation_y,
    ]);
  }
  function reportEquipmentArrival(id: string, state?: "unavailable") {
    const ready =
      !!id &&
      state !== "unavailable" &&
      panoramaReady({
        pose: cameraPose.current,
        current: currentSweep.current,
        sweeps: sweeps.current,
      });
    const item = ready
      ? equipmentData.current.find((candidate) => candidate.id === id)
      : undefined;
    reachedEquipment.current =
      ready && item && currentSweep.current
        ? {
            id,
            sweepId: currentSweep.current.id,
            targetKey: equipmentArrivalKey(item),
          }
        : null;
    setReachedEquipmentId(reachedEquipment.current?.id || "");
    const confirmed = !!reachedEquipment.current;
    const unavailable = state === "unavailable" || (!!id && !confirmed);
    equipmentArrivalCallback.current?.(
      confirmed || unavailable ? id : "",
      unavailable ? "unavailable" : undefined,
    );
  }
  function clearReachedLocations() {
    if (arrivedRoom.current) {
      arrivedRoom.current = "";
      arrivalCallback.current?.("");
    }
    reportEquipmentArrival("");
  }
  function validateReachedLocations() {
    const observation = {
      pose: cameraPose.current,
      current: currentSweep.current,
      sweeps: sweeps.current,
    };
    if (arrivedRoom.current) {
      const target = roomViewpoint(
        tourData.current,
        tourScan.current,
        arrivedRoom.current,
      );
      if (!target || !panoramaReady(observation, String(target.sweep_id))) {
        arrivedRoom.current = "";
        arrivalCallback.current?.("");
      }
    }
    const equipment = reachedEquipment.current;
    if (equipment && !panoramaReady(observation, equipment.sweepId))
      reportEquipmentArrival("");
  }
  const [viewpointDraft, setViewpointDraft] = useState<Record<
    string,
    unknown
  > | null>(null);
  const viewpointSaving = useRef(false);
  const viewpointPanel = useRef<HTMLDivElement>(null);
  const viewpointContext = useRef({ spaceId: viewpointSpaceId, scanId });
  viewpointContext.current = { spaceId: viewpointSpaceId, scanId };
  const [viewpointError, setViewpointError] = useState("");
  const [savedViewpointRoomId, setSavedViewpointRoomId] = useState("");
  const viewpointReady = !!sdk && sdkPhase === "ready" && active && !publicMode;
  const equipmentViewpointItem = data.equipment.find(
    (item) =>
      item.id === equipmentViewpointId &&
      item.scan_id === scan.id &&
      item.model_id === scan.model_id,
  );
  useEffect(() => {
    if (!equipmentViewpointId) return;
    closeEditing();
    setPopup(null);
    setEquipmentCard(null);
    closeGuidedTours();
    stopDestinationMotion();
    navigationVersion.current++;
  }, [equipmentViewpointId]);
  useEffect(() => {
    if (!active) {
      setPopup(null);
      setEquipmentCard(null);
      setAccessibilityOpen(false);
      closeGuidedTours();
    }
  }, [active]);
  function closeEditing() {
    setEdit(false);
    setWorkflow(null);
    setPlacing(false);
    setPicking(false);
    setPosition(null);
    setMoving("");
    setSelectedSpace("");
    setRoomSearch("");
    setNotice("");
  }
  const [navigating, setNavigating] = useState(false);
  const navigationLock = useRef(false);
  const navigationContext = useRef({ sdk, active });
  navigationContext.current = { sdk, active };
  const navigationVersion = useRef(0);
  useLayoutEffect(() => {
    navigationContext.current = { sdk, active };
    return () => {
      navigationVersion.current++;
      navigationContext.current = { sdk: null, active: false };
    };
  }, [sdk, active]);
  const [panoramaWarming, setPanoramaWarming] = useState(
    experienceNavigation && initialOverview === "INSIDE",
  );
  const [arrivalSurface, setArrivalSurface] =
    useState<PanoramaTransitionSurface>({ phase: "idle" });
  useEffect(() => {
    if (!publicMode) return;
    protectExperience(
      "viewer-motion",
      navigating ||
        (Boolean(destinationMotion) && destinationMotion?.phase !== "ready") ||
        arrivalSurface.phase !== "idle",
    );
    return () => protectExperience("viewer-motion", false);
  }, [
    publicMode,
    navigating,
    destinationMotion,
    arrivalSurface.phase,
    protectExperience,
  ]);
  const sdkReadyAt = useMemo(() => performance.now(), [sdk]);
  const arrivalTransition = useMemo(
    () =>
      createPanoramaTransition({
        capture: async () => {
          if (
            !sdk ||
            // A freshly connected source can still be streaming soft tiles.
            // Keep the sharp reception photograph rather than freezing those.
            performance.now() - sdkReadyAt < 1000 ||
            !host.current ||
            !panoramaReady({
              pose: cameraPose.current,
              current: currentSweep.current,
              sweeps: sweeps.current,
            })
          )
            return undefined;
          const monitor = createPanoramaRenderHealthMonitor(sdk.Renderer);
          try {
            if ((await monitor.sample()).state !== "visible") return undefined;
            const bounds = host.current.getBoundingClientRect();
            return capturePanoramaFrame(sdk.Renderer, {
              width: bounds.width,
              height: bounds.height,
              pixelRatio: window.devicePixelRatio,
            });
          } finally {
            monitor.dispose();
          }
        },
        present: setArrivalSurface,
        arrivalWarmupMs: 0,
        holdBeforeCapture: true,
      }),
    [sdk, sdkReadyAt],
  );
  useEffect(() => () => arrivalTransition.dispose(), [arrivalTransition]);
  useEffect(() => {
    if (!active) arrivalTransition.cancel();
  }, [active, arrivalTransition]);
  const initialWarmingVersion = useRef(0);
  const initialWarmingCancelledForScan = useRef("");
  async function waitForEquipmentView(item: Row, isCurrent: () => boolean) {
    const deadline = performance.now() + 8000;
    while (isCurrent()) {
      if (
        equipmentFocusPoseReady(
          item,
          cameraPose.current,
          currentSweep.current,
          nearestEquipmentSweep(item, sweeps.current),
        )
      )
        return true;
      if (performance.now() >= deadline) return false;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 32));
    }
    return false;
  }
  function revealNativeMovement() {
    // Explicit navigation takes over from the initial streaming allowance.
    // Deliberate room travel is covered separately until its image is ready.
    initialWarmingVersion.current++;
    initialWarmingCancelledForScan.current = scanId;
    setPanoramaWarming(false);
  }
  async function acquireNavigation(
    isCurrent: () => boolean,
    preserveArrival = false,
  ) {
    if (panoramaRenderFailedRef.current) return false;
    // The public SDK cannot cancel an issued move. Serialize its completion
    // before the newest selection takes over, and drop superseded requests.
    while (navigationLock.current && isCurrent())
      await new Promise<void>((resolve) => window.setTimeout(resolve, 32));
    if (!isCurrent()) return false;
    navigationLock.current = true;
    setNavigating(true);
    if (!preserveArrival) clearReachedLocations();
    return true;
  }
  function releaseNavigation(owner: MpSdk) {
    if (navigationContext.current.sdk !== owner) return;
    navigationLock.current = false;
    setNavigating(false);
  }
  function reloadViewer() {
    if (!active) onActivateView?.();
    automaticConnectionRetry.current = 0;
    // Recreate only the failed provider connection. Keep the directory, floor,
    // selected POI, filters and the rest of the experience in place.
    stopDestinationMotion();
    navigationVersion.current++;
    initialWarmingVersion.current++;
    initialWarmingCancelledForScan.current = "";
    clearReachedLocations();
    closeGuidedTours();
    setSdk(null);
    setLoaded(false);
    setTimedOut(false);
    setIframeFailed(false);
    setRecoveryDismissed(false);
    setPanoramaRenderFailed(false);
    panoramaRenderFailedRef.current = false;
    setPanoramaWarming(
      experienceNavigation &&
        initialOverviewRef.current === "INSIDE" &&
        initialWarmingCancelledForScan.current !== scanId,
    );
    setSdkPhase(key ? "connecting" : "native");
    setNativeLocation(null);
    setUseSdk(true);
    setNotice("");
    setViewerRevision((revision) => revision + 1);
  }
  async function navigateEquipmentView(item: Row, isCurrent: () => boolean) {
    if (!sdk || (!hasEquipmentPosition(item) && !equipmentViewpoint(item)))
      return false;
    const point = nearestEquipmentSweep(item, sweeps.current);
    if (!point) return false;
    revealNativeMovement();
    const arrived = await navigateTourViewpoint(
      sdk,
      equipmentViewpoint(item) || { id: String(item.id), sweep_id: point.id },
      sweeps.current,
      {
        purpose: "poi",
        avoidMeshTravel: true,
        fromSweepId: currentSweep.current?.id,
        isCurrent,
        reducedMotion,
        getCurrentSweep: () => currentSweep.current,
        getCameraPose: () => cameraPose.current,
        focusAnchor: equipmentViewpoint(item)
          ? undefined
          : {
              x: Number(item.position_x),
              y: Number(item.position_y),
              z: Number(item.position_z),
            },
      },
    );
    return arrived && (await waitForEquipmentView(item, isCurrent));
  }
  const tourPanorama = useRef<{
    stopId: string;
    sweepId: string;
  } | null>(null);
  useEffect(() => {
    if (!experienceNavigation) return;
    const pauseForManualView = () => {
      if (document.activeElement !== iframe.current) return;
      window.dispatchEvent(new Event("connectlabs:manual-viewer-navigation"));
      // Visitor camera input takes priority over any queued POI/tour shot.
      // The in-flight provider command still owns the lock until it settles.
      if (destinationRequest.current) stopDestinationMotion();
      if (navigationLock.current && !guidedToursOpenRef.current)
        navigationVersion.current++;
      if (guidedToursOpenRef.current)
        window.dispatchEvent(new CustomEvent("connectlabs:tour-interaction"));
    };
    window.addEventListener("blur", pauseForManualView);
    return () => {
      window.removeEventListener("blur", pauseForManualView);
    };
  }, [experienceNavigation]);
  // Invalidate old navigation before a newly mounted tour's passive auto-start
  // effect runs. A passive invalidation here can cancel that fresh request in
  // the same React commit, before its first SDK command is issued.
  useLayoutEffect(() => {
    navigationVersion.current++;
    stopDestinationMotion();
  }, [
    sdk,
    active,
    sdkPhase,
    focusSpaceId,
    focusRequestId,
    focusEquipmentTagId,
  ]);
  useEffect(() => {
    if (!active || sdkPhase !== "ready") clearReachedLocations();
    if (!active) {
      pendingModeRef.current = null;
      setPendingMode(null);
    }
  }, [active, sdkPhase]);
  const renderMonitor = useMemo(
    () => (sdk ? createPanoramaRenderHealthMonitor(sdk.Renderer) : null),
    [sdk],
  );
  useEffect(() => {
    if (
      !experienceNavigation ||
      authoring ||
      !active ||
      !sdk ||
      sdkPhase !== "ready" ||
      navigating ||
      !renderMonitor
    )
      return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let capture = "";
    let nextCheck = 0;
    let blankSamples = 0;
    const observe = () => ({
      pose: cameraPose.current,
      current: currentSweep.current,
      sweeps: sweeps.current,
    });
    const viewKey = () => {
      const pose = cameraPose.current;
      return JSON.stringify([
        currentSweep.current?.id,
        ...[
          pose?.position.x,
          pose?.position.y,
          pose?.position.z,
          pose?.rotation.x,
          pose?.rotation.y,
        ].map((value) =>
          typeof value === "number" ? Math.round(value * 100) / 100 : null,
        ),
      ]);
    };
    const current = () =>
      !controller.signal.aborted &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active;
    const tick = async () => {
      if (!current()) return;
      try {
        const observation = observe();
        if (
          document.hidden ||
          navigationLock.current ||
          !panoramaReady(observation)
        ) {
          capture = "";
          blankSamples = 0;
          return;
        }
        const now = performance.now();
        const sweepId = observation.current!.id;
        const key = viewKey();
        if (capture !== key) {
          capture = key;
          blankSamples = 0;
          // Never interpret a native fade or initial streaming as a failure.
          nextCheck = now + 5000;
        }
        if (now < nextCheck) return;
        const result = await renderMonitor.sample(controller.signal);
        if (
          !current() ||
          document.hidden ||
          navigationLock.current ||
          currentSweep.current?.id !== sweepId ||
          viewKey() !== key ||
          !panoramaReady(observe(), sweepId)
        )
          return;
        blankSamples = result.state === "blank" ? blankSamples + 1 : 0;
        if (blankSamples >= 2) {
          panoramaRenderFailedRef.current = true;
          navigationVersion.current++;
          setPanoramaRenderFailed(true);
          clearReachedLocations();
          closeGuidedTours();
          setSdkPhase("unavailable");
          return;
        }
        // Snapshot availability is not proof of visibility. An unsupported or
        // timed-out read is inconclusive; the manual reload remains available.
        nextCheck = performance.now() + (blankSamples ? 2000 : 30000);
      } finally {
        if (current()) timer = setTimeout(() => void tick(), 1000);
      }
    };
    timer = setTimeout(() => void tick(), 1000);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    experienceNavigation,
    active,
    sdk,
    sdkPhase,
    navigating,
    renderMonitor,
    authoring,
  ]);
  useEffect(() => {
    validateReachedLocations();
  }, [data.room_viewpoints, data.equipment]);
  const currentRoomSelection = useRef(selectedSpaceId);
  currentRoomSelection.current = selectedSpaceId;
  const roomOccludedCallback = useRef(onRoomOccluded);
  roomOccludedCallback.current = onRoomOccluded;
  const fitViewport = useOverviewFit({
    sdk,
    mode: matterportMode,
    hostRef: host,
    viewportOcclusions,
    active,
    locked:
      navigating ||
      busy ||
      edit ||
      placing ||
      Boolean(viewpointSpaceId) ||
      (publicMode && Boolean(popup)),
    floorplanZoom,
    requestVersion: overviewFitRequest,
    refitOnOcclusionChange: !publicMode,
  });
  useEffect(() => {
    setViewpointDraft(null);
    setViewpointError("");
    if (viewpointSpaceId) {
      setSavedViewpointRoomId("");
      closeEditing();
      setPopup(null);
      setEquipmentCard(null);
      viewpointPanel.current?.focus({ preventScroll: true });
    }
  }, [viewpointSpaceId, scanId]);
  const latestPosition = useRef<Position | null>(null),
    callbacks = useRef({ onDetails });
  callbacks.current = { onDetails };
  const nativeTagsCallback = useRef(onNativeTags);
  const equipmentSelectCallback = useRef(onEquipmentSelect);
  equipmentSelectCallback.current = onEquipmentSelect;
  const equipmentData = useRef(data.equipment);
  equipmentData.current = data.equipment;
  const [nativeEquipmentTags, setNativeEquipmentTags] = useState<Row[]>([]);
  const [equipmentCard, setEquipmentCard] = useState<Row | null>(null);
  const shownEquipmentId =
    active && !equipmentPlacement ? equipmentCard?.id : undefined;
  useEffect(() => {
    if (shownEquipmentId) onEquipmentDetailsOpen?.();
  }, [shownEquipmentId, onEquipmentDetailsOpen]);
  const nativeEquipmentSelection = useRef("");
  const customEquipmentIds = useRef(new Set<string>());
  nativeTagsCallback.current = onNativeTags;
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !accessibilityOpen && !guidedToursOpen)
        setPopup(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [accessibilityOpen, guidedToursOpen]);
  useEffect(() => {
    if (!edit) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !accessibilityOpen && !guidedToursOpen)
        closeEditing();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [edit, accessibilityOpen, guidedToursOpen]);
  useEffect(() => {
    if (detailsOpen || placing) setPopup(null);
    if (detailsOpen) {
      setEquipmentCard(null);
      setEdit(false);
      setPlacing(false);
      setNotice("");
    }
  }, [detailsOpen, placing]);
  useEffect(() => {
    if (!equipmentPlacement) return;
    closeEditing();
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancelEquipmentPlacement?.();
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [equipmentPlacement]);
  useEffect(() => {
    if (!publicMode || !notice || viewerUnavailable) return;
    const timer = window.setTimeout(
      () => setNotice((current) => (current === notice ? "" : current)),
      3000,
    );
    return () => window.clearTimeout(timer);
  }, [notice, publicMode, viewerUnavailable]);
  useEffect(() => {
    if (publicMode || !sdk?.Settings?.update) return;
    void sdk.Settings.update("labels", false).catch((error) =>
      setNotice(
        `Matterport labels could not be hidden: ${sdkError(error, key)}`,
      ),
    );
  }, [sdk, key, publicMode]);
  useEffect(() => {
    if (
      publicMode &&
      (!selectedSpaceId || (popup && popup.id !== selectedSpaceId))
    )
      setPopup(null);
  }, [publicMode, selectedSpaceId, popup?.id]);
  useEffect(() => {
    if (popup && visibleSpaceIds && !visibleSpaceIds.includes(popup.id))
      setPopup(null);
  }, [visibleSpaceIds]);
  const popupMarker = data.markers.find(
    (marker) =>
      marker.scan_id === scanId &&
      marker.space_id === popup?.id &&
      marker.visible,
  );
  const popupMarkerPosition = popupMarker
    ? {
        x: Number(popupMarker.position_x),
        y: Number(popupMarker.position_y),
        z: Number(popupMarker.position_z),
      }
    : null;
  useEffect(() => {
    if (!viewerStarted) return;
    if (!webglSupported) {
      console.info("connectlabs.viewer", {
        event: "fallback",
        reason: "webgl-unavailable",
      });
      setSdkPhase("unavailable");
      return;
    }
    if (publicMode)
      console.info("connectlabs.viewer", { event: "initialization-start" });
    let disposed = false;
    const controller = new AbortController();
    const subscriptions: { cancel: () => void }[] = [];
    let connection: { sdk: MpSdk; dispose: () => void } | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    setLoaded(false);
    setTimedOut(false);
    setPanoramaRenderFailed(false);
    panoramaRenderFailedRef.current = false;
    setPanoramaWarming(
      experienceNavigation &&
        initialOverviewRef.current === "INSIDE" &&
        initialWarmingCancelledForScan.current !== scanId,
    );
    setSdk(null);
    navigationLock.current = false;
    setNavigating(false);
    cameraPose.current = null;
    currentSweep.current = null;
    arrivedRoom.current = "";
    reportEquipmentArrival("");
    arrivalCallback.current?.("");
    sweeps.current = [];
    setSweepsReady(false);
    setMatterportMode("");
    // Preserve a mode chosen while the deferred frame was starting.
    floorplanZoom.current = experienceNavigation ? 3 : 5;
    setCanPlace(false);
    setEdit(false);
    setWorkflow(null);
    setPlacing(false);
    setPosition(null);
    setSdkPhase(key && useSdk ? "connecting" : "native");
    setNotice("");
    setSavedViewpointRoomId("");
    nativeTagsCallback.current?.([]);
    setNativeEquipmentTags([]);
    setTourEquipment(null);
    const timer = window.setTimeout(() => {
      if (!disposed) setTimedOut(true);
    }, 45000);
    if (key && useSdk && iframe.current) {
      connectMatterport(iframe.current, key, controller.signal)
        .then(async (connected) => {
          connection = connected;
          if (disposed) {
            connected.dispose();
            return;
          }
          const api = connected.sdk;
          if (!api.Tag?.add || !api.Tag?.openTags)
            throw new Error("This model does not provide the custom Tag APIs.");
          let modelFailed = false;
          if (api.App?.state?.subscribe)
            subscriptions.push(
              api.App.state.subscribe((state) => {
                if (disposed) return;
                if (state.phase === api.App.Phase.ERROR) {
                  modelFailed = true;
                  setSdkPhase("unavailable");
                  setNotice(
                    "The 3D walkthrough could not continue. Retry the experience or continue using Search Spaces.",
                  );
                } else if (
                  modelFailed &&
                  state.phase === api.App.Phase.PLAYING
                ) {
                  modelFailed = false;
                  const recovered = () => {
                    if (
                      disposed ||
                      modelFailed ||
                      panoramaRenderFailedRef.current
                    )
                      return;
                    setSdk(api);
                    setSdkPhase("ready");
                    setPanoramaWarming(false);
                    setNotice("");
                  };
                  if (
                    experienceNavigation &&
                    initialOverviewRef.current === "INSIDE"
                  )
                    void waitForPanorama(
                      () => ({
                        pose: cameraPose.current,
                        current: currentSweep.current,
                        sweeps: sweeps.current,
                      }),
                      () => !disposed && !modelFailed,
                    ).then((ready) => {
                      if (ready) recovered();
                    });
                  else recovered();
                }
              }),
            );
          if (api.Floor?.data)
            subscriptions.push(
              api.Floor.data.subscribe({
                onCollectionUpdated: (collection) =>
                  setModelFloors(
                    Object.values(collection)
                      .filter(
                        (f) =>
                          typeof f.id === "string" &&
                          typeof f.name === "string" &&
                          Number.isFinite(f.sequence),
                      )
                      .map((f) => ({
                        id: f.id,
                        name: f.name,
                        sequence: f.sequence,
                      }))
                      .sort((a, b) => a.sequence - b.sequence),
                  ),
              }),
            );
          if (api.Tag?.data)
            subscriptions.push(
              api.Tag.data.subscribe({
                onCollectionUpdated: (collection) => {
                  if (disposed) return;
                  const tags = Object.values(collection)
                    .map((tag) =>
                      nativeTagCandidate(
                        tag as unknown as Record<string, unknown>,
                        String(scan.model_id || ""),
                      ),
                    )
                    .filter((tag) => Boolean(tag.matterport_tag_id));
                  setNativeEquipmentTags(tags);
                  nativeTagsCallback.current?.(tags);
                },
              }),
            );
          const kioskViewerActivity = createKioskViewerActivityObserver({
            enabled: publicMode,
            onActivity: () => {
              if (!navigationLock.current && !guidedToursOpenRef.current)
                window.dispatchEvent(new Event("connectlabs:viewer-activity"));
            },
          });
          if (api.Camera?.pose)
            subscriptions.push(
              api.Camera.pose.subscribe((p) => {
                cameraPose.current = p;
                validateReachedLocations();
                kioskViewerActivity(p);
              }),
            );
          if (api.Sweep?.current)
            subscriptions.push(
              api.Sweep.current.subscribe((s) => {
                currentSweep.current = s;
                validateReachedLocations();
                if (
                  s.id &&
                  previewMode.current &&
                  guidedToursOpenRef.current &&
                  !navigationLock.current &&
                  tourPanorama.current &&
                  ![s.id, s.sid, s.uuid].includes(tourPanorama.current.sweepId)
                ) {
                  window.dispatchEvent(
                    new CustomEvent("connectlabs:tour-interaction", {
                      detail: { revisit: true },
                    }),
                  );
                }
              }),
            );
          if (api.Sweep?.data)
            subscriptions.push(
              api.Sweep.data.subscribe({
                onCollectionUpdated: (collection) => {
                  if (disposed) return;
                  sweeps.current = Object.values(collection);
                  validateReachedLocations();
                  setSweepsReady(sweeps.current.length > 0);
                },
              }),
            );
          if (api.Mode?.current)
            subscriptions.push(
              api.Mode.current.subscribe((mode) => {
                setMatterportMode(mode === null ? "" : String(mode));
                if (mode !== api.Mode.Mode.INSIDE) clearReachedLocations();
                if (
                  previewMode.current &&
                  (mode === api.Mode.Mode.DOLLHOUSE ||
                    mode === api.Mode.Mode.FLOORPLAN)
                )
                  window.dispatchEvent(
                    new CustomEvent("connectlabs:tour-interaction", {
                      detail: { revisit: true },
                    }),
                  );
              }),
            );
          const pointer = !!api.Pointer?.intersection;
          const raycast = !!api.Renderer?.getWorldPositionData;
          setCanPlace(pointer || raycast);
          if (pointer)
            subscriptions.push(
              api.Pointer.intersection.subscribe((value) => {
                if (
                  value.object === api.Pointer.Colliders.MODEL &&
                  validPosition(value.position)
                )
                  latestPosition.current = { ...value.position };
              }),
            );
          if (!pointer && !raycast)
            setNotice(
              "Custom markers can be viewed, but this model does not provide surface capture for editing.",
            );
          if (
            experienceNavigation &&
            api.Mode?.moveTo &&
            !pendingModeRef.current
          )
            await api.Mode.moveTo(
              api.Mode.Mode[initialOverviewRef.current],
            ).catch(() => {
              setNotice(
                "The 3D viewer could not open its initial view. Please try again.",
              );
            });
          if (experienceNavigation && initialOverviewRef.current === "INSIDE") {
            const ready = await waitForPanorama(
              () => ({
                pose: cameraPose.current,
                current: currentSweep.current,
                sweeps: sweeps.current,
              }),
              () => !disposed && !modelFailed,
            );
            if (disposed) return;
            if (!ready)
              throw new Error(
                "The photographic walkthrough did not settle at an enabled scan position.",
              );
            // A settled camera can still have the provider's blank renderer.
            // Keep the reception visible only while a real readback is blank;
            // successful output no longer incurs an arbitrary five-second wait.
            const initialRender = createPanoramaRenderHealthMonitor(
              api.Renderer,
            );
            try {
              const image = await waitForPanoramaImage(
                initialRender,
                () => !disposed && !modelFailed,
                controller.signal,
              );
              if (disposed || modelFailed) return;
              if (image.state === "blank") {
                panoramaRenderFailedRef.current = true;
                setPanoramaRenderFailed(true);
                throw new Error("The 3D image is not displaying.");
              }
            } finally {
              initialRender.dispose();
            }
          }
          // Finish the initial overview before accepting a saved-space move;
          // otherwise the late overview transition can override that click.
          if (disposed) return;
          setSdk(api);
          if (!modelFailed) setSdkPhase("ready");
          setPanoramaWarming(false);
          setLoaded(true);
          setTimedOut(false);
          if (publicMode)
            console.info("connectlabs.viewer", { event: "sdk-connected" });
        })
        .catch((error) => {
          if (!disposed) {
            if (
              !publicMode &&
              matterportFailure(error) === "network-or-model-timeout" &&
              automaticConnectionRetry.current < 1
            ) {
              automaticConnectionRetry.current++;
              setTimedOut(false);
              reconnectTimer = setTimeout(() => {
                if (!disposed) setViewerRevision((revision) => revision + 1);
              }, 500);
              return;
            }
            pendingModeRef.current = null;
            setPendingMode(null);
            setSdkPhase("unavailable");
            const failure = matterportFailure(error);
            if (publicMode)
              console.info("connectlabs.viewer", {
                event: "initialization-failed",
                reason: failure,
              });
            const publicNotice =
              failure === "model-unavailable"
                ? "This 3D walkthrough is not currently available. The published Spaces directory remains available."
                : failure === "origin-not-allowed"
                  ? "The 3D Viewer is not authorized for this website. The published Spaces directory remains available."
                  : failure === "network-or-model-timeout"
                    ? "The 3D walkthrough is unavailable. Check your connection or open the original viewer to confirm the model is shared."
                    : "The 3D Viewer could not start the walkthrough. The published Spaces directory remains available.";
            setNotice(
              publicMode
                ? publicNotice
                : failure === "model-unavailable"
                  ? "The 3D model is unavailable. Confirm that the space is active and its sharing is Unlisted or Public."
                  : failure === "origin-not-allowed"
                    ? `The 3D Viewer SDK key does not authorize ${window.location.origin}. Add this exact origin in the provider's developer console.`
                    : failure === "network-or-model-timeout"
                      ? "The 3D model or Viewer SDK was not available before the connection check ended. Open the original viewer to distinguish model sharing from a network failure."
                      : "3D Viewer SDK unavailable: " + sdkError(error, key),
            );
          }
        });
    } else
      setNotice(
        key
          ? "Native viewer enabled. Custom markers require an accepted SDK key."
          : "Add a 3D Viewer SDK application key to enable custom markers. The native 3D Viewer remains available.",
      );
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(reconnectTimer);
      subscriptions.forEach((subscription) => {
        try {
          subscription.cancel();
        } catch {
          // A provider-closed bridge must not prevent Retry from creating the
          // replacement iframe and releasing the rest of this connection.
        }
      });
      controller.abort();
      connection?.dispose();
      latestPosition.current = null;
      cameraPose.current = null;
      currentSweep.current = null;
      sweeps.current = [];
    };
  }, [
    scanId,
    original,
    key,
    useSdk,
    viewerRevision,
    viewerStarted,
    webglSupported,
  ]);
  // SDK listeners must be released in layout cleanup, before the connection
  // effect disconnects during sign-out, route changes, or model replacement.
  useLayoutEffect(() => {
    if (!sdk?.Tag?.openTags) return;
    const sub = sdk.Tag.openTags.subscribe(({ selected }) => {
      for (const id of selected) {
        const item = equipmentData.current.find(
          (row) =>
            row.scan_id === scanId &&
            row.matterport_tag_id === id &&
            (!publicMode ||
              (row.review_status === "Approved" &&
                row.public_published === true)),
        );
        if (item && customEquipmentIds.current.has(id)) {
          void sdk.Tag.close?.(id).catch(() => {});
        } else if (item) {
          nativeEquipmentSelection.current = String(item.matterport_tag_id);
          equipmentSelectCallback.current?.(item);
        }
      }
    });
    return () => {
      try {
        sub.cancel();
      } catch {
        // The embedded player may already have closed the connection.
      }
    };
  }, [sdk, scanId, publicMode]);
  useLayoutEffect(() => {
    if (
      !sdk?.Tag?.allowAction ||
      !sdk.on ||
      !sdk.off ||
      !sdk.Mattertag?.Event?.CLICK
    )
      return;
    let disposed = false;
    const controlled = new Set<string>();
    const eligible = data.equipment.filter(
      (item) =>
        item.scan_id === scanId &&
        item.visible !== false &&
        (!publicMode ||
          (item.review_status === "Approved" &&
            item.public_published === true)),
    );
    const click = (id: string) => {
      if (!controlled.has(id)) return;
      const item = eligible.find((row) => row.matterport_tag_id === id);
      if (item) {
        setPopup(null);
        setEquipmentCard(item);
        nativeEquipmentSelection.current = String(item.matterport_tag_id);
        equipmentSelectCallback.current?.(item);
      }
    };
    sdk.on(sdk.Mattertag.Event.CLICK, click);
    for (const item of eligible) {
      const id = String(item.matterport_tag_id);
      if (id.startsWith("connectlabs:")) continue;
      void sdk.Tag.allowAction(id, {
        opening: false,
        navigating: false,
        docking: false,
        sharing: false,
      })
        .then(() => {
          if (disposed) {
            void sdk.Tag.allowAction(id, {
              opening: true,
              navigating: true,
              docking: true,
              sharing: true,
            }).catch(() => {});
          } else {
            controlled.add(id);
            customEquipmentIds.current.add(id);
          }
        })
        .catch(() => {
          /* Unsupported tags retain their native popup only. */
        });
    }
    return () => {
      disposed = true;
      try {
        sdk.off(sdk.Mattertag.Event.CLICK, click);
      } catch {
        // The embedded player may already have closed the connection.
      }
      for (const id of controlled) {
        customEquipmentIds.current.delete(id);
        void sdk.Tag.allowAction(id, {
          opening: true,
          navigating: true,
          docking: true,
          sharing: true,
        }).catch(() => {});
      }
    };
  }, [sdk, scanId, publicMode, data.equipment]);
  useEffect(() => setEquipmentCard(null), [scanId]);
  useEffect(() => {
    if (!publicMode || !equipmentCard) return;
    const stillPublished = data.equipment.some(
      (item) =>
        item.id === equipmentCard.id &&
        item.scan_id === scanId &&
        item.review_status === "Approved" &&
        item.public_published === true &&
        item.visible !== false,
    );
    if (!stillPublished) {
      reportEquipmentArrival("");
      setEquipmentCard(null);
    } else if (reachedEquipment.current?.id === equipmentCard.id) {
      const current = data.equipment.find(
        (item) => item.id === equipmentCard.id,
      );
      if (
        !current ||
        equipmentArrivalKey(current) !== reachedEquipment.current.targetKey
      )
        reportEquipmentArrival("");
    }
  }, [publicMode, scanId, equipmentCard?.id, data.equipment]);
  const persistedEquipmentSelection = data.equipment.find(
    (item) =>
      item.scan_id === scanId && item.matterport_tag_id === focusEquipmentTagId,
  );
  const savedEquipmentTarget = nativeEquipmentForModel(
    nativeEquipmentTags,
    scan,
    data.equipment,
    data.spaces,
    publicMode,
  ).find(
    (item) =>
      item.scan_id === scanId &&
      (item.matterport_tag_id === focusEquipmentTagId ||
        item.id === persistedEquipmentSelection?.id),
  );
  const nativeEquipmentTarget = nativeEquipmentTags.find(
    (tag) =>
      tag.matterport_tag_id ===
      (savedEquipmentTarget?.matterport_tag_id || focusEquipmentTagId),
  );
  const equipmentTarget = savedEquipmentTarget
    ? {
        ...nativeEquipmentTarget,
        ...savedEquipmentTarget,
        ...(!hasEquipmentPosition(savedEquipmentTarget) &&
        nativeEquipmentTarget &&
        hasEquipmentPosition(nativeEquipmentTarget)
          ? {
              position_x: nativeEquipmentTarget.position_x,
              position_y: nativeEquipmentTarget.position_y,
              position_z: nativeEquipmentTarget.position_z,
            }
          : {}),
        source_metadata:
          nativeEquipmentTarget?.source_metadata ||
          savedEquipmentTarget.source_metadata,
      }
    : nativeEquipmentTarget;
  const equipmentTargetReady = !!equipmentTarget;
  useEffect(() => {
    reportEquipmentArrival("");
    if (panoramaRenderFailed) return;
    if (!focusEquipmentTagId) {
      if (!publicMode) nativeEquipmentSelection.current = "";
      return;
    }
    if (!active || !equipmentTargetReady || authoringActive.current) return;
    if (!publicMode && (!sdk || !sweepsReady)) return;
    const tag = equipmentTarget;
    if (!tag) return;
    const custom =
      String(tag.matterport_tag_id).startsWith("connectlabs:") ||
      customEquipmentIds.current.has(String(tag.matterport_tag_id));
    if (
      !publicMode ||
      (tag.review_status === "Approved" && tag.public_published === true)
    )
      setEquipmentCard(tag);
    if (nativeEquipmentSelection.current === focusEquipmentTagId) {
      // A pin already under the visitor's camera opens details in place.
      // A directory/shared-link selection still requests a composed approach.
      nativeEquipmentSelection.current = "";
      const point = nearestEquipmentSweep(tag, sweeps.current);
      if (
        point &&
        panoramaReady(
          {
            pose: cameraPose.current,
            current: currentSweep.current,
            sweeps: sweeps.current,
          },
          point.id,
        )
      )
        reportEquipmentArrival(String(tag.id));
      return;
    }
    nativeEquipmentSelection.current = "";
    // Published equipment details remain available before the scan connects.
    if (!sdk || !sweepsReady) return;
    let cancelled = false;
    let settleTimer: number | undefined;
    setPopup(null);
    const navigation = navigationVersion.current;
    // Workbook records can acquire a native tag and anchor when the SDK loads.
    // Check changes against the stored row rather than the resolved pose.
    const storedTarget = equipmentData.current.find(
      (item) => item.id === tag.id && item.scan_id === scanId,
    );
    const isCurrent = () => {
      if (
        cancelled ||
        navigationVersion.current !== navigation ||
        authoringActive.current ||
        navigationContext.current.sdk !== sdk ||
        !navigationContext.current.active
      )
        return false;
      if (!publicMode) return true;
      return equipmentData.current.some(
        (item) =>
          item.id === tag.id &&
          item.scan_id === scanId &&
          item.review_status === "Approved" &&
          item.public_published === true &&
          item.visible !== false &&
          (!storedTarget ||
            [
              "matterport_tag_id",
              "position_x",
              "position_y",
              "position_z",
            ].every((field) => item[field] === storedTarget[field])),
      );
    };
    const move = async () => {
      if (!(await acquireNavigation(isCurrent))) return;
      try {
        if (
          experienceNavigation &&
          (hasEquipmentPosition(tag) || equipmentViewpoint(tag))
        ) {
          if (!(await navigateEquipmentView(tag, isCurrent)))
            throw new Error("The equipment panorama did not finish arriving.");
        } else {
          await focusNativeEquipment(
            sdk,
            tag,
            isCurrent,
            sweeps.current,
            !!savedEquipmentTarget,
            !publicMode && !custom,
            reducedMotion,
          );
          if (
            hasEquipmentPosition(tag) &&
            !(await waitForEquipmentView(tag, isCurrent))
          )
            throw new Error("The equipment panorama did not finish arriving.");
        }
      } finally {
        releaseNavigation(sdk);
      }
    };
    void move()
      .then(() => {
        const deadline = performance.now() + 8000;
        const confirm = () => {
          if (!isCurrent()) return;
          const saved = equipmentData.current.find(
            (item) =>
              item.id === tag.id &&
              item.scan_id === scanId &&
              item.review_status === "Approved" &&
              item.public_published === true &&
              item.visible !== false,
          );
          if (!saved) return;
          const pose = cameraPose.current;
          const sweep = currentSweep.current;
          const expected = nearestEquipmentSweep(tag, sweeps.current);
          if (
            equipmentFocusPoseReady(tag, pose, sweep, expected) &&
            pose &&
            sweep
          ) {
            reportEquipmentArrival(String(saved.id));
          } else if (performance.now() < deadline) {
            settleTimer = window.setTimeout(confirm, 32);
          } else {
            reportEquipmentArrival(String(saved.id), "unavailable");
          }
        };
        confirm();
      })
      .catch(() => {
        // Keep the published card usable when the provider cannot focus a tag.
        if (
          isCurrent() &&
          equipmentData.current.some(
            (item) =>
              item.id === tag.id &&
              item.scan_id === scanId &&
              item.review_status === "Approved" &&
              item.public_published === true &&
              item.visible !== false,
          )
        ) {
          reportEquipmentArrival(String(tag.id), "unavailable");
        }
      });
    return () => {
      cancelled = true;
      window.clearTimeout(settleTimer);
    };
    // Metadata updates must not repeatedly move the camera to the selected tag.
  }, [
    sdk,
    active,
    focusEquipmentTagId,
    equipmentTargetReady,
    !!savedEquipmentTarget,
    sweepsReady,
    reducedMotion,
    panoramaRenderFailed,
  ]);
  const markers = data.markers.filter((m) => m.scan_id === scanId);
  const showOccupancyFooter =
    active &&
    !!onOccupancyFilterChange &&
    !!sdk?.Mode?.Mode &&
    (matterportMode === String(sdk.Mode.Mode.DOLLHOUSE) ||
      matterportMode === String(sdk.Mode.Mode.FLOORPLAN));
  const visibleMarkerCount = markers.filter(
    (marker) =>
      marker.visible &&
      (!visibleSpaceIds || visibleSpaceIds.includes(String(marker.space_id))),
  ).length;
  async function changeMatterportMode(
    mode: "DOLLHOUSE" | "INSIDE" | "FLOORPLAN",
  ) {
    if (!sdk?.Mode?.moveTo || authoringActive.current) return;
    const navigation = ++navigationVersion.current;
    const isCurrent = () =>
      navigationVersion.current === navigation &&
      !authoringActive.current &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active;
    if (!(await acquireNavigation(isCurrent))) return;
    try {
      // Finish the one issued camera move before applying the visitor's mode.
      await sdk.Mode.moveTo(sdk.Mode.Mode[mode]);
    } catch (error) {
      if (isCurrent())
        setNotice(
          publicMode
            ? "The 3D Viewer could not change the view. Please try again."
            : sdkError(error, key),
        );
    } finally {
      releaseNavigation(sdk);
    }
  }
  function requestMatterportMode(mode: "DOLLHOUSE" | "INSIDE" | "FLOORPLAN") {
    if (authoringActive.current) return;
    stopDestinationMotion();
    navigationVersion.current++;
    clearReachedLocations();
    if (mode === "FLOORPLAN") {
      closeGuidedTours();
      setAccessibilityOpen(false);
    }
    // An intentional mode choice ends the initial Inside loading cover.
    initialWarmingVersion.current++;
    initialWarmingCancelledForScan.current = scanId;
    setPanoramaWarming(false);
    if (tourPreview)
      window.dispatchEvent(
        new CustomEvent("connectlabs:tour-interaction", {
          detail: { revisit: true },
        }),
      );
    // Reframe even when Showcase already reports Floorplan. On a cold load the
    // mode can become active before its geometry is ready, and the old
    // same-mode early return left the viewer on an unframed transition image.
    if (mode === "FLOORPLAN") setOverviewFitRequest((request) => request + 1);
    if (sdkPhase === "connecting" || !active) {
      if (!active) onActivateView?.();
      pendingModeRef.current = mode;
      setPendingMode(mode);
      return;
    }
    void changeMatterportMode(mode);
  }
  useEffect(() => {
    if (!active || sdkPhase !== "ready" || !sdk?.Mode?.moveTo || !pendingMode)
      return;
    pendingModeRef.current = null;
    setPendingMode(null);
    void changeMatterportMode(pendingMode);
  }, [sdkPhase, sdk, pendingMode, active]);
  async function navigateViewport(action: ViewerDirection | "in" | "out") {
    if (!active && planNavigation) {
      if (action === "in" || action === "out")
        planNavigation.zoom(action === "in" ? 0.8 : 1.25);
      else planNavigation.pan(action);
      return;
    }
    if (!sdk || !active || authoringActive.current) return;
    stopDestinationMotion();
    closeGuidedTours();
    const version = ++navigationVersion.current;
    const isCurrent = () =>
      version === navigationVersion.current &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active;
    if (!(await acquireNavigation(isCurrent))) return;
    try {
      if (!(await stopNativeTour(sdk, isCurrent))) return;
      const pose = cameraPose.current;
      if (!pose || !isCurrent()) return;
      const inside = pose.mode === sdk.Mode.Mode.INSIDE;
      if (action === "in" || action === "out") {
        const factor = action === "in" ? 0.8 : 1.25;
        if (inside) await sdk.Camera.zoomBy(action === "in" ? 0.2 : -0.2);
        else if (pose.mode === sdk.Mode.Mode.FLOORPLAN) {
          const zoom = Math.max(
            0.3,
            Math.min(100, floorplanZoom.current * factor),
          );
          await sdk.Mode.moveTo(sdk.Mode.Mode.FLOORPLAN, {
            position: pose.position,
            rotation: pose.rotation,
            zoom,
            transition: sdk.Camera.TransitionType.INSTANT,
          });
          floorplanZoom.current = zoom;
        } else {
          const points = sweeps.current.filter((point) => point.enabled);
          if (!points.length) return;
          const center = { x: 0, y: 0, z: 0 };
          for (const axis of ["x", "y", "z"] as const)
            center[axis] =
              (Math.min(...points.map((point) => point.position[axis])) +
                Math.max(...points.map((point) => point.position[axis]))) /
              2;
          await sdk.Camera.lookAt(center, {
            offset: {
              x: (pose.position.x - center.x) * factor,
              y: (pose.position.y - center.y) * factor,
              z: (pose.position.z - center.z) * factor,
            },
            transition: reducedMotion
              ? sdk.Camera.TransitionType.INSTANT
              : sdk.Camera.TransitionType.FLY,
            transitionTime: 250,
          });
        }
      } else if (inside) {
        const direction = {
          forward: sdk.Camera.Direction.FORWARD,
          back: sdk.Camera.Direction.BACK,
          left: sdk.Camera.Direction.LEFT,
          right: sdk.Camera.Direction.RIGHT,
        }[action];
        revealNativeMovement();
        await sdk.Camera.moveInDirection(direction);
      } else {
        const yaw = (pose.rotation.y * Math.PI) / 180;
        const forward = action === "forward" ? 1 : action === "back" ? -1 : 0;
        const right = action === "right" ? 1 : action === "left" ? -1 : 0;
        await sdk.Camera.pan({
          x:
            pose.position.x +
            (right * Math.cos(yaw) - forward * Math.sin(yaw)) * 2,
          z:
            pose.position.z +
            (-right * Math.sin(yaw) - forward * Math.cos(yaw)) * 2,
        });
      }
    } catch {
      if (isCurrent())
        setNotice("The view could not move further. Try another direction.");
    } finally {
      releaseNavigation(sdk);
    }
  }
  function fullViewTarget() {
    return experienceNavigation
      ? host.current?.closest<HTMLElement>(
          ".experience-immersive, .admin-experience",
        ) || host.current
      : host.current?.closest<HTMLElement>(".workspace-stage") || host.current;
  }
  useEffect(() => {
    const sync = () => {
      const target = fullViewTarget();
      setFullView(Boolean(target && document.fullscreenElement === target));
    };
    const escape = (event: KeyboardEvent) => {
      const target = fullViewTarget();
      if (
        event.key !== "Escape" ||
        !target ||
        document.fullscreenElement !== target
      )
        return;
      // Some in-app browsers deliver Escape without handling native fullscreen.
      // Let dialogs consume it first, including when a dock hint stops bubbling.
      queueMicrotask(() => {
        const modalOpen = [
          ...document.querySelectorAll('[role="dialog"][aria-modal="true"]'),
        ].some(
          (node) =>
            node.getClientRects().length > 0 &&
            !node.closest("[hidden], [inert]"),
        );
        if (
          event.defaultPrevented ||
          modalOpen ||
          document.fullscreenElement !== target
        )
          return;
        void document.exitFullscreen().catch(() => {
          // The browser may already be completing its own Escape action.
        });
      });
    };
    sync();
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("keydown", escape, true);
    };
  }, [experienceNavigation]);
  const labelSpaceId =
    experienceNavigation &&
    mobileViewer &&
    active &&
    mobileDetailsLauncher &&
    !detailsOpen
      ? mobileDetailsSpaceId
      : undefined;
  const labelTagId = useOccupancyTags(
    sdk,
    data,
    scanId,
    visibleSpaceIds,
    (row) => {
      if (
        row &&
        (publicMode ||
          (adminPreview && mobileViewer && !authoringActive.current))
      ) {
        setPopup(null);
        onSelectSpace?.(row.id);
        if (publicMode) callbacks.current.onDetails(row);
      } else if (!detailsOpen) {
        if (row) void goToRoom(row);
        else setPopup(null);
      }
    },
    setNotice,
    key,
    labelSpaceId,
  );
  const mobileTagAnchor = useMobileTagAnchor(sdk, host, labelTagId);
  useEffect(() => {
    if (!addRequest || !editable) return;
    if (!sdk || !canPlace) {
      setNotice("");
      return;
    }
    setEdit(true);
    setPlacing(true);
    setPosition(null);
    const marker = data.markers.find(
      (m) => m.scan_id === scanId && m.space_id === moveSpaceId,
    );
    setMoving(marker?.id || "");
    setWorkflow(marker ? "move" : "create");
    setSelectedSpace(
      marker
        ? String(marker.space_id)
        : data.spaces.find((s) => s.id === moveSpaceId)?.id || "",
    );
  }, [addRequest]);
  useEffect(() => {
    if (!markerSetupRequest || !editable) return;
    if (!sdk || !canPlace) {
      setNotice("");
      return;
    }
    setEdit(true);
    setWorkflow("existing");
    setPlacing(false);
    setPosition(null);
    setMoving("");
    setSelectedSpace("");
    setRoomSearch("");
    setSkippedSpaces([]);
    setConfiguredThisSession(0);
    setNotice(
      "Select an existing room, navigate to its doorway, and capture a verified model position.",
    );
  }, [markerSetupRequest]);
  function atDestination(sweepId: string) {
    return panoramaReady(
      {
        pose: cameraPose.current,
        current: currentSweep.current,
        sweeps: sweeps.current,
      },
      sweepId,
    );
  }
  async function turnSelectedRoom(degrees: number) {
    if (!sdk?.Camera?.rotate || !selectedSpaceId || authoringActive.current)
      return;
    const target = roomViewpoint(
      tourData.current,
      tourScan.current,
      selectedSpaceId,
    );
    if (!target || !atDestination(String(target.sweep_id))) return;
    stopDestinationMotion();
    closeGuidedTours();
    const version = ++navigationVersion.current;
    const isCurrent = () =>
      version === navigationVersion.current &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active &&
      currentRoomSelection.current === selectedSpaceId &&
      atDestination(String(target.sweep_id));
    if (!(await acquireNavigation(isCurrent, true))) return;
    try {
      if (await stopNativeTour(sdk, isCurrent))
        await sdk.Camera.rotate(degrees, 0, { speed: 30 });
    } catch {
      if (isCurrent()) setNotice("The look-around could not continue.");
    } finally {
      releaseNavigation(sdk);
    }
  }
  async function goToRoom(space: Row, animate = false, requestId?: number) {
    setSavedViewpointRoomId("");
    const target = roomViewpoint(tourData.current, tourScan.current, space.id);
    const navigation = navigationVersion.current;
    const directNavigation =
      requestId !== undefined && directSpaceNavigationId === space.id;
    const motion: { play?: () => void } | null =
      animate &&
      !directNavigation &&
      !authoringActive.current &&
      sdk?.Camera?.rotate
        ? {}
        : null;
    const cinematic = requestId !== undefined && pendingFocus.current.cinematic;
    const entranceMarker = tourData.current.markers.find(
      (marker) =>
        marker.space_id === space.id &&
        marker.scan_id === scanId &&
        marker.visible,
    );
    // Establish the real room marker before the panoramic reveal. Keep the
    // authored pitch and capture position; Saved view restores its original yaw.
    const dx = Number(entranceMarker?.position_x) - Number(target?.position_x);
    const dz = Number(entranceMarker?.position_z) - Number(target?.position_z);
    const entranceTarget =
      experienceNavigation &&
      animate &&
      !directNavigation &&
      !cinematic &&
      target &&
      Number.isFinite(dx) &&
      Number.isFinite(dz) &&
      Math.hypot(dx, dz) > 0.2
        ? { ...target, rotation_y: (Math.atan2(-dx, -dz) * 180) / Math.PI }
        : target;
    const label = String(space.office_number || space.name || "");
    if (motion) {
      closeGuidedTours();
      destinationRequest.current = motion;
      setDestinationMotion({ phase: "traveling", label });
    }
    const isCurrent = () => {
      if (
        (motion &&
          (destinationRequest.current !== motion || authoringActive.current)) ||
        (requestId !== undefined &&
          (pendingFocus.current.requestId !== requestId ||
            pendingFocus.current.spaceId !== space.id)) ||
        navigationVersion.current !== navigation ||
        navigationContext.current.sdk !== sdk ||
        !navigationContext.current.active
      )
        return false;
      if (!experienceNavigation && !motion) return true;
      const current = roomViewpoint(
        tourData.current,
        tourScan.current,
        space.id,
      );
      return (
        !!target &&
        !!current &&
        ["sweep_id", "rotation_x", "rotation_y"].every(
          (field) => current[field] === target[field],
        )
      );
    };
    onSelectSpace?.(space.id);
    setPopup(
      directNavigation || detailsOpen || (experienceNavigation && mobileViewer)
        ? null
        : space,
    );
    if (!target) {
      if (motion) stopDestinationMotion();
      setNotice(
        `${space.office_number}: no saved navigation viewpoint.${publicMode ? "" : " Use Set Room Viewpoint at its entrance."}`,
      );
      return false;
    }
    if (!sdk) {
      if (motion) stopDestinationMotion();
      if (!publicMode)
        setNotice("Connect the 3D Viewer SDK to navigate to this room.");
      return false;
    }
    if (!(await acquireNavigation(isCurrent))) {
      if (motion && destinationRequest.current === motion)
        stopDestinationMotion();
      return false;
    }
    if (directNavigation) {
      arrivalTransition.cancel();
      stopDestinationMotion();
    }
    setNotice("");
    arrivedRoom.current = "";
    arrivalCallback.current?.("");
    // Preserve the saved doorway camera. If its marker ends up behind Search,
    // dismiss only that panel instead of panning or rotating the walkthrough.
    const panel = host.current
      ?.closest(".workspace-stage, .experience-immersive")
      ?.querySelector<HTMLElement>(
        ".spaces-navigator[data-open='true'], .experience-spaces:not([hidden])",
      );
    let panelChanged = false;
    const panelObserver = new MutationObserver(() => {
      panelChanged = true;
    });
    if (panel)
      panelObserver.observe(panel, {
        attributes: true,
        attributeFilter: ["hidden", "data-open", "aria-hidden"],
      });
    try {
      let arrived: boolean;
      if (experienceNavigation || motion) {
        if (motion && !(await stopNativeTour(sdk, isCurrent))) {
          throw new Error("The native tour could not stop.");
        }
        // Stopping the look-around cannot abort an issued SDK move. Finish
        // its covered arrival without replaying animation or reporting a stale selection.
        const travelCurrent = () =>
          !authoringActive.current &&
          navigationVersion.current === navigation &&
          navigationContext.current.sdk === sdk &&
          navigationContext.current.active &&
          (requestId === undefined ||
            (pendingFocus.current.requestId === requestId &&
              pendingFocus.current.spaceId === space.id));
        const openDestination = async () => {
          revealNativeMovement();
          const pose = cameraPose.current;
          const alreadyFramed =
            atDestination(String(target.sweep_id)) &&
            !!pose &&
            Math.abs(pose.rotation.x - Number(entranceTarget!.rotation_x)) <
              0.1 &&
            Math.abs(
              ((pose.rotation.y - Number(entranceTarget!.rotation_y) + 540) %
                360) -
                180,
            ) < 0.1;
          const reached =
            alreadyFramed ||
            (directNavigation
              ? await navigateToRoom(
                  sdk,
                  entranceTarget!,
                  sweeps.current,
                  true,
                ).then(() => true)
              : await navigateTourViewpoint(
                  sdk,
                  entranceTarget!,
                  sweeps.current,
                  {
                    purpose: "poi",
                    avoidMeshTravel: true,
                    fromSweepId: currentSweep.current?.id,
                    isCurrent: travelCurrent,
                    // Other room navigation keeps its photographic dissolve.
                    reducedMotion: true,
                    getCurrentSweep: () => currentSweep.current,
                    getCameraPose: () => cameraPose.current,
                  },
                ));
          if (
            !reached ||
            !(await waitForPanorama(
              () => ({
                pose: cameraPose.current,
                current: currentSweep.current,
                sweeps: sweeps.current,
              }),
              travelCurrent,
              String(target.sweep_id),
              15_000,
              120,
            ))
          ) {
            if (travelCurrent()) {
              panoramaRenderFailedRef.current = true;
              setPanoramaRenderFailed(true);
            }
            return false;
          }
          const monitor = createPanoramaRenderHealthMonitor(sdk.Renderer);
          try {
            const image = await waitForPanoramaImage(monitor, travelCurrent);
            if (image.state === "blank" && travelCurrent()) {
              panoramaRenderFailedRef.current = true;
              setPanoramaRenderFailed(true);
              return false;
            }
            if (
              travelCurrent() &&
              image.state !== "blank" &&
              requestId !== undefined
            )
              setRevealedRoomRequest({ spaceId: space.id, requestId });
            return travelCurrent() && image.state !== "blank";
          } finally {
            monitor.dispose();
          }
        };
        arrived = Boolean(
          directNavigation
            ? await openDestination()
            : await arrivalTransition.run(openDestination, travelCurrent),
        );
      } else {
        await navigateToRoom(sdk, target, sweeps.current, reducedMotion);
        arrived = isCurrent();
      }
      if (arrived)
        arrived = await waitForPanorama(
          () => ({
            pose: cameraPose.current,
            current: currentSweep.current,
            sweeps: sweeps.current,
          }),
          isCurrent,
          String(target.sweep_id),
          15_000,
          motion ? destinationLookAround.settleMs : 120,
        );
      if (!arrived)
        throw new Error(
          "The saved room panorama could not finish loading. Please try again.",
        );
      if (!isCurrent()) return false;
      arrivedRoom.current = space.id;
      arrivalCallback.current?.(space.id);
      if (panel && roomOccludedCallback.current) {
        await new Promise((resolve) => window.setTimeout(resolve, 160));
        const pose = cameraPose.current;
        const frame = host.current?.getBoundingClientRect();
        const marker = markers.find(
          (candidate) => candidate.space_id === space.id && candidate.visible,
        );
        if (
          !panelChanged &&
          panel.isConnected &&
          host.current?.isConnected &&
          navigationVersion.current === navigation &&
          navigationContext.current.sdk === sdk &&
          navigationContext.current.active &&
          (!currentRoomSelection.current ||
            currentRoomSelection.current === space.id) &&
          pose &&
          frame &&
          marker &&
          validCameraProjection(pose.projection) &&
          sdk.Conversion?.worldToScreen
        ) {
          const style = getComputedStyle(panel);
          const bounds = panel.getBoundingClientRect();
          const point = sdk.Conversion.worldToScreen(
            {
              x: Number(marker.position_x),
              y: Number(marker.position_y) + 0.3,
              z: Number(marker.position_z),
            },
            pose,
            { w: frame.width, h: frame.height },
          );
          const x = frame.left + point.x,
            y = frame.top + point.y;
          if (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            style.opacity !== "0" &&
            !panel.closest("[hidden], [aria-hidden='true']") &&
            point.x >= 0 &&
            point.x <= frame.width &&
            point.y >= 0 &&
            point.y <= frame.height &&
            x >= bounds.left &&
            x <= bounds.right &&
            y >= bounds.top &&
            y <= bounds.bottom
          )
            roomOccludedCallback.current();
        }
      }
      if (motion && isCurrent()) {
        const canRotate = () => atDestination(String(target.sweep_id));
        const lookAround = async () => {
          if (!isCurrent() || !canRotate()) return;
          setDestinationMotion({ phase: "looking", label });
          const complete = await rotateDestination(sdk, {
            isCurrent,
            canRotate,
          });
          if (!complete && isCurrent())
            setNotice("The look-around could not continue.");
        };
        if (reducedMotion) {
          motion.play = () => {
            motion.play = undefined;
            void (async () => {
              if (!(await acquireNavigation(isCurrent, true))) {
                if (destinationRequest.current === motion)
                  stopDestinationMotion();
                return;
              }
              try {
                if (await stopNativeTour(sdk, isCurrent)) await lookAround();
              } finally {
                if (destinationRequest.current === motion)
                  stopDestinationMotion();
                releaseNavigation(sdk);
              }
            })();
          };
          setDestinationMotion({ phase: "ready", label });
        } else await lookAround();
      }
      if (directNavigation && animate && !reducedMotion && isCurrent()) {
        // The room is already visible. Rotate in place without reintroducing
        // the travel status, photographic cover, or another viewpoint move.
        const canRotate = () => atDestination(String(target.sweep_id));
        if (canRotate() && (await stopNativeTour(sdk, isCurrent))) {
          const complete = await rotateDestination(sdk, {
            isCurrent,
            canRotate,
          });
          if (!complete && isCurrent())
            setNotice("The look-around could not continue.");
        }
      }
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      setNotice(
        publicMode
          ? "This space could not be opened. Please try again."
          : sdkError(error, key),
      );
      return false;
    } finally {
      panelObserver.disconnect();
      if (
        requestId !== undefined &&
        pendingFocus.current.requestId === requestId &&
        pendingFocus.current.spaceId === space.id
      )
        setRevealedRoomRequest({ spaceId: space.id, requestId });
      if (motion && !motion.play && destinationRequest.current === motion)
        stopDestinationMotion();
      releaseNavigation(sdk);
    }
  }
  async function goToAccessibleEquipment(item: Row) {
    if (
      panoramaRenderFailedRef.current ||
      authoringActive.current ||
      !sdk?.Camera?.lookAt ||
      !sdk.Sweep?.moveTo ||
      !active ||
      navigationLock.current ||
      edit ||
      placing ||
      equipmentPlacement ||
      viewpointSpaceId
    )
      return false;
    navigationLock.current = true;
    setNavigating(true);
    clearReachedLocations();
    const navigation = navigationVersion.current;
    const session = accessibilitySession.current;
    const isCurrent = () => {
      if (
        !accessibilityOpenRef.current ||
        accessibilitySession.current !== session ||
        navigationVersion.current !== navigation ||
        navigationContext.current.sdk !== sdk ||
        !navigationContext.current.active
      )
        return false;
      const current = guidedEquipmentCandidates(
        tourData.current,
        tourScan.current,
        accessibilityPublishedSource,
      ).find((candidate) => candidate.id === item.id);
      return (
        !!current &&
        ["matterport_tag_id", "position_x", "position_y", "position_z"].every(
          (field) => current[field] === item[field],
        )
      );
    };
    try {
      const arrived = await navigateEquipmentView(item, isCurrent);
      if (!arrived || !isCurrent()) return false;
      reportEquipmentArrival(String(item.id));
      setPopup(null);
      setEquipmentCard(item);
      onSelectSpace?.(String(item.space_id || ""));
      return true;
    } catch {
      return false;
    } finally {
      releaseNavigation(sdk);
    }
  }
  async function navigateDraftSequencePoint(
    point: CameraSequencePoint,
    transition: CameraTransition,
    current: () => boolean,
    tourReducedMotion: boolean,
    authoredFraming = Boolean(point.framing),
    skipAutoFraming = false,
  ) {
    const owner = sdk;
    const arrived = await navigateCapturedSequencePoint(
      point,
      transition,
      current,
      tourReducedMotion,
      authoredFraming,
    );
    if (arrived && owner && current() && !authoredFraming && !skipAutoFraming)
      await applyTourWideFraming(
        owner.Camera,
        current,
        reducedMotion || tourReducedMotion,
      );
    return arrived && current();
  }
  async function navigateCapturedSequencePoint(
    point: CameraSequencePoint,
    transition: CameraTransition,
    current: () => boolean,
    tourReducedMotion: boolean,
    authoredFraming: boolean,
  ) {
    if (!sdk || !current()) return false;
    const owner = sdk;
    const validPoint = () => {
      const view = point.viewpoint;
      return (
        view.modelId === scan.model_id &&
        view.scanId === scan.id &&
        view.buildingId === scan.building_id &&
        data.floors.some(
          (floor) =>
            floor.id === view.floorId &&
            floor.building_id === scan.building_id &&
            floor.public_published === true,
        ) &&
        data.scan_floors.some(
          (link) => link.scan_id === scan.id && link.floor_id === view.floorId,
        ) &&
        sweeps.current.some(
          (sweep) =>
            sweep.enabled !== false &&
            (sweep.id === view.sweepId || sweep.uuid === view.sweepId),
        )
      );
    };
    if (!validPoint())
      throw new Error(
        "This scan point is unavailable or belongs to another model or unpublished floor.",
      );
    const view = point.viewpoint;
    // A captured point starts with its own framing, even when it shares the
    // preceding point's sweep and orientation.
    if (authoredFraming && owner.Camera?.zoomReset) {
      await owner.Camera.zoomReset();
      if (!current()) return false;
    } else if (authoredFraming && owner.Camera?.zoomTo) {
      await owner.Camera.zoomTo(1);
      if (!current()) return false;
    }
    const pose = cameraPose.current;
    if (
      atDestination(view.sweepId) &&
      Math.abs((pose?.rotation.x || 0) - view.rotationX) <= 4 &&
      Math.abs(
        (((pose?.rotation.y || 0) - view.rotationY + 540) % 360) - 180,
      ) <= 4
    )
      return true;
    if (atDestination(view.sweepId)) {
      if (!owner.Camera?.setRotation)
        throw new Error(
          "Focus changes are unavailable in this viewer. Capture another supported view.",
        );
      // Several subjects can share a panorama. Focus in place instead of
      // issuing another sweep navigation or reloading that panorama.
      await owner.Camera.setRotation(
        { x: view.rotationX, y: view.rotationY },
        { speed: reducedMotion || tourReducedMotion ? 360 : 30 },
      );
      if (!current()) return false;
      const until = performance.now() + 8000;
      while (current() && performance.now() < until) {
        const observed = cameraPose.current;
        if (
          atDestination(view.sweepId) &&
          observed &&
          Math.abs(observed.rotation.x - view.rotationX) <= 4 &&
          Math.abs(
            ((observed.rotation.y - view.rotationY + 540) % 360) - 180,
          ) <= 4
        )
          return true;
        await new Promise<void>((resolve) => window.setTimeout(resolve, 32));
      }
      return false;
    }
    if (transition === "smooth" && !(reducedMotion || tourReducedMotion)) {
      const route = planTourSweepRoute(
        sweeps.current,
        currentSweep.current?.id,
        view.sweepId,
        64,
      );
      if (!route.connected)
        throw new Error(
          "Smooth travel has no connected Matterport route. Choose Direct or Fade for this point.",
        );
      if (!owner.Sweep.Transition?.FLY && !owner.Camera.TransitionType?.FLY)
        throw new Error(
          "Smooth travel is unavailable in this viewer. Choose Direct or Fade.",
        );
      return navigateTourViewpoint(
        owner,
        {
          id: point.id,
          sweep_id: view.sweepId,
          rotation_x: view.rotationX,
          rotation_y: view.rotationY,
        },
        sweeps.current,
        {
          fromSweepId: currentSweep.current?.id,
          isCurrent: current,
          getCurrentSweep: () => currentSweep.current,
          getCameraPose: () => cameraPose.current,
        },
      );
    }
    const transitionType =
      transition === "fade" && !(reducedMotion || tourReducedMotion)
        ? owner.Sweep.Transition?.FADEOUT ||
          owner.Camera.TransitionType?.FADEOUT
        : owner.Sweep.Transition?.INSTANT ||
          owner.Camera.TransitionType?.INSTANT;
    if (!transitionType)
      throw new Error(
        `${transition === "fade" ? "Fade" : "Direct"} transitions are unavailable in this model. Choose another transition.`,
      );
    await owner.Sweep.moveTo(view.sweepId, {
      rotation: { x: view.rotationX, y: view.rotationY },
      transition: transitionType,
    });
    if (!current()) {
      const observed = cameraPose.current;
      return (
        atDestination(view.sweepId) &&
        Math.abs((observed?.rotation.x || 0) - view.rotationX) <= 4 &&
        Math.abs(
          (((observed?.rotation.y || 0) - view.rotationY + 540) % 360) - 180,
        ) <= 4
      );
    }
    const until = performance.now() + 8000;
    while (current() && performance.now() < until) {
      const observed = cameraPose.current;
      const yaw = Math.abs(
        (((observed?.rotation.y || 0) - view.rotationY + 540) % 360) - 180,
      );
      if (
        atDestination(view.sweepId) &&
        Math.abs((observed?.rotation.x || 0) - view.rotationX) <= 4 &&
        yaw <= 4
      )
        return true;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 32));
    }
    return false;
  }
  function draftLocationSourceCurrent(stopId: string) {
    const data = tourData.current;
    const scan = tourScan.current;
    let cache = tourSourceValidation.current;
    if (
      !cache ||
      cache.data !== data ||
      cache.scan !== scan ||
      cache.draft !== tourDraft
    )
      cache = tourSourceValidation.current = {
        data,
        scan,
        draft: tourDraft,
        results: new Map(),
      };
    const known = cache.results.get(stopId);
    if (known !== undefined) return known;
    const source =
      tourDraft?.stops[stopId.replace(/^draft:/, "")]?.locationSource;
    const valid =
      source === undefined ||
      !resolveTourLocation(data, scan, source, tourDraft?.pointsOfInterest)
        .error;
    cache.results.set(stopId, valid);
    return valid;
  }
  function publishedLocationCurrent(stop: NarratedTourStop) {
    const manifest = publishedTourRef.current;
    if (
      !manifest ||
      manifest.scanId !== scan.id ||
      manifest.modelId !== scan.model_id ||
      !manifest.stops.some((item) => item.id === stop.id) ||
      !hasVerifiedNarratedLocation(stop)
    )
      return false;
    const currentData = tourData.current;
    if (
      !currentData.buildings.some(
        (building) =>
          building.id === scan.building_id &&
          building.public_published === true,
      ) ||
      !currentData.floors.some(
        (floor) =>
          floor.id === stop.floorId &&
          floor.building_id === scan.building_id &&
          floor.public_published === true,
      ) ||
      !currentData.scan_floors.some(
        (link) => link.scan_id === scan.id && link.floor_id === stop.floorId,
      )
    )
      return false;
    return (
      !stop.roomId ||
      currentData.spaces.some(
        (room) =>
          room.id === stop.roomId &&
          room.public_published === true &&
          !room.archived_at &&
          room.floor_id === stop.floorId,
      )
    );
  }
  async function goToPublishedNarratedStop(
    stop: NarratedTourStop,
    activeStep: () => boolean,
    tourReducedMotion: boolean,
  ) {
    if (
      !sdk ||
      !active ||
      authoringActive.current ||
      !publishedLocationCurrent(stop)
    )
      return false;
    const owner = sdk,
      session = guidedTourSession.current,
      context = navigationVersion.current;
    const current = () =>
      activeStep() &&
      guidedToursOpenRef.current &&
      guidedTourSession.current === session &&
      navigationVersion.current === context &&
      navigationContext.current.sdk === owner &&
      navigationContext.current.active &&
      !authoringActive.current &&
      publishedLocationCurrent(stop);
    const entry = stop.cameraSequence?.actions.find(
      (action) => action.type === "navigate",
    );
    const point = stop.cameraSequence?.points.find(
      (point) => point.id === entry?.pointId,
    ) || {
      id: `published:${stop.id}`,
      name: stop.id,
      reviewed: true,
      holdMs: 0,
      transition: "direct" as const,
      viewpoint: {
        buildingId: stop.buildingId,
        scanId: stop.scanId,
        modelId: stop.modelId,
        floorId: stop.floorId,
        sweepId: stop.sweepId,
        rotationX: stop.rotationX,
        rotationY: stop.rotationY,
      },
    };
    const index =
      stop.cameraSequence?.actions.findIndex(
        (action) => action.id === entry?.id,
      ) ?? -1;
    const timed = (action: {
      type: string;
      sync?: string;
      durationMs?: number;
    }) =>
      action.type === "wait-cue" ||
      action.type === "wait-narration" ||
      action.sync === "timestamp" ||
      action.sync === "narration-complete" ||
      (action.type === "hold" && (action.durationMs || 0) > 0);
    if (!(await acquireNavigation(current))) return false;
    try {
      if (owner.Tour && !(await stopNativeTour(owner, current))) return false;
      if (
        entry &&
        (timed(entry) ||
          stop.cameraSequence?.actions.slice(0, index).some(timed))
      )
        return (
          current() &&
          sweeps.current.some(
            (sweep) =>
              sweep.enabled !== false &&
              (sweep.id === point.viewpoint.sweepId ||
                sweep.uuid === point.viewpoint.sweepId),
          )
        );
      revealNativeMovement();
      if (
        !(await navigateDraftSequencePoint(
          point,
          entry?.transition || point.transition,
          current,
          tourReducedMotion,
          hasAuthoredTourFraming(point, stop.cameraSequence),
          true,
        ))
      )
        return false;
      const until = performance.now() + (stop.camera?.pauseMs || 0);
      while (current() && performance.now() < until)
        await new Promise<void>((resolve) => window.setTimeout(resolve, 32));
      if (!current()) return false;
      tourPanorama.current = { stopId: stop.id, sweepId: stop.sweepId };
      return true;
    } finally {
      releaseNavigation(owner);
    }
  }
  async function goToDraftNarratedStop(
    stop: NarratedTourStop,
    activeStep: () => boolean,
    tourReducedMotion: boolean,
  ) {
    if (
      !sdk ||
      !active ||
      edit ||
      placing ||
      equipmentPlacement ||
      viewpointSpaceId ||
      !hasVerifiedNarratedLocation(stop) ||
      stop.scanId !== scan.id ||
      stop.modelId !== scan.model_id ||
      !draftLocationSourceCurrent(stop.id)
    )
      return false;
    const room =
      stop.roomId &&
      data.spaces.find(
        (item) =>
          item.id === stop.roomId &&
          item.building_id === scan.building_id &&
          item.floor_id === stop.floorId &&
          item.public_published === true &&
          data.floors.some(
            (floor) =>
              floor.id === item.floor_id && floor.public_published === true,
          ) &&
          !item.archived_at,
      );
    const draftStop = tourDraft?.stops[stop.id.replace(/^draft:/, "")];
    const entryAction = stop.cameraSequence?.actions.find(
      (action) => action.type === "navigate",
    );
    const sequencePoint = stop.cameraSequence?.points.find(
      (point) => point.id === entryAction?.pointId,
    );
    const entryIndex =
      stop.cameraSequence?.actions.findIndex(
        (action) => action.id === entryAction?.id,
      ) ?? -1;
    const waitsForNarration = (action: {
      type: string;
      sync?: string;
      durationMs?: number;
    }) =>
      action.type === "wait-cue" ||
      action.type === "wait-narration" ||
      action.sync === "timestamp" ||
      action.sync === "narration-complete" ||
      (action.type === "hold" && (action.durationMs || 0) > 0);
    const deferredEntry = Boolean(
      sequencePoint &&
      entryAction &&
      (waitsForNarration(entryAction) ||
        stop.cameraSequence?.actions
          .slice(0, entryIndex)
          .some(waitsForNarration)),
    );
    if (!sequencePoint && draftStop?.locationReviewed !== true) return false;
    const captured =
      sequencePoint?.viewpoint ||
      (!stop.roomId &&
        (draftStop?.viewpoint ||
          (draftStop?.locationSource &&
            resolveTourLocation(
              data,
              scan,
              draftStop.locationSource,
              tourDraft?.pointsOfInterest,
            ).choice?.viewpoint)));
    if (
      captured &&
      (captured.buildingId !== scan.building_id ||
        captured.scanId !== scan.id ||
        captured.modelId !== scan.model_id ||
        captured.floorId !== stop.floorId ||
        !data.floors.some(
          (floor) =>
            floor.id === captured.floorId && floor.public_published === true,
        ) ||
        !data.scan_floors.some(
          (link) =>
            link.scan_id === scan.id && link.floor_id === captured.floorId,
        ))
    )
      return false;
    const target = sequencePoint
      ? {
          id: sequencePoint.id,
          sweep_id: sequencePoint.viewpoint.sweepId,
          rotation_x: sequencePoint.viewpoint.rotationX,
          rotation_y: sequencePoint.viewpoint.rotationY,
        }
      : room
        ? roomViewpoint(data, scan, room.id)
        : captured && {
            id: `draft:${stop.id}`,
            sweep_id: captured.sweepId,
            rotation_x: captured.rotationX,
            rotation_y: captured.rotationY,
          };
    if (
      !target ||
      target.sweep_id !== stop.sweepId ||
      target.rotation_x !== stop.rotationX ||
      target.rotation_y !== stop.rotationY
    )
      return false;
    const session = guidedTourSession.current;
    const navigation = navigationVersion.current;
    const isCurrent = () =>
      activeStep() &&
      guidedToursOpenRef.current &&
      guidedTourSession.current === session &&
      navigationVersion.current === navigation &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active &&
      !authoringActive.current &&
      draftLocationSourceCurrent(stop.id) &&
      (sequencePoint
        ? tourDraft?.stops[
            stop.id.replace(/^draft:/, "")
          ]?.cameraSequence?.points.some(
            (point) =>
              point.id === sequencePoint.id &&
              point.viewpoint.sweepId === stop.sweepId,
          ) === true
        : room
          ? roomViewpoint(tourData.current, tourScan.current, room.id)
              ?.sweep_id === stop.sweepId
          : draftStop?.locationSource
            ? Boolean(captured && captured.sweepId === stop.sweepId)
            : tourDraft?.stops[stop.id.replace(/^draft:/, "")]?.viewpoint
                ?.sweepId === stop.sweepId);
    if (!(await acquireNavigation(isCurrent))) return false;
    setPopup(null);
    setEquipmentCard(null);
    revealNativeMovement();
    try {
      if (sdk.Tour && !(await stopNativeTour(sdk, isCurrent))) return false;
      // Narration-timed entry actions must hold the visitor's current view.
      // Their actual navigation belongs to the sequence runner after its cue.
      if (deferredEntry && sequencePoint) {
        return (
          isCurrent() &&
          sweeps.current.some(
            (sweep) =>
              sweep.enabled !== false &&
              (sweep.id === sequencePoint.viewpoint.sweepId ||
                sweep.uuid === sequencePoint.viewpoint.sweepId),
          )
        );
      }
      const arrived = sequencePoint
        ? await navigateDraftSequencePoint(
            sequencePoint,
            entryAction?.transition || sequencePoint.transition,
            isCurrent,
            tourReducedMotion,
            hasAuthoredTourFraming(sequencePoint, stop.cameraSequence),
          )
        : atDestination(stop.sweepId) &&
            Math.abs((cameraPose.current?.rotation.x || 0) - stop.rotationX) <=
              4 &&
            Math.abs((cameraPose.current?.rotation.y || 0) - stop.rotationY) <=
              4
          ? true
          : await navigateTourViewpoint(
              sdk,
              {
                ...target,
                rotation_x: stop.rotationX,
                rotation_y: stop.rotationY,
              },
              sweeps.current,
              {
                fromSweepId: currentSweep.current?.id,
                isCurrent,
                reducedMotion: reducedMotion || tourReducedMotion,
                arrivalTransitionMs: stop.camera?.transitionDurationMs,
                getCurrentSweep: () => currentSweep.current,
                getCameraPose: () => cameraPose.current,
              },
            );
      if (!arrived || !isCurrent() || !atDestination(stop.sweepId))
        return false;
      if (!sequencePoint)
        await applyTourWideFraming(
          sdk.Camera,
          isCurrent,
          reducedMotion || tourReducedMotion,
        );
      const pauseUntil = performance.now() + (stop.camera?.pauseMs ?? 0);
      while (isCurrent() && performance.now() < pauseUntil)
        await new Promise<void>((resolve) => window.setTimeout(resolve, 32));
      if (!isCurrent() || !atDestination(stop.sweepId)) return false;
      tourPanorama.current = { stopId: stop.id, sweepId: stop.sweepId };
      if (room) onSelectSpace?.(room.id);
      return true;
    } finally {
      releaseNavigation(sdk);
    }
  }
  async function runDraftNarratedOrbit(
    stop: NarratedTourStop,
    durationMs: number,
    getProgress: () => number,
    onProgress: (degrees: number) => void,
    activeStep: () => boolean,
  ) {
    const panorama = tourPanorama.current;
    if (
      !sdk?.Camera?.rotate ||
      !panorama ||
      panorama.stopId !== stop.id ||
      panorama.sweepId !== stop.sweepId
    )
      return false;
    const isCurrent = () =>
      activeStep() &&
      guidedToursOpenRef.current &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active &&
      tourPanorama.current === panorama;
    if (!(await acquireNavigation(isCurrent, true))) return false;
    try {
      if (sdk.Tour && !(await stopNativeTour(sdk, isCurrent))) return false;
      return await runSingleViewTourRotation(sdk, {
        durationMs,
        getProgress,
        onProgress,
        isCurrent,
        canRotate: () => isCurrent() && atDestination(stop.sweepId),
      });
    } finally {
      releaseNavigation(sdk);
    }
  }
  async function runDraftCameraSequence(
    stop: NarratedTourStop,
    playback: CameraSequencePlayback,
    tourReducedMotion: boolean,
    published = false,
  ) {
    const sourceCurrent = () =>
      published
        ? publishedLocationCurrent(stop)
        : draftLocationSourceCurrent(stop.id);
    if (!stop.cameraSequence || !sdk || !sourceCurrent())
      return "error" as const;
    const owner = sdk;
    const plan = stop.cameraSequence;
    const context = navigationVersion.current;
    const isCurrent = () =>
      playback.isCurrent() &&
      guidedToursOpenRef.current &&
      navigationContext.current.sdk === owner &&
      navigationContext.current.active &&
      navigationVersion.current === context &&
      sourceCurrent() &&
      !authoringActive.current;
    if (!(await acquireNavigation(isCurrent, true)))
      return "interrupted" as const;
    try {
      if (owner.Tour && !(await stopNativeTour(owner, isCurrent)))
        return "interrupted" as const;
      return await runCameraSequence(plan, playback.progress, {
        ...playback,
        narrationTimeline: playback.narrationTimeline,
        reducedMotion: reducedMotion || tourReducedMotion,
        isCurrent,
        navigate: (point, transition, current) =>
          navigateDraftSequencePoint(
            point,
            transition,
            current,
            tourReducedMotion,
            hasAuthoredTourFraming(point, plan),
            published,
          ),
        rotate: async (degrees, speed) => {
          if (!isCurrent() || !owner.Camera?.rotate) return false;
          const point = plan.points.find(
            (point) => point.id === playback.progress.pointId,
          );
          if (!point || !atDestination(point.viewpoint.sweepId)) return false;
          await owner.Camera.rotate(degrees, 0, { speed });
          return true;
        },
        orient: async (x, y, current) => {
          if (!current() || !owner.Camera?.setRotation) return false;
          const pose = cameraPose.current;
          if (!pose || pose.mode !== "mode.inside") return false;
          // Absolute focus commands are idempotent and settle promptly; the SDK
          // cannot cancel an issued command, so resume safely targets the same pose.
          await owner.Camera.setRotation({ x, y }, { speed: 360 });
          return current();
        },
        frame: async (zoom, current) => {
          if (!current() || !owner.Camera?.zoomTo) return false;
          await owner.Camera.zoomTo(zoom);
          return current();
        },
      });
    } finally {
      releaseNavigation(owner);
    }
  }
  async function goToPreviewStop(
    stop: GuidedTourStop,
    context: TourPreviewNavigationContext,
  ) {
    setTourEquipment(null);
    tourPanorama.current = null;
    if (
      !sdk ||
      !active ||
      edit ||
      placing ||
      equipmentPlacement ||
      viewpointSpaceId
    )
      return false;
    const session = guidedTourSession.current;
    const navigation = navigationVersion.current;
    const available = guidedTourStops(data, scan, accessibilityPublishedSource)[
      stop.kind
    ].find((item) => item.id === stop.id);
    if (!available) return false;
    const equipmentSweep =
      stop.kind === "equipment"
        ? nearestEquipmentSweep(stop.row, sweeps.current)
        : undefined;
    const chapter = stop.kind === "equipment" && (stop.items?.length || 1) > 1;
    const authored =
      stop.kind === "equipment" ? equipmentViewpoint(stop.row) : undefined;
    const overview =
      stop.room && (chapter || (!hasEquipmentPosition(stop.row) && !authored))
        ? roomViewpoint(data, scan, stop.room.id)
        : undefined;
    const target =
      stop.kind === "amenities"
        ? roomViewpoint(data, scan, stop.row.id)
        : overview ||
          authored ||
          (equipmentSweep
            ? { id: stop.row.id, sweep_id: equipmentSweep.id }
            : undefined);
    if (!target) return false;
    const sourceKey = JSON.stringify(
      stop.kind === "amenities" ? target : guidedStopRevision(data, scan, stop),
    );
    const isCurrent = () => {
      if (
        !context.isCurrent() ||
        authoringActive.current ||
        guidedTourSession.current !== session ||
        !guidedToursOpenRef.current ||
        navigationVersion.current !== navigation ||
        navigationContext.current.sdk !== sdk ||
        !navigationContext.current.active
      )
        return false;
      const current = guidedTourStops(
        tourData.current,
        tourScan.current,
        accessibilityPublishedSource,
      )[stop.kind].find((item) => item.id === stop.id);
      if (!current) return false;
      return (
        sourceKey ===
        JSON.stringify(
          stop.kind === "amenities"
            ? roomViewpoint(tourData.current, tourScan.current, current.row.id)
            : guidedStopRevision(tourData.current, tourScan.current, current),
        )
      );
    };
    if (!(await acquireNavigation(isCurrent))) return false;
    setPopup(null);
    setEquipmentCard(null);
    // Explicit tour playback should show the provider's camera movement even
    // when the visitor starts before the initial loading allowance ends.
    initialWarmingVersion.current++;
    initialWarmingCancelledForScan.current = scanId;
    setPanoramaWarming(false);
    try {
      const animatedTour =
        experienceNavigation &&
        tourPreview &&
        typeof sdk.Camera?.rotate === "function";
      if ((sdk.Tour || animatedTour) && !(await stopNativeTour(sdk, isCurrent)))
        return false;
      // Let Matterport present its own camera movement. A frozen photograph
      // here would hide the native transitions requested for guided playback.
      const move = () =>
        navigateTourViewpoint(sdk, target, sweeps.current, {
          avoidMeshTravel: stop.kind === "equipment" || !animatedTour,
          directTransitionMs:
            animatedTour && stop.kind !== "equipment"
              ? destinationLookAround.travelMs
              : undefined,
          fromSweepId: currentSweep.current?.id,
          isCurrent,
          reducedMotion: stop.kind === "equipment" || reducedMotion,
          getCurrentSweep: () => currentSweep.current,
          getCameraPose: () => cameraPose.current,
          focusAnchor:
            stop.kind === "equipment" && !overview && !authored
              ? {
                  x:
                    (stop.items || [stop.row]).reduce(
                      (sum, row) => sum + Number(row.position_x),
                      0,
                    ) / (stop.items?.length || 1),
                  y:
                    (stop.items || [stop.row]).reduce(
                      (sum, row) => sum + Number(row.position_y),
                      0,
                    ) / (stop.items?.length || 1),
                  z:
                    (stop.items || [stop.row]).reduce(
                      (sum, row) => sum + Number(row.position_z),
                      0,
                    ) / (stop.items?.length || 1),
                }
              : undefined,
          onProgress: (progress) =>
            context.onProgress({
              point: Math.min(
                progress.total,
                progress.completed + (progress.phase === "moving" ? 1 : 0),
              ),
              total: progress.total,
            }),
        });
      const success =
        stop.kind === "equipment"
          ? Boolean(
              await arrivalTransition.run(async () => {
                if (
                  !(await move()) ||
                  !(await waitForPanorama(
                    () => ({
                      pose: cameraPose.current,
                      current: currentSweep.current,
                      sweeps: sweeps.current,
                    }),
                    isCurrent,
                    String(target.sweep_id),
                  ))
                )
                  return false;
                const monitor = createPanoramaRenderHealthMonitor(sdk.Renderer);
                try {
                  const image = await waitForPanoramaImage(monitor, isCurrent);
                  if (image.state === "blank" && isCurrent()) {
                    panoramaRenderFailedRef.current = true;
                    setPanoramaRenderFailed(true);
                    return false;
                  }
                  return isCurrent();
                } finally {
                  monitor.dispose();
                }
              }, isCurrent),
            )
          : await move();
      if (!success || !isCurrent()) return false;
      await applyTourWideFraming(sdk.Camera, isCurrent, reducedMotion);
      if (!isCurrent()) return false;
      if (stop.kind === "amenities") {
        arrivedRoom.current = String(stop.row.id);
        arrivalCallback.current?.(String(stop.row.id));
      } else if (
        !chapter &&
        (hasEquipmentPosition(stop.row) || equipmentViewpoint(stop.row))
      )
        reportEquipmentArrival(String(stop.row.id));
      tourPanorama.current = {
        stopId: stop.id,
        sweepId: String(target.sweep_id),
      };
      onSelectSpace?.(
        stop.kind === "amenities"
          ? stop.row.id
          : String(stop.row.space_id || ""),
      );
      return true;
    } finally {
      releaseNavigation(sdk);
    }
  }
  async function lookAroundPreviewStop(
    stop: GuidedTourStop,
    context: {
      isCurrent: () => boolean;
      degrees: number;
      onProgress: (degrees: number) => void;
    },
  ) {
    if (
      !sdk?.Camera?.rotate ||
      !tourPanorama.current ||
      tourPanorama.current.stopId !== stop.id
    )
      return false;
    const panorama = tourPanorama.current;
    const isCurrent = () =>
      context.isCurrent() &&
      !authoringActive.current &&
      guidedToursOpenRef.current &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active &&
      tourPanorama.current === panorama;
    const canRotate = () => atDestination(panorama.sweepId);
    if (!canRotate() || !(await acquireNavigation(isCurrent, true)))
      return false;
    try {
      if (
        context.degrees === 0 &&
        !(await waitForPanorama(
          () => ({
            pose: cameraPose.current,
            current: currentSweep.current,
            sweeps: sweeps.current,
          }),
          isCurrent,
          panorama.sweepId,
          8000,
          destinationLookAround.settleMs,
        ))
      )
        return false;
      return (
        (await stopNativeTour(sdk, isCurrent)) &&
        (await rotateDestination(sdk, {
          isCurrent,
          canRotate,
          startDegrees: context.degrees,
          onProgress: context.onProgress,
        }))
      );
    } finally {
      releaseNavigation(sdk);
    }
  }
  async function goToLegacyTourStop(
    kind: GuidedTourStop["kind"],
    row: Row,
    context: { isCurrent: () => boolean },
  ) {
    const stop = guidedTourStops(data, scan, accessibilityPublishedSource)[
      kind
    ].find((candidate) => candidate.row.id === row.id);
    if (!stop) return false;
    const arrived = await goToPreviewStop(stop, {
      ...context,
      onProgress: () => {},
    });
    if (
      arrived &&
      context.isCurrent() &&
      kind === "equipment" &&
      (stop.items?.length || 1) === 1
    )
      setEquipmentCard(stop.row);
    return arrived;
  }
  const animatedFocusRequest =
    experienceNavigation && animateDestination ? focusRequestId : undefined;
  useEffect(() => {
    if (
      !sharedLookAround ||
      sharedLookAround.kind !== "equipment" ||
      authoring ||
      !active ||
      !sdk?.Camera?.rotate ||
      (reducedMotion && !sharedLookAround.explicitPlayback)
    )
      return;
    const { id } = sharedLookAround;
    const sweepId =
      reachedEquipment.current?.id === id && reachedEquipment.current.sweepId;
    if (!sweepId || !atDestination(String(sweepId))) return;
    const navigation = navigationVersion.current;
    const motion = {};
    destinationRequest.current = motion;
    const isCurrent = () =>
      destinationRequest.current === motion &&
      navigationVersion.current === navigation &&
      !authoringActive.current &&
      navigationContext.current.active;
    const canRotate = () => atDestination(String(sweepId));
    const target = equipmentData.current.find((row) => row.id === id);
    const label = String(target?.office_number || target?.name || "");
    void (async () => {
      if (!(await acquireNavigation(isCurrent, true))) return;
      try {
        if (
          !(await stopNativeTour(sdk, isCurrent)) ||
          !isCurrent() ||
          !canRotate()
        )
          return;
        setDestinationMotion({ phase: "looking", label });
        await rotateDestination(sdk, { isCurrent, canRotate });
      } finally {
        if (destinationRequest.current === motion) stopDestinationMotion();
        releaseNavigation(sdk);
      }
    })();
    return () => {
      if (destinationRequest.current === motion) stopDestinationMotion();
    };
  }, [sharedLookAround, active, sdk, reducedMotion, authoring]);
  const focusRoomReady =
    animatedFocusRequest !== undefined &&
    Boolean(
      focusSpaceId &&
      data.spaces.some((space) => space.id === focusSpaceId) &&
      roomViewpoint(data, scan, focusSpaceId),
    );
  useEffect(() => {
    if (!active || !focusSpaceId || panoramaRenderFailed) return;
    const focusSpace = data.spaces.find((space) => space.id === focusSpaceId);
    if (!focusSpace) return;
    const requestId = animatedFocusRequest;
    if (requestId !== undefined && handledFocusRequest.current === requestId)
      return;

    if (publicMode && !sdk) {
      const focusTarget = roomViewpoint(data, scan, focusSpace.id);
      if (!focusTarget) return;
      if (sdkPhase === "connecting") {
        // The initial overview finishes before SDK readiness; it must not
        // overwrite a destination move that started while the iframe loads.
        setNotice("Opening your space when the 360° view is ready…");
      } else {
        // If interactive 3D is unavailable, retain the visitor's saved
        // destination in the embedded native viewer.
        try {
          setNativeLocation({ scanId, url: viewpointUrl(scan, focusTarget) });
          setUseSdk(false);
          setPopup(null);
          setNotice("");
        } catch {
          setNotice(
            "3D preview unavailable for this location. Showing its published details.",
          );
        }
      }
      return;
    }

    if (sdk && (!sweepsReady || sdkPhase !== "ready")) return;
    if (requestId === undefined) {
      void goToRoom(focusSpace, experienceNavigation && animateDestination);
      return;
    }
    if (authoringActive.current) {
      handledFocusRequest.current = requestId;
      return;
    }
    if (!sdk) {
      if (sdkPhase !== "connecting")
        setNotice("Connect the 3D Viewer SDK to navigate to this room.");
      return;
    }
    if (!focusRoomReady) {
      if (publicMode)
        setNotice(
          "3D preview unavailable for this location. Showing its published details.",
        );
      else void goToRoom(focusSpace);
      return;
    }

    // A history entry or explicit button press owns one request. Later
    // readiness events and publication refreshes cannot replay it.
    handledFocusRequest.current = requestId;
    const navigation = navigationVersion.current;
    const tourSession = guidedTourSession.current;
    const isCurrent = () =>
      pendingFocus.current.requestId === requestId &&
      pendingFocus.current.spaceId === focusSpace.id &&
      !authoringActive.current &&
      navigationContext.current.sdk === sdk &&
      navigationContext.current.active &&
      navigationVersion.current === navigation &&
      guidedTourSession.current === tourSession;
    void (async () => {
      const deadline = performance.now() + 8000;
      // SDK connection and the first collection update can precede delivery
      // of a particular destination. Use the actual enabled sweep.
      while (isCurrent()) {
        const target = roomViewpoint(
          tourData.current,
          tourScan.current,
          focusSpace.id,
        );
        if (!target) break;
        const destinationId = String(target.sweep_id);
        if (
          sweeps.current.some(
            (sweep) =>
              sweep.enabled &&
              [sweep.id, sweep.sid, sweep.uuid].includes(destinationId),
          )
        ) {
          await goToRoom(focusSpace, true, requestId);
          return;
        }
        if (performance.now() >= deadline) break;
        await new Promise<void>((resolve) => window.setTimeout(resolve, 32));
      }
      if (isCurrent())
        setNotice(
          "3D preview unavailable for this location. Showing its published details.",
        );
    })();
  }, [
    active,
    animateDestination,
    animatedFocusRequest,
    experienceNavigation,
    focusRoomReady,
    focusSpaceId,
    panoramaRenderFailed,
    publicMode,
    sdk,
    sdkPhase,
    sweepsReady,
  ]);
  async function saveViewpoint() {
    if (
      !editable ||
      publicMode ||
      !viewpointDraft ||
      busy ||
      viewpointSaving.current
    )
      return;
    viewpointSaving.current = true;
    setBusy(true);
    setViewpointError("");
    let persisted = false;
    try {
      if (!viewpointReady)
        throw new Error(
          "The 3D connection is not ready. Wait for the viewer, then retry viewpoint setup.",
        );
      const { room, existing } = viewpointRoom(
        data,
        scan,
        viewpointSpaceId || "",
      );
      if (
        viewpointDraft.space_id !== room.id ||
        viewpointDraft.scan_id !== scan.id ||
        viewpointDraft.model_id !== scan.model_id ||
        viewpointDraft.building_id !== scan.building_id
      )
        throw new Error(
          "The selected room changed. Capture the viewpoint again before saving.",
        );
      if (
        !sweeps.current.some(
          (s) => s.id === viewpointDraft.sweep_id && s.enabled,
        )
      )
        throw new Error(
          "The captured sweep is unavailable. Capture a valid viewpoint again.",
        );
      const table = client().from("spatial_room_viewpoints");
      const query = existing
        ? table
            .update(viewpointDraft)
            .eq("id", existing.id)
            .eq("scan_id", scan.id)
            .eq("space_id", room.id)
            .eq("model_id", scan.model_id)
        : table.upsert(viewpointDraft, { onConflict: "scan_id,space_id" });
      const { error } = await query.select().single();
      if (error) throw error;
      persisted = true;
      await onRefresh();
      if (
        viewpointContext.current.spaceId !== room.id ||
        viewpointContext.current.scanId !== scanId
      )
        return;
      setViewpointDraft(null);
      onFinishViewpoint();
      setNotice(
        "Room viewpoint saved. Use Test Room Navigation to verify this entrance.",
      );
      setSavedViewpointRoomId(room.id);
    } catch (error) {
      setViewpointError(
        persisted
          ? "The viewpoint was saved, but the list could not refresh. Retry Save Room Viewpoint safely."
          : sdkError(error, key),
      );
    } finally {
      viewpointSaving.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (active && popup)
      setPopup(data.spaces.find((s) => s.id === popup.id) || null);
  }, [data, active]);
  useEffect(() => {
    if (!sdk || !position || detailsOpen) return;
    let disposed = false;
    let ids: string[] = [];
    const remove = async () => {
      if (ids.length) {
        try {
          await sdk.Tag.remove(...ids);
        } catch {}
      }
    };
    void (async () => {
      ids = await sdk.Tag.add({
        label: t("Doorway position — not saved"),
        anchorPosition: position,
        stemVector: { x: 0, y: 0.3, z: 0 },
        color: { r: 0.15, g: 0.65, b: 0.9 },
      });
      if (disposed) {
        await remove();
        return;
      }
      await configureCustomTag(sdk, ids[0]);
    })().catch((e) => {
      if (!disposed)
        setNotice("Doorway preview unavailable: " + sdkError(e, key));
    });
    return () => {
      disposed = true;
      void remove();
    };
  }, [sdk, position, detailsOpen, key, i18n.language]);
  const linkedFloors = data.scan_floors
    .filter((s) => s.scan_id === scanId)
    .map((s) => s.floor_id);
  const spaces = data.spaces.filter(
    (s) =>
      s.building_id === scan.building_id &&
      (!s.floor_id || linkedFloors.includes(s.floor_id)),
  );
  const markedSpaceIds = new Set(markers.map((marker) => marker.space_id));
  const roomNumberCounts = new Map<string, number>();
  for (const space of spaces) {
    const number = String(space.office_number || "")
      .trim()
      .toLowerCase();
    if (number)
      roomNumberCounts.set(number, (roomNumberCounts.get(number) || 0) + 1);
  }
  const hasDuplicateNumber = (space: Row) =>
    (roomNumberCounts.get(
      String(space.office_number || "")
        .trim()
        .toLowerCase(),
    ) || 0) > 1;
  const missingSpaces = spaces
    .filter((space) => !space.archived_at && !markedSpaceIds.has(space.id))
    .sort((a, b) =>
      roomLabel(a).localeCompare(roomLabel(b), undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );
  const pendingSpaces = missingSpaces.filter(
    (space) => !skippedSpaces.includes(space.id) && !hasDuplicateNumber(space),
  );
  const filteredMissingSpaces = missingSpaces.filter((space) =>
    `${space.office_number || ""} ${space.name || ""} ${space.type || ""}`
      .toLowerCase()
      .includes(roomSearch.trim().toLowerCase()),
  );
  function selectExistingRoom(space: Row) {
    if (hasDuplicateNumber(space)) {
      setNotice(
        `${roomLabel(space)} has more than one active room record. Review the records before assigning another marker.`,
      );
      return;
    }
    setWorkflow("existing");
    setMoving("");
    setSelectedSpace(space.id);
    setPosition(null);
    setPlacing(false);
    onSelectSpace?.(space.id);
    setNotice(
      `${roomLabel(space)} selected. Walk to its actual doorway, then choose or capture a model position.`,
    );
  }
  function selectRelativeRoom(offset: number) {
    if (!pendingSpaces.length) return;
    const index = Math.max(
      0,
      pendingSpaces.findIndex((space) => space.id === selectedSpace),
    );
    const room = pendingSpaces[index + offset];
    if (room) selectExistingRoom(room);
  }
  function skipSelectedRoom() {
    if (!selectedSpace) return;
    const index = pendingSpaces.findIndex(
      (space) => space.id === selectedSpace,
    );
    const next = pendingSpaces[index + 1] || pendingSpaces[index - 1];
    setSkippedSpaces((current) =>
      current.includes(selectedSpace) ? current : [...current, selectedSpace],
    );
    setPosition(null);
    setPlacing(false);
    if (next) selectExistingRoom(next);
    else setSelectedSpace("");
  }
  async function persist() {
    if (
      !editable ||
      !sdk ||
      !position ||
      !validPosition(position) ||
      !selectedSpace
    )
      return;
    setBusy(true);
    try {
      const space = spaces.find((s) => s.id === selectedSpace);
      if (!space)
        throw new Error(
          "Select a space in this property, with no floor or on an associated floor.",
        );
      const values = {
        building_id: scan.building_id,
        scan_id: scan.id,
        space_id: space.id,
        floor_id: space.floor_id || null,
        title: roomLabel(space),
        type: space.type === "Coworking area" ? "Coworking" : "Office",
        position_x: position.x,
        position_y: position.y,
        position_z: position.z,
      };
      if (!moving && markers.some((m) => m.space_id === selectedSpace))
        throw new Error(
          "This space already has a marker. Use Move to reposition it.",
        );
      const query = moving
        ? client().from("spatial_markers").update(values).eq("id", moving)
        : client().from("spatial_markers").insert(values);
      const { error } = await query.select().single();
      if (error) throw error;
      const currentIndex = pendingSpaces.findIndex(
        (candidate) => candidate.id === selectedSpace,
      );
      const nextRoom =
        workflow === "existing"
          ? pendingSpaces[currentIndex + 1] || pendingSpaces[currentIndex - 1]
          : undefined;
      await onRefresh();
      setPosition(null);
      setMoving("");
      setPlacing(false);
      if (workflow === "existing" && !moving) {
        setConfiguredThisSession((count) => count + 1);
        if (nextRoom) {
          setSelectedSpace(nextRoom.id);
          setNotice(
            `${roomLabel(space)} marker saved. ${roomLabel(nextRoom)} is selected next.`,
          );
        } else {
          setSelectedSpace("");
          setNotice(
            `${roomLabel(space)} marker saved. No unskipped rooms remain.`,
          );
        }
      } else setNotice("Marker saved.");
    } catch (e) {
      setNotice(sdkError(e, key));
    } finally {
      setBusy(false);
    }
  }
  async function pickSurface(clientX: number, clientY: number) {
    if (!editable || !sdk || !iframe.current || picking) return;
    setPicking(true);
    try {
      const bounds = iframe.current.getBoundingClientRect();
      const point = await raycastPosition(sdk, {
        x: clientX - bounds.left,
        y: clientY - bounds.top,
      });
      if (equipmentPlacement) {
        onEquipmentPosition?.(point);
        return;
      }
      setPlacing(false);
      setPosition(point);
      setNotice(
        "Model surface captured. Select an office and save the marker.",
      );
    } catch (error) {
      setNotice(sdkError(error, key));
    } finally {
      setPicking(false);
    }
  }
  const modelFloorSelect = (
    <select
      aria-label={t("3D model floor")}
      disabled={authoring}
      defaultValue=""
      onChange={(e) =>
        void sdk?.Floor.moveTo(Number(e.target.value)).catch((error) =>
          setNotice(sdkError(error, key)),
        )
      }
    >
      <option value="" disabled>
        {t("Model floor")}
      </option>
      {modelFloors.map((f) => (
        <option key={f.id} value={f.sequence}>
          {floorDisplayName({ name: f.name })}
        </option>
      ))}
    </select>
  );
  const headerEditSlot = fullView ? null : mobileEditSlot;
  const editAction = editable && (
    <button
      className={edit ? "button primary small" : "button secondary small"}
      aria-label={edit ? t("Finish editing") : t("Edit spaces")}
      disabled={
        !!viewpointSpaceId || (!edit && (!sdk || !canPlace || detailsOpen))
      }
      onClick={() => {
        if (edit) {
          closeEditing();
          return;
        }
        onStartEditing?.();
        setEdit(true);
        setWorkflow("existing");
        setPlacing(false);
        setPosition(null);
        setSelectedSpace("");
      }}
    >
      <MapPin size={15} aria-hidden="true" />
      <span className="admin-edit-label">
        {edit ? t("Finish Editing") : t("Edit Spaces")}
      </span>
    </button>
  );
  const askCraig =
    adminPreview && (authoring || fullView) ? undefined : onAskCraig;
  return (
    <div
      className={`viewer-workspace ${viewpointSpaceId ? "room-viewpoint-setting" : ""}`}
      data-admin-preview={adminPreview || undefined}
      data-admin-preview-details-open={
        adminPreview && detailsOpen ? true : undefined
      }
      data-preview-tour-open={tourPreview && guidedToursOpen}
    >
      <div className="viewer-toolbar">
        <span data-testid="matterport-connection" hidden>
          {sdkPhase === "ready"
            ? t("SDK connected")
            : sdkPhase === "connecting"
              ? t("Connecting SDK…")
              : sdkPhase === "unavailable"
                ? t("SDK unavailable")
                : t("Native viewer")}
        </span>
        <div className="actions">{!headerEditSlot && editAction}</div>
      </div>
      {active && headerEditSlot && createPortal(editAction, headerEditSlot)}
      <ViewerControlDock
        label={t("3D viewing controls")}
        iconOnly={tourPreview || mobileViewer}
        mobileRail={mobileViewer}
        portalTarget={experienceNavigation ? footerHost : undefined}
      >
        <div
          className="matterport-mode-controls"
          aria-label={t("3D Viewer mode")}
        >
          <button
            className="button secondary small"
            disabled={
              authoring ||
              sdkPhase === "unavailable" ||
              sdkPhase === "native" ||
              (sdkPhase === "ready" && !sdk?.Mode?.moveTo)
            }
            aria-busy={pendingMode === "DOLLHOUSE"}
            aria-label={t("Dollhouse")}
            data-control-help={
              sdkPhase === "connecting"
                ? t("Opens when the 3D tour is ready")
                : t("Dollhouse")
            }
            title={
              tourPreview
                ? undefined
                : sdkPhase === "connecting"
                  ? t("Opens when the 3D tour is ready")
                  : t("Dollhouse")
            }
            aria-pressed={
              active &&
              matterportMode === String(sdk?.Mode?.Mode.DOLLHOUSE || "")
            }
            onClick={() => requestMatterportMode("DOLLHOUSE")}
          >
            {pendingMode === "DOLLHOUSE" ? (
              <LoaderCircle size={14} className="mode-loading-icon" />
            ) : (
              <Box size={14} />
            )}
            <span className="viewer-control-label">{t("Dollhouse")}</span>
          </button>
          <button
            className="button secondary small"
            disabled={
              authoring ||
              sdkPhase === "unavailable" ||
              sdkPhase === "native" ||
              (sdkPhase === "ready" && !sdk?.Mode?.moveTo)
            }
            aria-busy={pendingMode === "INSIDE"}
            aria-label={t("Walkthrough")}
            data-control-help={
              sdkPhase === "connecting"
                ? t("Opens when the 3D tour is ready")
                : t("Walkthrough")
            }
            title={
              tourPreview
                ? undefined
                : sdkPhase === "connecting"
                  ? t("Opens when the 3D tour is ready")
                  : t("Walkthrough")
            }
            aria-pressed={
              active && matterportMode === String(sdk?.Mode?.Mode.INSIDE || "")
            }
            onClick={() => requestMatterportMode("INSIDE")}
          >
            {pendingMode === "INSIDE" ? (
              <LoaderCircle size={14} className="mode-loading-icon" />
            ) : (
              <Footprints size={14} />
            )}
            <span className="viewer-control-label">{t("Walkthrough")}</span>
          </button>
          <button
            className="button secondary small"
            disabled={
              authoring ||
              (!hasPublicFloorplan &&
                (sdkPhase === "unavailable" ||
                  sdkPhase === "native" ||
                  (sdkPhase === "ready" && !sdk?.Mode?.moveTo)))
            }
            aria-busy={!hasPublicFloorplan && pendingMode === "FLOORPLAN"}
            aria-label={t("View Floor Plan")}
            data-control-help={
              !hasPublicFloorplan && sdkPhase === "connecting"
                ? t("Opens when the 3D tour is ready")
                : t("View Floor Plan")
            }
            title={tourPreview ? undefined : t("View Floor Plan")}
            aria-pressed={
              hasPublicFloorplan
                ? !active
                : matterportMode === String(sdk?.Mode?.Mode.FLOORPLAN || "")
            }
            onClick={() => {
              if (hasPublicFloorplan && onFloorPlan) {
                stopDestinationMotion();
                closeGuidedTours();
                setAccessibilityOpen(false);
                onFloorPlan();
              } else requestMatterportMode("FLOORPLAN");
            }}
          >
            {pendingMode === "FLOORPLAN" ? (
              <LoaderCircle size={14} className="mode-loading-icon" />
            ) : (
              <MapIcon size={14} />
            )}
            <span className="viewer-control-label">{t("View Floor Plan")}</span>
          </button>
          <button
            className="button secondary small accessibility-button"
            type="button"
            aria-haspopup="dialog"
            aria-label={t("Accessibility")}
            title={tourPreview ? undefined : t("Accessibility")}
            aria-expanded={accessibilityOpen}
            disabled={authoring}
            onClick={() => {
              preloadAccessibilityPanel();
              if (tourPreview) closeGuidedTours();
              setAccessibilityOpen(true);
            }}
            onPointerEnter={preloadAccessibilityPanel}
            onFocus={preloadAccessibilityPanel}
          >
            <UniversalAccessIcon size={17} />
            <span className="viewer-control-label">{t("Accessibility")}</span>
          </button>
          <button
            className="button secondary small"
            type="button"
            aria-haspopup="dialog"
            aria-label={t("Guided tours")}
            title={tourPreview ? undefined : t("Guided tours")}
            aria-expanded={guidedToursOpen}
            disabled={authoring}
            onClick={openGuidedTours}
            onPointerEnter={() =>
              draftNarratedPreview
                ? preloadDraftGuidedTourPanel()
                : publicMode
                  ? preloadPublishedGuidedTourPanel()
                  : preloadGuidedPanel(tourPreview)
            }
            onFocus={() =>
              draftNarratedPreview
                ? preloadDraftGuidedTourPanel()
                : publicMode
                  ? preloadPublishedGuidedTourPanel()
                  : preloadGuidedPanel(tourPreview)
            }
          >
            <Route size={16} />
            <span className="viewer-control-label">{t("Guided tours")}</span>
          </button>
          {experienceNavigation && (
            <button
              type="button"
              className="button secondary small"
              aria-label={t("Reload 3D view")}
              title={tourPreview ? undefined : t("Reload 3D view")}
              disabled={
                (viewerStarted && sdkPhase === "connecting") || authoring
              }
              onClick={reloadViewer}
            >
              <RefreshCw size={16} />
              <span className="viewer-control-label">
                {t("Reload 3D view")}
              </span>
            </button>
          )}
        </div>
        {modelFloors.length > 1 &&
          (tourPreview || mobileViewer ? (
            <label className="viewer-model-floor-control">
              <Layers
                className="viewer-model-floor-icon"
                size={18}
                aria-hidden="true"
              />
              {modelFloorSelect}
            </label>
          ) : (
            modelFloorSelect
          ))}
        <button
          className="button secondary small"
          aria-label={fullView ? t("Exit Full View") : t("Open Full View")}
          title={
            tourPreview
              ? undefined
              : fullView
                ? t("Exit Full View")
                : t("Open Full View")
          }
          onClick={() => {
            const target = fullViewTarget();
            if (!target) return;
            if (document.fullscreenElement === target) {
              void document
                .exitFullscreen()
                .catch((e) => setNotice(message(e)));
            } else if (typeof target.requestFullscreen === "function") {
              void target
                .requestFullscreen({ navigationUI: "hide" })
                .catch((e) => setNotice(message(e)));
            } else setNotice("Full View is unavailable in this browser.");
          }}
        >
          {fullView ? <Minimize size={16} /> : <Maximize size={16} />}
          <span className="viewer-control-label">
            {fullView ? t("Exit Full View") : t("Full View")}
          </span>
        </button>
      </ViewerControlDock>
      {experienceNavigation &&
        !publicMode &&
        !active &&
        planNavigation &&
        !mobileViewer &&
        footerHost &&
        createPortal(
          <ViewerNavigationControls
            disabled={
              authoring || (active && (sdkPhase !== "ready" || navigating))
            }
            onMove={(direction) => void navigateViewport(direction)}
            onZoom={(direction) => void navigateViewport(direction)}
          />,
          footerHost,
        )}
      {accessibilityOpen && (
        <AccessibilityCenter
          data={data}
          scan={scan}
          publicMode={publicMode}
          publishedSource={accessibilityPublishedSource}
          selectedSpaceId={selectedSpaceId}
          ready={
            sdkPhase === "ready" &&
            active &&
            !edit &&
            !placing &&
            !equipmentPlacement &&
            !viewpointSpaceId &&
            !busy &&
            !navigating
          }
          navigate={goToRoom}
          navigateEquipment={
            sdk?.Camera?.lookAt ? goToAccessibleEquipment : undefined
          }
          onClose={() => setAccessibilityOpen(false)}
        />
      )}
      {guidedToursOpen && publicMode && experienceDevice ? (
        publishedTour &&
        !publishedLoading &&
        publishedTour.versionId === selectedPublishedVersion ? (
          <PublishedGuidedTourPlayer
            key={publishedTour.versionId}
            manifest={publishedTour}
            tourOptions={publishedOptions}
            onSelectTour={(id) => {
              guidedTourSession.current++;
              setPublishedTour(null);
              setSelectedPublishedTourId(id);
            }}
            device={experienceDevice}
            ready={
              sdkPhase === "ready" &&
              sweepsReady &&
              active &&
              !authoring &&
              !busy
            }
            navigate={goToPublishedNarratedStop}
            cameraOrbit={runDraftNarratedOrbit}
            cameraSequence={(stop, playback, motion) =>
              runDraftCameraSequence(stop, playback, motion, true)
            }
            onClose={closeGuidedTours}
            onExplore={onSearchSpaces}
            onContact={onAskCraig}
          />
        ) : (
          <section
            role="dialog"
            aria-label="Guided tour"
            className="deferred-viewer-panel"
          >
            <h3>
              {publishedLoading ? "Loading guided tour…" : "Tour coming soon"}
            </h3>
            <PublishedTourSelector
              options={publishedOptions}
              value={selectedPublishedTourId || ""}
              onChange={(id) => {
                guidedTourSession.current++;
                setPublishedTour(null);
                setSelectedPublishedTourId(id);
              }}
            />
            <p>
              {publishedError ||
                "An approved guided tour will appear here when it is published. You can continue exploring independently."}
            </p>
            <button
              type="button"
              className="button secondary"
              onClick={closeGuidedTours}
            >
              Continue exploring
            </button>
          </section>
        )
      ) : guidedToursOpen &&
        draftNarratedPreview &&
        experienceDevice &&
        tourDraft ? (
        <DraftGuidedTourPlayer
          key={scanId}
          data={data}
          scan={scan}
          draft={tourDraft}
          analyticsScope={
            adminPreview &&
            editable &&
            tourDraftUserId &&
            !new URLSearchParams(window.location.search).has(
              "guidedTourPoint",
            ) &&
            !new URLSearchParams(window.location.search).has("guidedTourAction")
              ? {
                  userId: tourDraftUserId,
                  scanId: String(scan.id),
                  modelId: String(scan.model_id),
                }
              : undefined
          }
          initialMode={fullDraftTourPreview ? "complete" : "quick"}
          previewStopId={draftPreviewStopId}
          previewPointId={
            fullDraftTourPreview
              ? new URLSearchParams(window.location.search).get(
                  "guidedTourPoint",
                ) || undefined
              : undefined
          }
          previewActionId={
            fullDraftTourPreview
              ? new URLSearchParams(window.location.search).get(
                  "guidedTourAction",
                ) || undefined
              : undefined
          }
          autoStart={
            fullDraftTourPreview &&
            new URLSearchParams(window.location.search).get(
              "guidedTourAutoStart",
            ) === "1"
          }
          withoutVoice={
            fullDraftTourPreview &&
            new URLSearchParams(window.location.search).get(
              "guidedTourWithoutVoice",
            ) === "1"
          }
          device={experienceDevice}
          ready={
            sdkPhase === "ready" &&
            sweepsReady &&
            guidedToursOpenRef.current &&
            !authoring &&
            active &&
            !edit &&
            !placing &&
            !equipmentPlacement &&
            !viewpointSpaceId &&
            !busy
          }
          navigate={goToDraftNarratedStop}
          cameraOrbit={runDraftNarratedOrbit}
          cameraSequence={runDraftCameraSequence}
          onClose={closeGuidedTours}
          onExplore={onSearchSpaces}
          onExploreCategory={onExploreTourCategory}
          onContact={onAskCraig}
        />
      ) : guidedToursOpen && draftNarratedPreview && !tourDraft ? (
        <section
          role="dialog"
          aria-label="Guided tour preview"
          className="deferred-viewer-panel"
        >
          <h3>Shared draft unavailable</h3>
          <p>
            Open Guided tours to load or create a shared draft before
            previewing.
          </p>
          <button
            type="button"
            className="button secondary"
            onClick={closeGuidedTours}
          >
            Close preview
          </button>
        </section>
      ) : guidedToursOpen && tourPreview && experienceDevice ? (
        <TourPreviewPlayer
          key={scanId}
          data={data}
          scan={scan}
          publishedSource={accessibilityPublishedSource}
          device={experienceDevice}
          ready={
            sdkPhase === "ready" &&
            sweepsReady &&
            active &&
            !edit &&
            !placing &&
            !equipmentPlacement &&
            !viewpointSpaceId &&
            !busy
          }
          navigating={navigating}
          navigate={goToPreviewStop}
          lookAround={
            experienceNavigation && sdk?.Camera?.rotate
              ? lookAroundPreviewStop
              : undefined
          }
          onClose={closeGuidedTours}
          onCurrentEquipmentChange={setTourEquipment}
          onCurrentEquipmentGroupChange={setTourEquipmentGroup}
          onEdit={adminPreview && editable ? onEditGuidedTour : undefined}
        />
      ) : (
        guidedToursOpen && (
          <GuidedTours
            key={scanId}
            data={data}
            scan={scan}
            publishedSource={accessibilityPublishedSource}
            ready={
              sdkPhase === "ready" &&
              sweepsReady &&
              active &&
              !edit &&
              !placing &&
              !equipmentPlacement &&
              !viewpointSpaceId &&
              !busy
            }
            navigating={navigating}
            navigate={(room, context) =>
              goToLegacyTourStop("amenities", room, context)
            }
            navigateEquipment={
              sdk?.Camera?.lookAt
                ? (item, context) =>
                    goToLegacyTourStop("equipment", item, context)
                : undefined
            }
            onClose={closeGuidedTours}
            onEdit={adminPreview && editable ? onEditGuidedTour : undefined}
          />
        )
      )}
      {notice && sdkPhase !== "unavailable" && !viewpointSpaceId && (
        <div className="notice" role="status">
          <p>{t(notice)}</p>
          {savedViewpointRoomId && (
            <div className="actions">
              <button
                className="button primary small"
                disabled={!sdk || navigating}
                onClick={() => {
                  const room = data.spaces.find(
                    (row) => row.id === savedViewpointRoomId,
                  );
                  setSavedViewpointRoomId("");
                  if (room) void goToRoom(room);
                }}
              >
                {t("Test Room Navigation")}
              </button>
              <button
                className="button secondary small"
                onClick={() => {
                  setSavedViewpointRoomId("");
                  setNotice("");
                }}
              >
                {t("Close")}
              </button>
            </div>
          )}
        </div>
      )}
      {edit && (
        <div className="editor-bar">
          <button
            className="icon-button editor-bar-close"
            type="button"
            aria-label={
              workflow === "create"
                ? t("Cancel Add Space")
                : workflow === "move"
                  ? t("Cancel Marker Move")
                  : t("Close Marker Setup")
            }
            onClick={closeEditing}
          >
            <X size={17} />
          </button>
          <p>
            {workflow === "create"
              ? t(
                  "Create Space: capture a verified doorway position, then continue to the new-space form.",
                )
              : workflow === "move"
                ? t(
                    "Edit Marker Position: capture and preview a replacement position for this marker.",
                  )
                : t(
                    "Add Marker to Existing Space: select a registered room, walk to its actual doorway, capture a model position, preview it, then save.",
                  )}
          </p>
          <button
            className="button secondary small"
            disabled={!sdk?.Renderer?.getWorldPositionData || picking}
            onClick={() => {
              setPlacing(!placing);
              setPosition(null);
            }}
          >
            {placing ? t("Cancel placement") : t("Choose Doorway Position")}
          </button>
          <button
            className="button secondary small"
            onClick={() => {
              const p = latestPosition.current;
              if (p) {
                setPosition({ ...p });
                setNotice("Model position captured. Select a space and save.");
              } else setNotice("Point at a valid model surface first.");
            }}
          >
            {t("Capture pointer position")}
          </button>
          {workflow !== "create" && (
            <select
              aria-label={t("Select Existing Room")}
              value={selectedSpace}
              onChange={(e) => {
                const room = spaces.find(
                  (space) => space.id === e.target.value,
                );
                if (room) selectExistingRoom(room);
                else setSelectedSpace("");
              }}
            >
              <option value="">{t("Select Existing Room")}</option>
              {(workflow === "move"
                ? spaces.filter((space) => space.id === selectedSpace)
                : missingSpaces.filter((space) => !hasDuplicateNumber(space))
              ).map((space) => (
                <option key={space.id} value={space.id}>
                  {roomLabel(space)}
                </option>
              ))}
            </select>
          )}
          {position && workflow === "create" && onCreateAt && (
            <button
              className="button primary small"
              onClick={() => {
                const point = { ...position };
                setPosition(null);
                setEdit(false);
                setNotice("");
                onCreateAt(point);
              }}
            >
              {t("Use Doorway Position")}
            </button>
          )}
          {position && (
            <button
              className="button secondary small"
              onClick={() => {
                setPosition(null);
                setPlacing(true);
              }}
            >
              {t("Adjust Doorway Position")}
            </button>
          )}
          <button
            className="button primary small"
            disabled={!position || !selectedSpace || busy}
            onClick={persist}
          >
            {busy
              ? t("Saving…")
              : moving
                ? t("Save new position")
                : workflow === "existing"
                  ? t("Save and continue")
                  : t("Save marker")}
          </button>
          {workflow === "existing" && (
            <>
              <button
                className="text-button"
                disabled={
                  !selectedSpace ||
                  pendingSpaces.findIndex(
                    (space) => space.id === selectedSpace,
                  ) <= 0
                }
                onClick={() => selectRelativeRoom(-1)}
              >
                {t("Previous room")}
              </button>
              <button
                className="text-button"
                disabled={
                  !selectedSpace ||
                  pendingSpaces.findIndex(
                    (space) => space.id === selectedSpace,
                  ) >=
                    pendingSpaces.length - 1
                }
                onClick={() => selectRelativeRoom(1)}
              >
                {t("Next unmarked room")}
              </button>
              <button
                className="text-button"
                disabled={!selectedSpace}
                onClick={skipSelectedRoom}
              >
                {t("Skip room")}
              </button>
              <button
                className="text-button"
                onClick={() => {
                  setEdit(false);
                  setWorkflow(null);
                  setPosition(null);
                  setPlacing(false);
                  setSelectedSpace("");
                  setNotice(
                    "Marker setup paused. Reopen it later to resume with the remaining rooms.",
                  );
                }}
              >
                {t("Finish and resume later")}
              </button>
              <section
                className="missing-markers"
                aria-label={t("Rooms Without Markers")}
              >
                <div className="missing-markers-heading">
                  <div>
                    <strong>{t("Rooms Without Markers")}</strong>
                    <small>
                      {spaces.length - missingSpaces.length} {t("of")}{" "}
                      {spaces.length} {t("rooms marked ·")}
                      {missingSpaces.length}
                      {t("remaining ·")} {configuredThisSession}
                      {t("configured this session ·")} {skippedSpaces.length}
                      {t("skipped ·")}{" "}
                      {
                        missingSpaces.filter((space) =>
                          hasDuplicateNumber(space),
                        ).length
                      }{" "}
                      {t("number conflicts")}
                    </small>
                  </div>
                  <input
                    type="search"
                    aria-label={t("Search rooms without markers")}
                    placeholder={t("Search room number")}
                    value={roomSearch}
                    onChange={(event) => setRoomSearch(event.target.value)}
                  />
                </div>
                <div className="missing-marker-list">
                  {filteredMissingSpaces.map((space) => {
                    const status = spaceStatus(data, space);
                    const skipped = skippedSpaces.includes(space.id);
                    const duplicate = hasDuplicateNumber(space);
                    return (
                      <article
                        key={space.id}
                        className={selectedSpace === space.id ? "selected" : ""}
                      >
                        <div>
                          <strong>{roomLabel(space)}</strong>
                          <small>{t(spaceTypeLabel(space.type))}</small>
                        </div>
                        <span
                          className="marker-room-status"
                          style={{ color: occupancyColors[status] }}
                        >
                          {t(occupancyStatusLabel(status))}
                        </span>
                        <small>
                          {duplicate
                            ? t("Duplicate room number")
                            : skipped
                              ? t("Skipped")
                              : t("Marker missing")}
                        </small>
                        <small>
                          {roomViewpoint(data, scan, space.id)
                            ? t("Viewpoint saved")
                            : t("No viewpoint")}
                        </small>
                        <button
                          className="button secondary small"
                          disabled={duplicate}
                          onClick={() => selectExistingRoom(space)}
                        >
                          {duplicate
                            ? t("Review duplicate")
                            : t("Mark Doorway")}
                        </button>
                      </article>
                    );
                  })}
                  {!filteredMissingSpaces.length && (
                    <p className="muted">
                      {missingSpaces.length
                        ? t("No rooms match this search.")
                        : t(
                            "Every registered room has a marker in this 3D Space.",
                          )}
                    </p>
                  )}
                </div>
                <small>
                  {t(
                    "Marker positions always come from a confirmed 3D model surface. Blueprint pixels and room viewpoints are never reused as marker XYZ coordinates.",
                  )}
                </small>
              </section>
            </>
          )}
        </div>
      )}
      {captureTourStop && editable && !publicMode && (
        <div
          className="room-viewpoint-capture"
          role="region"
          aria-label="Capture guided tour viewpoint"
        >
          <strong>
            {captureTourStop.quick
              ? `Quick setup · Stop ${captureTourStop.position} of ${captureTourStop.total}`
              : captureTourStop.sequenceCapture
                ? "Capture camera sequence scan point"
                : "Capture tour viewpoint"}
            {" · "}
            {captureTourStop.title}
          </strong>
          <span>
            {captureTourStop.quick
              ? "Walk to this stop, face its subject, then save. Saving confirms this is the correct location and camera direction."
              : "Walk to the approved public location in Inside view, face the subject, and wait for movement to finish."}
          </span>
          {(captureTourStop.quick || captureTourStop.sequenceCapture) &&
            (tourCaptureFloors.length > 1 ||
              !tourCaptureFloors.some(
                (floor) => floor.id === captureTourStop.floorId,
              )) && (
              <label>
                Setup floor
                <select
                  value={captureTourStop.floorId}
                  disabled={tourCaptureSaving}
                  onChange={(event) =>
                    onTourCaptureFloorChange?.(event.target.value)
                  }
                >
                  <option value="" disabled>
                    Choose a published floor
                  </option>
                  {tourCaptureFloors.map((floor) => (
                    <option key={String(floor.id)} value={String(floor.id)}>
                      {String(floor.name || floor.floor_number || "Floor")}
                    </option>
                  ))}
                </select>
              </label>
            )}
          {captureTourStop.quick &&
            tourCaptureFloors.length === 1 &&
            tourCaptureFloors[0].id === captureTourStop.floorId && (
              <span>
                Floor:{" "}
                {String(
                  tourCaptureFloors[0].name ||
                    tourCaptureFloors[0].floor_number ||
                    "Floor",
                )}
              </span>
            )}
          {tourCaptureError && <p role="alert">{tourCaptureError}</p>}
          <button
            type="button"
            className="button secondary small"
            disabled={
              sdkPhase !== "ready" ||
              !sweepsReady ||
              busy ||
              navigating ||
              tourCaptureSaving ||
              !captureTourStop.floorId
            }
            onClick={async () => {
              if (tourCaptureInFlight.current) return;
              const version = tourCaptureVersion.current;
              tourCaptureInFlight.current = true;
              setTourCaptureSaving(true);
              try {
                const point = captureTourViewpoint(
                  scan,
                  cameraPose.current,
                  currentSweep.current,
                  sweeps.current,
                );
                const screenshot = await Promise.race([
                  capturePanoramaFrame(sdk?.Renderer, {
                    width: 192,
                    height: 108,
                    pixelRatio: 1,
                  }),
                  new Promise<undefined>((resolve) =>
                    window.setTimeout(() => resolve(undefined), 2500),
                  ),
                ]);
                if (version !== tourCaptureVersion.current) return;
                setTourCaptureError("");
                await onCaptureTourStop?.(
                  captureTourStop.id,
                  {
                    buildingId: String(scan.building_id),
                    scanId: String(scan.id),
                    modelId: String(scan.model_id),
                    floorId: captureTourStop.floorId,
                    sweepId: String(point.sweep_id),
                    rotationX: Number(point.rotation_x),
                    rotationY: Number(point.rotation_y),
                    positionX: Number(point.position_x),
                    positionY: Number(point.position_y),
                    positionZ: Number(point.position_z),
                    capturedAt: new Date().toISOString(),
                    thumbnailDataUrl:
                      screenshot && screenshot.length < 70_000
                        ? screenshot
                        : undefined,
                  },
                  captureTourStop.target,
                );
              } catch (error) {
                if (version !== tourCaptureVersion.current) return;
                setTourCaptureError(
                  error instanceof Error
                    ? error.message
                    : "Could not capture this location.",
                );
              } finally {
                if (version === tourCaptureVersion.current) {
                  tourCaptureInFlight.current = false;
                  setTourCaptureSaving(false);
                }
              }
            }}
          >
            {tourCaptureSaving
              ? "Saving view…"
              : captureTourStop.quick
                ? "Save view & next"
                : captureTourStop.sequenceCapture
                  ? "Capture Current View"
                  : "Capture Current Viewpoint"}
          </button>
          <button
            type="button"
            className="button secondary small"
            disabled={captureTourStop.quick && tourCaptureSaving}
            onClick={() => {
              tourCaptureVersion.current += 1;
              onCancelTourCapture?.();
            }}
          >
            {captureTourStop.quick ? "Finish setup" : "Cancel"}
          </button>
        </div>
      )}
      {viewpointSpaceId && editable && !publicMode && (
        <div
          className="room-viewpoint-capture"
          ref={viewpointPanel}
          tabIndex={-1}
          role="region"
          aria-label={t("Set Room Viewpoint")}
          aria-busy={busy}
        >
          <strong>
            {t("Set Room Viewpoint ·")}{" "}
            {String(
              data.spaces.find((s) => s.id === viewpointSpaceId)
                ?.office_number || "",
            )}
          </strong>
          <span>
            {t(
              "Walk to the actual entrance in Inside view, face the doorway, then capture.",
            )}
          </span>
          {(!viewpointReady || viewpointError) && (
            <p role="alert">
              {t(
                viewpointError ||
                  "The 3D connection is not ready. Wait for the viewer, then retry viewpoint setup.",
              )}
            </p>
          )}
          {!viewpointReady && (
            <button
              className="button secondary small"
              onClick={() =>
                setViewpointError(
                  viewpointReady
                    ? ""
                    : "The 3D connection is not ready. Wait for the viewer, then retry viewpoint setup.",
                )
              }
            >
              {t("Retry viewpoint setup")}
            </button>
          )}
          {notice && <p role="status">{t(notice)}</p>}
          <button
            className="button secondary small"
            disabled={!viewpointReady || busy || navigating}
            onClick={() => {
              try {
                const { room } = viewpointRoom(data, scan, viewpointSpaceId);
                setViewpointError("");
                setViewpointDraft(
                  captureViewpoint(
                    scan,
                    room,
                    cameraPose.current,
                    currentSweep.current,
                    sweeps.current,
                  ),
                );
                setNotice(
                  "Entrance captured. Save this viewpoint or walk elsewhere and capture again.",
                );
              } catch (error) {
                setViewpointDraft(null);
                setViewpointError(sdkError(error, key));
              }
            }}
          >
            {t("Capture Current Viewpoint")}
          </button>
          {viewpointDraft && (
            <>
              <span>
                {t("Captured sweep")}: {String(viewpointDraft.sweep_id)}
              </span>
              <span>
                {t("Saved coordinates")}: {String(viewpointDraft.position_x)},{" "}
                {String(viewpointDraft.position_y)},{" "}
                {String(viewpointDraft.position_z)} · {t("Camera rotation")}:{" "}
                {String(viewpointDraft.rotation_x)},{" "}
                {String(viewpointDraft.rotation_y)}
              </span>
              <button
                className="button secondary small"
                disabled={busy || navigating || !viewpointReady}
                onClick={async () => {
                  if (!sdk || !viewpointDraft || navigating) return;
                  setNavigating(true);
                  setViewpointError("");
                  try {
                    viewpointRoom(data, scan, viewpointSpaceId);
                    await navigateToRoom(
                      sdk,
                      { id: "captured-viewpoint", ...viewpointDraft },
                      sweeps.current,
                      reducedMotion,
                    );
                  } catch (error) {
                    setViewpointError(sdkError(error, key));
                  } finally {
                    setNavigating(false);
                  }
                }}
              >
                {t("Preview Captured View")}
              </button>
              <button
                className="button primary small"
                disabled={busy || navigating || !viewpointReady}
                onClick={() => void saveViewpoint()}
              >
                {t(busy ? "Saving…" : "Save Room Viewpoint")}
              </button>
            </>
          )}
          <button
            className="text-button"
            disabled={busy}
            onClick={() => {
              setViewpointDraft(null);
              setViewpointError("");
              setNotice("");
              onFinishViewpoint();
            }}
          >
            {t("Cancel viewpoint setup")}
          </button>
        </div>
      )}
      {editable && !publicMode && equipmentViewpointItem && (
        <EquipmentViewpointPanel
          key={`${scan.id}:${equipmentViewpointItem.id}`}
          item={equipmentViewpointItem}
          ready={viewpointReady && !navigating}
          capture={() =>
            captureEquipmentViewpoint(
              scan,
              equipmentViewpointItem,
              cameraPose.current,
              currentSweep.current,
              sweeps.current,
            )
          }
          preview={async (item) => {
            const target = equipmentViewpoint(item);
            if (!sdk || !target || !nearestEquipmentSweep(item, sweeps.current))
              throw new Error(
                "The captured viewpoint is unavailable. Capture a new equipment view.",
              );
            await navigateToRoom(sdk, target, sweeps.current, true);
          }}
          onSaved={onRefresh}
          onClose={onFinishEquipmentViewpoint}
        />
      )}
      <div
        ref={host}
        className={`viewer-frame${experienceNavigation ? " viewer-frame-custom-footer" : ""}`}
        data-render-health={panoramaRenderFailed ? "blank" : undefined}
        data-panorama-transition={arrivalSurface.phase}
        data-fit-x={fitViewport?.x}
        data-fit-y={fitViewport?.y}
        data-fit-width={fitViewport?.width}
        data-fit-height={fitViewport?.height}
        data-fit-viewport={
          fitViewport ? JSON.stringify(fitViewport) : undefined
        }
      >
        {experienceNavigation &&
          active &&
          viewerUnavailable &&
          !recoveryDismissed &&
          !spaceSearchOpen &&
          createPortal(
            <div
              className="viewer-recovery-layer"
              data-admin-preview={adminPreview || undefined}
            >
              <aside className="viewer-load-error" role="alert">
                <button
                  type="button"
                  className="button secondary small viewer-recovery-close"
                  aria-label={t("Close")}
                  onClick={() => setRecoveryDismissed(true)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
                <strong>
                  {t(
                    panoramaRenderFailed
                      ? "3D image could not load"
                      : iframeFailed || !loaded
                        ? "3D walkthrough unavailable"
                        : "Interactive 3D controls unavailable",
                  )}
                </strong>
                <p>
                  {t(
                    panoramaRenderFailed
                      ? "The 3D image is not displaying. Reload the 3D view or continue with the complete 2D floor map."
                      : notice ||
                          (iframeFailed || !loaded
                            ? "The 3D walkthrough could not load. Check your connection and try again."
                            : "Retry the experience or continue using Search Spaces."),
                  )}
                </p>
                <div className="viewer-recovery-actions">
                  {onSearchSpaces && (
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => {
                        setRecoveryDismissed(true);
                        onSearchSpaces();
                      }}
                    >
                      {t("Search Spaces")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={reloadViewer}
                  >
                    {t("Retry experience")}
                  </button>
                  {onFloorPlan && (
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => {
                        setRecoveryDismissed(true);
                        onFloorPlan();
                      }}
                    >
                      {t("View Floor Plan")}
                    </button>
                  )}
                </div>
              </aside>
            </div>,
            fullViewTarget() || document.body,
          )}
        {active &&
          experienceNavigation &&
          selectedSpaceId &&
          sdk &&
          !authoring &&
          arrivedRoom.current === selectedSpaceId &&
          !navigating &&
          roomViewpoint(data, scan, selectedSpaceId) && (
            <RoomViewControls
              key={selectedSpaceId}
              roomNumber={String(
                data.spaces.find((room) => room.id === selectedSpaceId)
                  ?.office_number || "",
              )}
              onLookLeft={() => void turnSelectedRoom(-90)}
              onLookRight={() => void turnSelectedRoom(90)}
              onSavedView={() => {
                const room = data.spaces.find(
                  (room) => room.id === selectedSpaceId,
                );
                if (room) {
                  stopDestinationMotion();
                  navigationVersion.current++;
                  void goToRoom(room, false);
                }
              }}
              onLookAround={() => {
                const room = data.spaces.find(
                  (room) => room.id === selectedSpaceId,
                );
                if (room) {
                  stopDestinationMotion();
                  navigationVersion.current++;
                  void goToRoom(room, true);
                }
              }}
            />
          )}
        {active &&
          destinationMotion &&
          createPortal(
            <div
              className="destination-motion-status"
              data-admin-preview={adminPreview || undefined}
            >
              {destinationMotion.phase !== "ready" && (
                <span role="status">
                  {destinationMotion.phase === "traveling"
                    ? t("Moving to {{value0}}…", {
                        value0: destinationMotion.label,
                      })
                    : t("Looking around")}
                </span>
              )}
              <button
                type="button"
                className="button secondary small"
                onClick={() => {
                  if (destinationMotion.phase === "ready")
                    destinationRequest.current?.play?.();
                  else stopDestinationMotion();
                }}
              >
                {t(
                  destinationMotion.phase === "ready"
                    ? "Play animated look-around"
                    : "Stop animation",
                )}
              </button>
            </div>,
            fullViewTarget() || document.body,
          )}
        {!loaded && (
          <div className="viewer-loading">
            {timedOut
              ? t(
                  "Showcase is taking longer to load. Check model sharing permissions or open the original viewer.",
                )
              : t("Loading 3D Viewer…")}
          </div>
        )}
        {viewerStarted && webglSupported && (
          <iframe
            key={`${scanId}-${viewerRevision}`}
            ref={iframe}
            title={scan.name || t("3D Space")}
            src={
              !useSdk && nativeLocation?.scanId === scanId
                ? nativeLocation.url
                : embedUrl(
                    original,
                    useSdk ? key : undefined,
                    experienceNavigation,
                  )
            }
            onLoad={() => {
              setIframeFailed(false);
              setLoaded(true);
            }}
            onError={() => {
              setIframeFailed(true);
              setSdkPhase("unavailable");
              setNotice(
                publicMode
                  ? "3D Viewer unavailable. Check your connection and try again."
                  : "3D Viewer could not load. Check model permissions and your network.",
              );
            }}
            allow="xr-spatial-tracking; accelerometer; gyroscope; autoplay; web-share"
          />
        )}
        {active && arrivalSurface.phase !== "idle" && (
          <div
            className="panorama-transition-cover"
            data-phase={arrivalSurface.phase}
            aria-hidden="true"
          >
            {arrivalSurface.url ? (
              <img src={arrivalSurface.url} alt="" />
            ) : (
              <ReceptionBackdrop viewport={experienceNavigation} />
            )}
          </div>
        )}
        <ViewerIdentity
          receptionFirst={experienceNavigation}
          receptionViewport={experienceNavigation}
          preparing={
            !iframeFailed &&
            sdkPhase !== "unavailable" &&
            (!loaded ||
              (Boolean(key) &&
                useSdk &&
                (sdkPhase !== "ready" ||
                  panoramaWarming ||
                  (arrivalSurface.phase === "idle" &&
                    focusRoomReady &&
                    directSpaceNavigationId !== focusSpaceId &&
                    animatedFocusRequest !== undefined &&
                    (revealedRoomRequest?.requestId !== animatedFocusRequest ||
                      revealedRoomRequest.spaceId !== focusSpaceId)))))
          }
          failed={
            panoramaRenderFailed ||
            iframeFailed ||
            sdkPhase === "unavailable" ||
            (!loaded && timedOut)
          }
        />

        {experienceNavigation && (
          <div className="viewer-footer-surface" aria-hidden="true" />
        )}
        <ViewerPlatformBrand
          mobileDetailsLauncher={mobileDetailsLauncher}
          mobileTagAnchor={mobileTagAnchor}
          showCredit={
            !(experienceNavigation && mobileViewer) ||
            (adminPreview && fullView)
          }
          onAskCraig={askCraig}
          detached={experienceNavigation}
          previewDevice={tourPreview ? experienceDevice : undefined}
        />
        {experienceNavigation &&
          !active &&
          footerHost &&
          createPortal(
            <ViewerPlatformBrand
              onAskCraig={askCraig}
              showCredit={!mobileViewer}
              detached
              previewDevice={tourPreview ? experienceDevice : undefined}
            />,
            footerHost,
          )}
        {active &&
          selectedSpaceId &&
          (publicMode
            ? true
            : adminPreview &&
              !mobileViewer &&
              !authoring &&
              !popup &&
              (!visibleSpaceIds || visibleSpaceIds.includes(selectedSpaceId)) &&
              !detailsOpen) &&
          !equipmentPlacement && (
            <RoomLabels
              sdk={sdk}
              host={host}
              data={data}
              scanId={scanId}
              visibleSpaceIds={[selectedSpaceId]}
              selected={selectedSpaceId}
              onSelect={(room) => {
                setPopup(null);
                onSelectSpace?.(room.id);
                callbacks.current.onDetails(room);
              }}
            />
          )}
        {active &&
          equipmentCard &&
          !equipmentPlacement &&
          (!publicMode || !detailsOpen) && (
            <EquipmentInfoCard
              key={`equipment-details-${equipmentCard.id}`}
              item={equipmentCard}
              location={equipmentLocation(equipmentCard, data)}
              sdk={sdk}
              host={host}
              admin={!publicMode}
              shareUrl={
                !authoring &&
                reachedEquipmentId === equipmentCard.id &&
                !navigating &&
                matterportMode === "mode.inside" &&
                publishedShareEquipment?.some(
                  (item) =>
                    item.id === equipmentCard.id &&
                    item.review_status === "Approved" &&
                    item.public_published === true &&
                    item.visible !== false,
                )
                  ? poiShareUrl(
                      location.origin,
                      "equipment",
                      String(equipmentCard.id),
                      publicMode ? publishedShareSpaces : undefined,
                      publicMode ? publishedShareEquipment : undefined,
                    )
                  : undefined
              }
              onClose={() => setEquipmentCard(null)}
              onBack={
                onBackToEquipment &&
                (() => {
                  setEquipmentCard(null);
                  if (guidedToursOpenRef.current) closeGuidedTours();
                  if (accessibilityOpenRef.current) setAccessibilityOpen(false);
                  onBackToEquipment();
                })
              }
            />
          )}
        {active && equipmentDraftPosition && !equipmentPlacement && (
          <EquipmentMarkers
            sdk={sdk}
            host={host}
            items={[
              {
                id: "equipment-placement-preview",
                name: t("Equipment"),
                matterport_tag_id: "connectlabs:preview",
                position_x: equipmentDraftPosition.x,
                position_y: equipmentDraftPosition.y,
                position_z: equipmentDraftPosition.z,
              },
            ]}
          />
        )}
        {active &&
          tourPreview &&
          guidedToursOpen &&
          tourEquipment &&
          !equipmentPlacement && (
            <EquipmentTourIndicator
              key={`tour-equipment-${tourEquipment.id}`}
              sdk={sdk}
              host={host}
              item={tourEquipment}
            />
          )}
        {active &&
          tourPreview &&
          guidedToursOpen &&
          !equipmentPlacement &&
          tourEquipmentGroup.map((item, index) => (
            <EquipmentTourIndicator
              key={`tour-group-${item.id}`}
              sdk={sdk}
              host={host}
              item={item}
              priority={index}
              chapter
            />
          ))}
        {active && !equipmentPlacement && (
          <EquipmentMarkers
            sdk={sdk}
            host={host}
            selected={
              equipmentCard?.matterport_tag_id
                ? String(equipmentCard.matterport_tag_id)
                : undefined
            }
            items={(() => {
              const items = data.equipment.filter(
                (item) =>
                  item.scan_id === scanId &&
                  item.visible !== false &&
                  String(item.matterport_tag_id).startsWith("connectlabs:") &&
                  (!publicMode ||
                    (item.review_status === "Approved" &&
                      item.public_published === true)),
              );
              if (
                !equipmentCard ||
                items.some(
                  (item) =>
                    item.matterport_tag_id === equipmentCard.matterport_tag_id,
                )
              )
                return items;
              const native = nativeEquipmentTags.find(
                (tag) =>
                  tag.matterport_tag_id === equipmentCard.matterport_tag_id,
              );
              const selected = {
                ...native,
                ...equipmentCard,
                ...(native && hasEquipmentPosition(native)
                  ? {
                      position_x: native.position_x,
                      position_y: native.position_y,
                      position_z: native.position_z,
                    }
                  : {}),
                stem_vector_x:
                  native?.stem_vector_x ?? equipmentCard.stem_vector_x,
                stem_vector_y:
                  native?.stem_vector_y ?? equipmentCard.stem_vector_y,
                stem_vector_z:
                  native?.stem_vector_z ?? equipmentCard.stem_vector_z,
              };
              return hasEquipmentPosition(selected)
                ? [...items.filter((item) => item.id !== selected.id), selected]
                : items;
            })()}
            onSelect={(item) => {
              setEquipmentCard(item);
              onEquipmentSelect?.(item);
            }}
          />
        )}
        {equipmentPlacement && (
          <div className="equipment-placement-actions">
            <p>
              {t(
                sdk && canPlace
                  ? "Select an equipment location in the 3D Space."
                  : "The 3D Space is still loading. You can enter a saved position in the equipment editor.",
              )}
            </p>
            <button
              type="button"
              className="button secondary small"
              onClick={onCancelEquipmentPlacement}
            >
              {t("Cancel")}
            </button>
          </div>
        )}
        {(placing || (equipmentPlacement && !!sdk && canPlace)) && (
          <button
            className="marker-placement-target"
            aria-label={t(
              "Choose a model surface; press Enter to select the center",
            )}
            aria-busy={picking}
            onClick={(event) => {
              if (event.detail === 0 && iframe.current) {
                const rect = iframe.current.getBoundingClientRect();
                void pickSurface(
                  rect.left + rect.width / 2,
                  rect.top + rect.height / 2,
                );
              } else void pickSurface(event.clientX, event.clientY);
            }}
          >
            <span>
              {picking
                ? t("Finding model surface…")
                : t("Click or tap a floor, wall, or desk")}
            </span>
          </button>
        )}
        {popup &&
          popupMarker &&
          popupMarkerPosition &&
          validPosition(popupMarkerPosition) &&
          active &&
          !viewpointSpaceId &&
          !detailsOpen && (
            <MarkerPopup
              publicMode={publicMode}
              shareUrl={
                !authoring &&
                ((publicMode && accessibilityPublishedSource) ||
                  (adminPreview &&
                    publishedShareSpaces?.some(
                      (room) => room.id === popup.id,
                    ))) &&
                arrivedRoom.current === popup.id &&
                !navigating &&
                matterportMode === "mode.inside"
                  ? poiShareUrl(
                      location.origin,
                      "space",
                      String(popup.id),
                      // Admin's catalog may not contain every public floor.
                      // Stable IDs avoid ambiguous global room-number slugs.
                      publicMode ? publishedShareSpaces : undefined,
                    )
                  : undefined
              }
              sdk={sdk}
              host={host}
              markerAnchor={popupMarkerPosition}
              space={data.spaces.find((s) => s.id === popup.id) || popup}
              data={data}
              onNavigate={() => void goToRoom(popup, adminPreview)}
              onEnquire={
                onSpaceEnquiry
                  ? () =>
                      onSpaceEnquiry(
                        data.spaces.find((s) => s.id === popup.id) || popup,
                      )
                  : undefined
              }
              hasViewpoint={!!roomViewpoint(data, scan, popup.id)}
              onSetViewpoint={
                editable && onSetViewpoint
                  ? () => {
                      setPopup(null);
                      onSetViewpoint(popup);
                    }
                  : undefined
              }
              onClose={() => setPopup(null)}
              onDetails={() => {
                setPopup(null);
                callbacks.current.onDetails(
                  data.spaces.find((s) => s.id === popup.id) || popup,
                );
              }}
            />
          )}
        {showOccupancyFooter && (
          <>
            {occupancyFilter !== "All" && !visibleMarkerCount && (
              <p className="occupancy-filter-empty" role="status">
                {t("No visible room markers match this filter.")}
              </p>
            )}
            <OccupancyFilterFooter
              value={occupancyFilter || "All"}
              onChange={onOccupancyFilterChange}
              publicMode={publicMode}
              floating
            />
          </>
        )}
      </div>
      {!publicMode && (
        <div className="marker-strip">
          <span className="muted">
            {markers.length}
            {t("custom markers")}
          </span>
          {markers
            .filter(
              (m) =>
                !visibleSpaceIds ||
                visibleSpaceIds.includes(String(m.space_id)),
            )
            .map((m) => (
              <div className="marker-item" key={m.id}>
                <button
                  className="text-button"
                  onClick={() => {
                    const s = data.spaces.find((s) => s.id === m.space_id);
                    if (s) void goToRoom(s);
                  }}
                >
                  <MapPin size={14} />
                  {m.title as string}
                  {!m.visible ? t(" (hidden)") : ""}
                </button>
                {edit && (
                  <>
                    <button
                      className="text-button"
                      onClick={() => {
                        setMoving(m.id);
                        setWorkflow("move");
                        setSelectedSpace(String(m.space_id));
                        setPosition(null);
                        setNotice(
                          "Point to a new model surface and capture the position.",
                        );
                      }}
                    >
                      {t("Move")}
                    </button>
                    <button
                      className="text-button"
                      onClick={async () => {
                        const { error } = await client()
                          .from("spatial_markers")
                          .update({ visible: !m.visible })
                          .eq("id", m.id)
                          .select("id")
                          .single();
                        if (error) setNotice(message(error));
                        else await onRefresh();
                      }}
                    >
                      {m.visible ? t("Hide") : t("Show")}
                    </button>
                  </>
                )}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
