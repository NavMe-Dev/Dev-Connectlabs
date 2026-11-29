import { GlobalExperienceSearch } from "./GlobalExperienceSearch";
import type { PublicSearchResult } from "../lib/public-catalog-search";
import {
  ViewerNavigationControls,
  type PlanNavigation,
} from "./ViewerNavigationControls";
import { SharedDeskSummary } from "./SharedDeskSummary";
import { SharedDeskPanel } from "./SharedDeskPanel";
import { CompanyBrand } from "./CompanyBrand";
import { VisitorSpaceSearch, visitorSearchSummary } from "./VisitorSpaceSearch";
import {
  EXPERIENCE_REFRESH_MS,
  PUBLICATION_CHANGE_KEY,
  PUBLICATION_CHANGE_EVENT,
} from "../lib/publication-sync";
import { t, useTranslation } from "../i18n";
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type CSSProperties,
} from "react";
import { Link, useLocation } from "react-router-dom";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  MessageSquare,
  Minimize,
  Search,
  X,
} from "lucide-react";
import {
  approvedImage,
  approvedBuildingModel,
  emptyExperience,
  ExperienceLoadError,
  loadExperience,
  type ExperienceData,
} from "../lib/experience";
import type { Row } from "../lib/types";
import { buildingExteriorUrl } from "../lib/pearl-model";
import {
  publishedOccupancyStatus,
  publishedOccupancyColors,
} from "../lib/occupancy";
import { spaceTypeLabel } from "../lib/data";
import { spaceAreaLabel, spaceAreaSquareFeet } from "../lib/space-area";
import { recordSpaceVisit, type SpaceVisitEvent } from "../lib/space-visit";
import { roomViewpoint } from "../lib/room-navigation";
import { publicFloorplanForFloor } from "../lib/public-floorplan";
import {
  resolveSharedPoi,
  poiShareUrl,
  canonicalPoiSearch,
} from "../lib/poi-sharing";
import { ShareLocationButton } from "./ShareLocationButton";
import {
  showBuildingExterior,
  showSpaceAssistant,
} from "../lib/experience-features";
import BrandLogo from "./BrandLogo";
import { ReceptionBackdrop } from "./ReceptionBackdrop";
import { ReceptionHome } from "./ReceptionHome";
import { ViewerPlatformCredit } from "./ViewerPlatformBrand";
import { ThemeSwitcher } from "../theme";
import { NativeEquipmentList } from "./NativeEquipmentList";
import {
  nativeEquipmentForModel,
  filterNativeEquipment,
} from "../lib/equipment";
import {
  discoveryCategoryLabel,
  discoveryCategory,
} from "../lib/space-discovery";
import "./ExperienceSearch.css";
import {
  equipmentForSpace,
  equipmentLabel,
  equipmentLocation,
} from "../lib/equipment";
import {
  allVisitorSpaces,
  distinctVisitorSpaces,
  filterVisitorSpaces,
  selectedVisitorStatuses,
  selectedVisitorTypes,
  withVisitorStatuses,
  withVisitorTypes,
  type VisitorSearchSelection,
} from "../lib/visitor-search";
import { useViewerLayout } from "../lib/use-viewer-layout";
import { SearchResults } from "./SearchResults";
import { OccupancyFilterFooter } from "./OccupancyFilterFooter";
import { PublicSpaceSummary } from "./PublicSpaceSummary";
import { AskCraigDrawer } from "./AskCraigDrawer";
import type { EnquiryContext } from "../lib/enquiries";
import { INTRO_SEEN_KEY } from "./cinematic/sequence";
import { useKioskMode } from "../lib/use-kiosk-mode";
import { useExperienceProtection } from "../lib/experience-session-context";
import { kioskRestartUrl } from "../lib/kiosk-mode";
import "./KioskMode.css";
import { isTourPreview } from "../lib/tour-preview";
import { useExperienceDevice } from "../lib/use-experience-device";
import { publishedArrivalEntry } from "./cinematic/entry";
import type { ViewerReadiness } from "./cinematic/CinematicArrival";
const CinematicArrival = lazy(() => import("./cinematic/CinematicArrival"));
const loadMatterportViewer = () => import("./MatterportViewer");
const MatterportViewer = lazy(loadMatterportViewer);
const PublicFloorplan = lazy(() => import("./PublicFloorplan"));
const Building3DViewer = lazy(() => import("./Building3DViewer"));
const SpaceAssistant = lazy(() => import("./SpaceAssistant"));
const GooglePhotorealistic3DMap = lazy(
  () => import("./GooglePhotorealistic3DMap"),
);

function PublishedImage({
  path,
  alt,
  preview = false,
}: {
  path: string;
  alt: string;
  preview?: boolean;
}) {
  useTranslation();
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setUrl("");
    setFailed(false);
    void approvedImage(path, preview).then(
      (value) => {
        if (active) setUrl(value);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [path, preview]);
  return url && !failed ? (
    <img src={url} alt={alt} onError={() => setFailed(true)} />
  ) : (
    <p role="status">{failed ? t("Image unavailable") : t("Loading image…")}</p>
  );
}
export default function PublicExperience() {
  const { i18n } = useTranslation();
  const protectExperience = useExperienceProtection();
  const route = useLocation();
  const routeSearch = canonicalPoiSearch(route.search);
  const tourPreview = isTourPreview(routeSearch);
  const device = useExperienceDevice();
  const mobileViewer = device.layout === "phone";
  const layoutRef = useRef<HTMLElement>(null);
  const [fullView, setFullView] = useState(false);
  const [fullViewError, setFullViewError] = useState("");
  useEffect(() => {
    const sync = () => {
      setFullView(
        Boolean(
          layoutRef.current && document.fullscreenElement === layoutRef.current,
        ),
      );
      setFullViewError("");
    };
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useEffect(() => {
    const root = layoutRef.current;
    if (!root) return;
    const viewport = window.visualViewport;
    const measure = () => {
      // Browser bars and the on-screen keyboard can change the visible height
      // without a layout-viewport resize. Browser page zoom retains its geometry.
      const visibleHeight =
        viewport && Math.abs(viewport.scale - 1) < 0.01 && viewport.height > 0
          ? Math.min(window.innerHeight, viewport.height)
          : window.innerHeight;
      const value = `${Math.round(visibleHeight)}px`;
      if (root.style.getPropertyValue("--public-floorplan-height") !== value)
        root.style.setProperty("--public-floorplan-height", value);
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
    };
  }, []);
  function restartKiosk() {
    try {
      localStorage.removeItem(INTRO_SEEN_KEY);
    } catch {
      /* Restricted storage still permits a fresh public session. */
    }
    window.location.replace(kioskRestartUrl());
  }
  const kioskMode = useKioskMode({
    rootRef: layoutRef,
    onReset: restartKiosk,
    idleManagedExternally: true,
  });
  useEffect(() => {
    if (routeSearch === location.search) return;
    const url = new URL(location.href);
    url.search = routeSearch;
    history.replaceState(history.state, "", url);
  }, [route.key, routeSearch]);
  const preview = new URLSearchParams(routeSearch).get("preview") === "1";
  const [data, setData] = useState<ExperienceData>(emptyExperience);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState<ExperienceLoadError | null>(null);
  const [buildingId, setBuildingId] = useState("");
  const [floorId, setFloorId] = useState("");
  const [selected, setSelected] = useState("");
  const focusFrame = useRef<number | null>(null);
  const [detailsId, setDetailsId] = useState("");
  const [focus, setFocus] = useState("");
  const [animateFocus, setAnimateFocus] = useState(false);
  const [cinematicRoomFocus, setCinematicRoomFocus] = useState(false);
  const [sharedLookAround, setSharedLookAround] = useState<{
    kind: "space" | "equipment";
    id: string;
    explicitPlayback?: boolean;
  }>();
  const [focusRequestId, setFocusRequestId] = useState(0);
  const [directSpaceNavigationId, setDirectSpaceNavigationId] = useState("");
  const spaceLauncherRef = useRef<HTMLButtonElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const equipmentTabRef = useRef<HTMLButtonElement>(null);
  const [focusEquipmentTagId, setFocusEquipmentTagId] = useState("");
  const [nativeTagCandidates, setNativeTagCandidates] = useState<Row[]>([]);
  const [equipmentMode, setEquipmentMode] = useState(false);
  const [equipmentQuery, setEquipmentQuery] = useState("");
  const [globalQuery, setGlobalQuery] = useState("");
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null);
  const planNavigation = useRef<PlanNavigation>(null);
  const [spacesOpen, setSpacesOpen] = useState(false);
  const searchPanelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const panel = searchPanelRef.current;
    if (!spacesOpen || !viewport || !panel) return;
    const measure = () => {
      panel.dataset.keyboardOpen = String(
        window.innerHeight - viewport.height > 100,
      );
      panel.style.setProperty(
        "--search-keyboard-top",
        `${viewport.offsetTop + 8}px`,
      );
      panel.style.setProperty(
        "--search-keyboard-bottom",
        `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + 8}px`,
      );
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, [spacesOpen]);
  const [activeSearch, setActiveSearch] =
    useState<VisitorSearchSelection>(allVisitorSpaces);
  const [view, setView] = useState<"2d" | "matterport">("matterport");
  const [viewerAttempt, setViewerAttempt] = useState(0);
  const [viewerSuspended, setViewerSuspended] = useState(false);
  const [retrying3d, setRetrying3d] = useState(false);
  const [viewerNotice, setViewerNotice] = useState<
    "fallback" | "retrying" | "retry-failed" | null
  >(null);
  useEffect(() => {
    if (!viewerNotice) return;
    const timer = window.setTimeout(() => setViewerNotice(null), 6500);
    return () => window.clearTimeout(timer);
  }, [viewerNotice]);
  const [floorplanOpened, setFloorplanOpened] = useState(false);
  const [searchHandoffRoomId, setSearchHandoffRoomId] = useState("");
  const searchHandoffTimer = useRef<number | null>(null);
  function clearSearchHandoff() {
    if (searchHandoffTimer.current !== null)
      window.clearTimeout(searchHandoffTimer.current);
    searchHandoffTimer.current = null;
    setSearchHandoffRoomId("");
  }
  const [floorplanHandoff, setFloorplanHandoff] = useState<{
    roomId: string;
    phase: "holding" | "releasing";
  } | null>(null);
  const floorplanHandoffTimer = useRef<number | null>(null);
  function clearFloorplanHandoff() {
    if (floorplanHandoffTimer.current !== null)
      window.clearTimeout(floorplanHandoffTimer.current);
    floorplanHandoffTimer.current = null;
    setFloorplanHandoff(null);
  }
  useEffect(
    () => () => {
      if (floorplanHandoffTimer.current !== null)
        window.clearTimeout(floorplanHandoffTimer.current);
      if (searchHandoffTimer.current !== null)
        window.clearTimeout(searchHandoffTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (view === "2d") setFloorplanOpened(true);
  }, [view]);
  function clearVisitorSearch() {
    setActiveSearch(allVisitorSpaces);
  }
  const selectedSearchTypes = selectedVisitorTypes(activeSearch);
  const selectedSearchStatuses = selectedVisitorStatuses(activeSearch);
  const floorplanFilter =
    selectedSearchTypes.length === 1 && selectedSearchTypes[0] === "amenities"
      ? "Common"
      : selectedSearchStatuses.length === 0
        ? "All"
        : selectedSearchStatuses.length === 1
          ? selectedSearchStatuses[0]
          : selectedSearchStatuses;
  function changeFloorplanFilter(value: string) {
    if (value === "All") clearVisitorSearch();
    else if (value === "Common")
      setActiveSearch({ type: "amenities", status: "all" });
    else if (
      value === "Available" ||
      value === "Occupied" ||
      value === "Reserved"
    )
      setActiveSearch((selection) => ({
        ...withVisitorStatuses(selection, [value]),
        ...(selection.type === "amenities" && !selection.types
          ? { type: "all" as const }
          : {}),
      }));
  }
  const [enquiry, setEnquiry] = useState<{
    open: boolean;
    context: EnquiryContext;
    roomNumber?: string;
  } | null>(null);
  const viewportOcclusions = useViewerLayout({
    rootRef: layoutRef,
    layoutKey: `${floorId}:${view}`,
    panelOpen: spacesOpen,
    sheetBreakpoint: 900,
  });
  const [attempt, setAttempt] = useState(0);
  const [exteriorFloorId, setExteriorFloorId] = useState("");
  const [sharedScanId, setSharedScanId] = useState("");
  const [buildingModelUrl, setBuildingModelUrl] = useState("");
  const [arrivalOpen, setArrivalOpen] = useState(false);
  const [homeDismissed, setHomeDismissed] = useState(false);
  const [arrivalPlaybackRequested, setArrivalPlaybackRequested] =
    useState(false);
  useEffect(() => {
    protectExperience("arrival", arrivalOpen && arrivalPlaybackRequested);
    return () => protectExperience("arrival", false);
  }, [arrivalOpen, arrivalPlaybackRequested, protectExperience]);
  useEffect(() => {
    if (!arrivalOpen) setArrivalPlaybackRequested(false);
  }, [arrivalOpen]);
  const [arrivalVersion, setArrivalVersion] = useState(0);
  const [viewerReadiness, setViewerReadiness] =
    useState<ViewerReadiness>("connecting");
  const [arrivedSpaceId, setArrivedSpaceId] = useState("");
  const [arrivedEquipmentId, setArrivedEquipmentId] = useState("");
  const [equipmentPreviewUnavailableId, setEquipmentPreviewUnavailableId] =
    useState("");
  const receiveEquipmentArrival = useCallback(
    (id: string, state?: "unavailable") => {
      setArrivedEquipmentId(state === "unavailable" ? "" : id);
      setEquipmentPreviewUnavailableId(state === "unavailable" ? id : "");
    },
    [],
  );
  const arrivalInitialized = useRef(false);
  const hasLoaded = useRef(false);
  const previousEquipment = useRef<Row[]>([]);
  useEffect(() => {
    let active = true;
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 12_000);
    setLoading(true);
    setError(null);
    void loadExperience(preview, {
      signal: request.signal,
      previousEquipment: previousEquipment.current,
    })
      .then(
        (result) => {
          if (active) {
            hasLoaded.current = true;
            if (!preview) previousEquipment.current = result.equipment;
            setData(result);
            const destination = resolveSharedPoi(
              result,
              location.search,
              preview,
            ).poi;
            setBuildingId((id) =>
              destination && !arrivalInitialized.current
                ? destination.buildingId
                : result.buildings.some((b) => b.id === id)
                  ? id
                  : result.buildings[0]?.id || "",
            );
          }
        },
        (e) => {
          if (active && !hasLoaded.current)
            setError(
              e instanceof ExperienceLoadError
                ? e
                : new ExperienceLoadError("data"),
            );
        },
      )
      .finally(() => {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      request.abort();
    };
  }, [attempt, preview]);
  // Refresh in place: preserve selection, filters and the connected 360° viewer.
  useEffect(() => {
    let pending: number | undefined;
    const reload = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(pending);
      pending = window.setTimeout(() => setAttempt((n) => n + 1), 250);
    };
    const changed = (event: StorageEvent) => {
      if (event.key === PUBLICATION_CHANGE_KEY) reload();
    };
    const timer = window.setInterval(reload, EXPERIENCE_REFRESH_MS);
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    window.addEventListener("storage", changed);
    window.addEventListener(PUBLICATION_CHANGE_EVENT, reload);
    return () => {
      clearInterval(timer);
      window.clearTimeout(pending);
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("focus", reload);
      window.removeEventListener("online", reload);
      window.removeEventListener("storage", changed);
      window.removeEventListener(PUBLICATION_CHANGE_EVENT, reload);
    };
  }, []);
  const building = data.buildings.find((b) => b.id === buildingId);
  const floors = data.floors.filter((f) => f.building_id === buildingId);
  const sharedResolution = resolveSharedPoi(data, routeSearch, preview);
  const sharedPoi = sharedResolution.poi;
  const arrivalEntry = publishedArrivalEntry(
    data,
    buildingId,
    preview,
    sharedPoi?.floorId,
    sharedPoi?.scanId,
  );
  const handledShareVisit = useRef("");
  const shareVisit = `${route.key}:${routeSearch}`;
  const hasSharedVisit = useRef(false);
  useEffect(() => {
    if (sharedResolution.requested) {
      if (
        loading ||
        !hasLoaded.current ||
        handledShareVisit.current === shareVisit
      )
        return;
      handledShareVisit.current = shareVisit;
      hasSharedVisit.current = true;
      if (sharedPoi) {
        arrivalInitialized.current = true;
        const cinematic =
          Boolean(arrivalEntry) && sharedPoi.navigation !== "card";
        enterSharedPoi(cinematic);
        setArrivalVersion((version) => version + 1);
        setArrivalOpen(cinematic);
      } else {
        setArrivalOpen(false);
        clearSpaceSelection();
        setFocusEquipmentTagId("");
        setEquipmentMode(false);
        setSpacesOpen(false);
      }
      return;
    }
    if (hasSharedVisit.current) {
      hasSharedVisit.current = false;
      handledShareVisit.current = "";
      setArrivalOpen(false);
      clearSpaceSelection();
      setFocusEquipmentTagId("");
      setEquipmentMode(false);
      setSpacesOpen(false);
    }
    if (!arrivalInitialized.current && arrivalEntry) {
      arrivalInitialized.current = true;
      setFloorId(arrivalEntry.floorId);
      // Keep reception immediately usable. Its Explore action selects 3D;
      // the Available action can open the map without loading the provider.
    }
  }, [
    shareVisit,
    loading,
    sharedResolution.requested,
    sharedPoi?.id,
    arrivalEntry?.floorId,
  ]);
  useEffect(() => {
    if (showBuildingExterior || !buildingId) return;
    setFloorId((current) =>
      floors.some((item) => item.id === current)
        ? current
        : floors[0]?.id || "",
    );
  }, [buildingId, data.floors]);
  const buildingExperience = data.building_experiences.find(
    (item) => item.building_id === buildingId,
  );
  const approvedUploadedModel = Boolean(
    buildingExperience?.representation_type === "model" &&
    buildingExperience?.model_path,
  );
  const useBundledExteriorModel = !approvedUploadedModel;
  const exteriorModelUrl = approvedUploadedModel
    ? buildingModelUrl || undefined
    : buildingExteriorUrl;
  const preferCustomModel =
    approvedUploadedModel || !buildingExperience?.google_maps_enabled;
  useEffect(() => {
    let active = true;
    setBuildingModelUrl("");
    if (!showBuildingExterior) return;
    const path = buildingExperience?.model_path;
    if (typeof path === "string" && path)
      void approvedBuildingModel(path, preview).then(
        (url) => active && setBuildingModelUrl(url),
        (failure) =>
          console.warn("Approved building model unavailable", failure),
      );
    return () => {
      active = false;
    };
  }, [buildingExperience?.model_path, preview, attempt]);
  const floor = floors.find((f) => f.id === floorId);
  const scans = data.scans.filter(
    (s) =>
      s.building_id === buildingId &&
      data.scan_floors.some(
        (l) => l.scan_id === s.id && l.floor_id === floor?.id,
      ),
  );
  const scan =
    scans.find((candidate) => candidate.id === sharedScanId) || scans[0];
  const arrivalEligible =
    !!arrivalEntry &&
    scan?.id === arrivalEntry.scanId &&
    floor?.id === arrivalEntry.floorId;

  const receptionHomeOpen =
    !homeDismissed &&
    !new URLSearchParams(routeSearch).has("tourPreview") &&
    !preview &&
    !sharedResolution.requested &&
    !arrivalOpen &&
    ((loading && !hasLoaded.current) || Boolean(arrivalEntry));
  // Warm only code for the known reception destination. The iframe and SDK
  // connection still start exclusively when the visitor enters the viewer.
  useEffect(() => {
    if (!receptionHomeOpen || !arrivalEligible) return;
    void Promise.all([loadMatterportViewer(), import("@matterport/sdk")]).catch(
      () => {}, // The normal viewer path retains its loading/error handling.
    );
  }, [receptionHomeOpen, arrivalEligible]);

  useEffect(() => {
    // Keep the document's first-paint reception over the temporary data-load
    // layout. Otherwise the header briefly uses the non-immersive page width
    // before the published building and floor have resolved.
    if (loading || (receptionHomeOpen && !arrivalEligible)) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById("experience-boot")?.remove(),
    );
    return () => cancelAnimationFrame(frame);
  }, [loading, receptionHomeOpen, arrivalEligible]);
  function enterFromReception(available = false) {
    setHomeDismissed(true);
    if (available) {
      setView("2d");
      setActiveSearch({ type: "all", status: "Available" });
      setEquipmentMode(false);
      setSpacesOpen(true);
    } else {
      setView("matterport");
    }
    requestAnimationFrame(() => {
      const target = available ? searchPanelRef.current : layoutRef.current;
      target
        ?.querySelector<HTMLElement>(
          available
            ? "button, select"
            : ".experience-view-controls button, .experience-view-toggle button, .arrival-replay",
        )
        ?.focus();
    });
  }
  const spaces = useMemo(
    () =>
      distinctVisitorSpaces(
        data.spaces.filter(
          (space) =>
            space.building_id === buildingId && space.floor_id === floor?.id,
        ),
      ),
    [data.spaces, buildingId, floor?.id],
  );
  const results = useMemo(
    () => filterVisitorSpaces(spaces, activeSearch),
    [spaces, activeSearch],
  );
  const visibleSpaceIds = useMemo(
    () => results.map((space) => space.id),
    [results],
  );
  useEffect(() => {
    if (equipmentMode) return;
    if (detailsId && spaces.some((space) => space.id === detailsId)) return;
    const visible = new Set(visibleSpaceIds);
    if (selected && !visible.has(selected)) setSelected("");
    if (detailsId && !visible.has(detailsId)) setDetailsId("");
    if (focus && !visible.has(focus)) setFocus("");
  }, [visibleSpaceIds, equipmentMode, selected, detailsId, focus, spaces]);
  const plan = publicFloorplanForFloor(
    data.blueprints,
    data.scan_floors,
    scan?.id,
    floor?.id,
  );
  function fallbackToPlan(reason: string) {
    if (!plan || (view !== "matterport" && !retrying3d)) return;
    console.info("connectlabs.viewer", { event: "fallback", reason });
    clearFloorplanHandoff();
    clearSearchHandoff();
    setDirectSpaceNavigationId("");
    setArrivalOpen(false);
    setViewerSuspended(true);
    setRetrying3d(false);
    setView("2d");
    setViewerNotice(retrying3d ? "retry-failed" : "fallback");
  }
  useEffect(() => {
    if (
      !scan ||
      !plan ||
      viewerSuspended ||
      receptionHomeOpen ||
      (view !== "matterport" && !retrying3d)
    )
      return;
    // The SDK and arrival run concurrently; animation time does not extend
    // the connection allowance or leave a shared arrival waiting forever.
    if (viewerReadiness !== "connecting") return;
    const configured = Number(import.meta.env.VITE_PUBLIC_VIEWER_TIMEOUT_MS);
    const timeout =
      Number.isFinite(configured) && configured >= 5000 ? configured : 30000;
    const timer = window.setTimeout(
      () => fallbackToPlan("readiness-timeout"),
      timeout,
    );
    return () => window.clearTimeout(timer);
  }, [
    scan?.id,
    plan?.id,
    viewerSuspended,
    receptionHomeOpen,
    view,
    retrying3d,
    viewerReadiness,
    viewerAttempt,
  ]);
  function request3d() {
    if (retrying3d) return;
    if (view === "matterport" && !viewerSuspended) return;
    if (!viewerSuspended && viewerReadiness === "ready") {
      setSpacesOpen(false);
      setView("matterport");
      return;
    }
    console.info("connectlabs.viewer", { event: "manual-retry" });
    if (viewerSuspended && plan) setView("2d");
    setViewerReadiness("connecting");
    setViewerNotice("retrying");
    setViewerAttempt((attempt) => attempt + 1);
    setViewerSuspended(false);
    setRetrying3d(true);
  }
  useEffect(() => {
    if (view === "matterport" && viewerSuspended && !retrying3d && scan)
      request3d();
  }, [view, viewerSuspended, retrying3d, scan?.id]);
  useEffect(() => {
    if (floor && scan && !plan) setView("matterport");
  }, [floor?.id, scan?.id, plan?.id]);
  function trackSpaceVisit(id: string, event: SpaceVisitEvent) {
    if (!preview && !kioskMode)
      void recordSpaceVisit(id, event, i18n.resolvedLanguage);
  }
  function enterSharedPoi(
    cinematic = false,
    destination = sharedPoi,
    showDetails = true,
  ) {
    if (!destination) return;
    clearSpaceSelection();
    setBuildingId(destination.buildingId);
    setFloorId(destination.floorId);
    setSharedScanId(destination.scanId || "");
    setView(
      ["floorplan", "card"].includes(destination.navigation)
        ? "2d"
        : "matterport",
    );
    if (destination.kind === "space") {
      trackSpaceVisit(destination.id, "inspection");
      setEquipmentMode(false);
      setFocusEquipmentTagId("");
      setSelected(destination.id);
      setDetailsId(showDetails ? destination.id : "");
      setSpacesOpen(showDetails && !mobileViewer);
      if (destination.navigation === "viewpoint")
        queueSpaceNavigation(destination.id, cinematic);
    } else {
      setEquipmentMode(true);
      setEquipmentQuery(destination.label);
      setSpacesOpen(destination.navigation !== "equipment");
      setFocusEquipmentTagId("");
      if (destination.navigation === "equipment") {
        focusFrame.current = requestAnimationFrame(() => {
          focusFrame.current = null;
          setFocusEquipmentTagId(
            String(destination.equipment?.matterport_tag_id || ""),
          );
        });
      }
    }
  }
  function selectGlobalResult(result: PublicSearchResult) {
    if (result.kind === "space") {
      chooseSearchSpace(result.item);
      return;
    }
    setGlobalQuery("");
    const destination = resolveSharedPoi(
      data,
      `?poi=${encodeURIComponent(`${result.kind}:${result.item.id}`)}`,
    ).poi;
    if (destination) enterSharedPoi(false, destination);
    else if (result.kind === "equipment" && result.item.matterport_tag_id)
      openEquipmentInViewer(String(result.item.matterport_tag_id));
  }
  function chooseSearchSpace(space: Row) {
    const destination = resolveSharedPoi(
      data,
      `?poi=${encodeURIComponent(`space:${space.id}`)}`,
    ).poi;
    if (destination?.navigation === "viewpoint") {
      // Keep the selected room card visible through arrival and look-around.
      enterSharedPoi(false, destination);
      setDirectSpaceNavigationId(destination.id);
      setSearchHandoffRoomId(destination.id);
      setSpacesOpen(true);
      searchHandoffTimer.current = window.setTimeout(
        clearSearchHandoff,
        20_000,
      );
      return;
    }
    if (
      destination &&
      (destination.floorId !== floorId || destination.buildingId !== buildingId)
    ) {
      setGlobalQuery("");
      enterSharedPoi(false, destination);
      setSpacesOpen(true);
      return;
    }
    // No approved 3D viewpoint exists. Keep the details fallback so visitors
    // do not see a false arrival or an unrelated panorama.
    setGlobalQuery("");
    choose(space, true);
  }
  function openEnquiry(space?: Row, desk?: Row) {
    if (tourPreview)
      window.dispatchEvent(new Event("connectlabs:tour-interaction"));
    if (!building) return;
    setEnquiry({
      open: true,
      context: {
        buildingId: building.id,
        scanId: scan?.id || null,
        spaceId: space?.id || null,
        deskId: desk?.id || null,
        source: space ? "space" : "general",
      },
      roomNumber: space
        ? `${String(space.office_number || space.name)}${desk ? ` · Desk ${desk.desk_number}` : ""}`
        : undefined,
    });
  }
  function clearSpaceSelection() {
    clearSearchHandoff();
    clearFloorplanHandoff();
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    focusFrame.current = null;
    setDetailsId("");
    setSelected("");
    setFocus("");
    setAnimateFocus(false);
    setCinematicRoomFocus(false);
    setSharedLookAround(undefined);
    setDirectSpaceNavigationId("");
  }
  useEffect(() => {
    const cancelQueuedNavigation = () => {
      if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
      focusFrame.current = null;
      setFocus("");
      setFocusEquipmentTagId("");
      setAnimateFocus(false);
      setSharedLookAround(undefined);
    };
    window.addEventListener(
      "connectlabs:manual-viewer-navigation",
      cancelQueuedNavigation,
    );
    return () =>
      window.removeEventListener(
        "connectlabs:manual-viewer-navigation",
        cancelQueuedNavigation,
      );
  }, []);
  useEffect(
    () => () => {
      if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    },
    [],
  );
  function collapseDetailsSheet() {
    setSpacesOpen(false);
    requestAnimationFrame(() =>
      spaceLauncherRef.current?.focus({ preventScroll: true }),
    );
  }
  function closeSpacePanel() {
    if (mobileViewer && detailsSpace) {
      collapseDetailsSheet();
      return;
    }
    clearSpaceSelection();
    setSpacesOpen(false);
  }
  function focusGlobalSearch() {
    requestAnimationFrame(() =>
      searchPanelRef.current
        ?.querySelector<HTMLInputElement>("[data-global-search]")
        ?.focus({ preventScroll: true }),
    );
  }
  function openSpaceSearch(query?: string) {
    if (tourPreview)
      window.dispatchEvent(new Event("connectlabs:close-guided-tour"));
    clearSearchHandoff();
    setDetailsId("");
    if (query !== undefined) setGlobalQuery(query);
    setSpacesOpen(true);
    focusGlobalSearch();
  }
  function closeSpacePanelAndRestoreFocus() {
    const restoreDetailsLauncher = mobileViewer && detailsSpace;
    closeSpacePanel();
    if (!restoreDetailsLauncher)
      requestAnimationFrame(() =>
        searchToggleRef.current?.focus({ preventScroll: true }),
      );
  }
  function changeView(next: "matterport" | "2d") {
    if (next === "matterport") {
      request3d();
      return;
    }
    setRetrying3d(false);
    if (retrying3d || viewerReadiness === "connecting")
      setViewerSuspended(true);
    setViewerNotice(null);
    if (next !== view) {
      clearFloorplanHandoff();
      closeSpacePanel();
      setFocusEquipmentTagId("");
    }
    setView(next);
  }
  function choose(s: Row, showMobileDetails = false) {
    const entering = selected !== s.id;
    trackSpaceVisit(s.id, "inspection");
    setEquipmentMode(false);
    setFocusEquipmentTagId("");
    if (selected !== s.id) clearSpaceSelection();
    setDetailsId(s.id);
    setSelected(s.id);
    if (mobileViewer && !showMobileDetails) collapseDetailsSheet();
    else setSpacesOpen(true);
    if (
      entering &&
      view === "matterport" &&
      scan &&
      roomViewpoint(data, scan, s.id)
    )
      queueSpaceNavigation(s.id);
  }
  function takeMeThere(s: Row) {
    if (!scan) return;
    const target = roomViewpoint(data, scan, s.id);
    if (!target) return;
    clearSearchHandoff();
    setDetailsId(s.id);
    setSpacesOpen(true);
    if (view === "2d") {
      clearFloorplanHandoff();
      setFloorplanHandoff({ roomId: s.id, phase: "holding" });
      // Release the map if a provider fails before reporting room arrival.
      floorplanHandoffTimer.current = window.setTimeout(
        clearFloorplanHandoff,
        25_000,
      );
      setDirectSpaceNavigationId(s.id);
    } else {
      setDirectSpaceNavigationId("");
    }
    setSelected(s.id);
    setView("matterport");
    queueSpaceNavigation(s.id);
  }
  function queueSpaceNavigation(roomId: string, cinematic = false) {
    setAnimateFocus(true);
    setCinematicRoomFocus(cinematic);
    setFocus("");
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = null;
      setFocusRequestId((request) => request + 1);
      setFocus(roomId);
    });
  }
  function openEquipmentInViewer(tagId: string) {
    clearSpaceSelection();
    setEquipmentMode(true);
    setSpacesOpen(false);
    setView("matterport");
    setFocusEquipmentTagId("");
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = null;
      setFocusEquipmentTagId(tagId);
    });
  }
  function backToEquipment() {
    clearSpaceSelection();
    setEquipmentQuery("");
    setFocusEquipmentTagId("");
    setEquipmentMode(true);
    setSpacesOpen(true);
    requestAnimationFrame(() =>
      equipmentTabRef.current?.focus({ preventScroll: true }),
    );
  }
  function chooseEquipment(space: Row, item: Row) {
    if (item.matterport_tag_id) {
      openEquipmentInViewer(String(item.matterport_tag_id));
      return;
    }
    setSelected(space.id);
    setSpacesOpen(true);
    setDetailsId(space.id);
    trackSpaceVisit(space.id, "inspection");
  }
  function changeFloor(id: string) {
    clearSpaceSelection();
    setFloorId(id);
    setSharedScanId("");
    setSelected("");
    setDetailsId("");
    setFocus("");
    setFocusEquipmentTagId("");
    setEquipmentMode(false);
    setEquipmentQuery("");
    setNativeTagCandidates([]);
    setSpacesOpen(false);
    setView("matterport");
  }
  const publicData = { ...data, spaces: spaces };
  const nativeEquipmentBase = scan
    ? nativeEquipmentForModel(
        nativeTagCandidates,
        scan,
        data.equipment,
        spaces,
        true,
      )
    : [];
  const nativeEquipment: Row[] = [
    ...nativeEquipmentBase,
    ...data.equipment.filter(
      (item) =>
        item.building_id === buildingId &&
        (item.floor_id === floorId || item.scan_id === scan?.id) &&
        item.review_status === "Approved" &&
        item.public_published === true &&
        !nativeEquipmentBase.some((candidate) => candidate.id === item.id),
    ),
  ].map((item): Row => ({
    ...item,
    location_label: equipmentLocation(item, data),
  }));
  const detailsSpace = spaces.find((space) => space.id === detailsId);
  const detailsOccupied = Boolean(
    detailsSpace &&
    publishedOccupancyStatus(detailsSpace.published_status) === "Occupied",
  );
  const detailsAreaSquareFeet = detailsSpace
    ? spaceAreaSquareFeet(detailsSpace)
    : null;
  const detailsEquipment = detailsSpace
    ? equipmentForSpace(data, detailsSpace.id, true)
    : [];
  const mobileDetailsSpace = mobileViewer
    ? detailsSpace || spaces.find((space) => space.id === selected)
    : undefined;
  const mobileDetailsSheet = Boolean(
    mobileViewer && spacesOpen && detailsSpace,
  );
  const mobileSpaceLauncher = mobileDetailsSpace && (
    <button
      type="button"
      ref={spaceLauncherRef}
      className="viewer-ask-craig viewer-ask-craig-detached experience-mobile-space-details"
      aria-expanded={mobileDetailsSheet}
      aria-controls="public-space-navigator"
      onClick={() => {
        if (mobileDetailsSheet) {
          collapseDetailsSheet();
          return;
        }
        trackSpaceVisit(mobileDetailsSpace.id, "inspection");
        setDetailsId(mobileDetailsSpace.id);
        setEquipmentMode(false);
        setSpacesOpen(true);
        requestAnimationFrame(() =>
          searchPanelRef.current
            ?.querySelector<HTMLButtonElement>(".experience-spaces-close")
            ?.focus({ preventScroll: true }),
        );
      }}
    >
      <span>
        {t("{{value0}} · Space details", {
          value0: String(
            mobileDetailsSpace.office_number || mobileDetailsSpace.name,
          ),
        })}
      </span>
    </button>
  );
  const viewControls = (
    <div
      className="experience-view-controls"
      role="group"
      aria-label={t("Explore floor")}
    >
      <button
        className="experience-view-button"
        aria-pressed={view === "matterport"}
        onClick={request3d}
      >
        {t("3D")}
      </button>
      <button
        className="experience-view-button"
        aria-pressed={view === "2d"}
        disabled={!plan}
        onClick={() => changeView("2d")}
      >
        {t("2D")}
      </button>
      <button
        className="experience-spaces-toggle"
        ref={searchToggleRef}
        aria-label={t("Search spaces")}
        title={t("Search Spaces")}
        aria-expanded={spacesOpen}
        aria-controls="public-space-navigator"
        onKeyDown={(event) => {
          if (
            event.key.length === 1 &&
            event.key !== " " &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey
          ) {
            event.preventDefault();
            openSpaceSearch(
              spacesOpen ? `${globalQuery}${event.key}` : event.key,
            );
          }
        }}
        onClick={() => {
          if (spacesOpen && !detailsSpace) closeSpacePanelAndRestoreFocus();
          else openSpaceSearch();
        }}
      >
        <Search size={18} strokeWidth={2} aria-hidden="true" />
      </button>
      {view === "2d" && fullView && (!scan || !footerHost) && (
        <button
          className="experience-view-button"
          aria-label={t("Exit Full View")}
          title={t("Exit Full View")}
          onClick={() =>
            void document
              .exitFullscreen()
              .catch(() =>
                setFullViewError(
                  "Could not exit Full View. Use your browser's fullscreen control.",
                ),
              )
          }
        >
          <Minimize size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
  return (
    <main
      ref={layoutRef}
      className={`experience${building ? " experience-immersive" : ""}${tourPreview ? " experience-redesign-preview" : ""}`}
      data-mobile-viewer={mobileViewer}
      data-device-layout={tourPreview ? device.layout : undefined}
      data-device-orientation={tourPreview ? device.orientation : undefined}
      data-image-quality={tourPreview ? device.quality : undefined}
      data-kiosk-mode={kioskMode}
      data-exploring-floor={Boolean(floor)}
      data-spaces-open={Boolean(floor && spacesOpen)}
      data-floor-view={floor ? view : undefined}
      data-search-handoff={Boolean(searchHandoffRoomId)}
      data-arrival={arrivalOpen}
      data-reception-home={receptionHomeOpen}
      data-intro-playback-requested={arrivalOpen && arrivalPlaybackRequested}
      data-shared-arrival={arrivalOpen && Boolean(sharedPoi)}
      data-enquiry-open={Boolean(enquiry?.open)}
    >
      {preview && (
        <p className="experience-preview" role="status">
          {t(
            "Owner preview · Includes your unpublished buildings, floors and rooms. Only approved public fields appear. Visitors cannot access this preview data.",
          )}
        </p>
      )}
      <header className="experience-header">
        {kioskMode ? (
          <Link
            className="experience-brand"
            to={kioskRestartUrl()}
            onClick={(event) => {
              event.preventDefault();
              restartKiosk();
            }}
          >
            <BrandLogo eager />
          </Link>
        ) : (
          <button
            type="button"
            className="experience-brand"
            aria-label={t("Reload workspace")}
            title={t("Reload workspace")}
            onClick={() => window.location.reload()}
          >
            <BrandLogo eager />
          </button>
        )}
        {mobileViewer && (
          <ViewerPlatformCredit
            placement="header"
            previewDevice={tourPreview ? device : undefined}
          />
        )}
        <nav aria-label={t("Experience navigation")}>
          <ThemeSwitcher />
          {arrivalEligible && !arrivalOpen && !receptionHomeOpen && (
            <button
              className="button secondary small arrival-replay"
              onClick={() => {
                if (tourPreview)
                  window.dispatchEvent(
                    new Event("connectlabs:close-guided-tour"),
                  );
                if (sharedPoi) enterSharedPoi(true);
                else {
                  clearSpaceSelection();
                  setSpacesOpen(false);
                  setFocusEquipmentTagId("");
                  setEquipmentMode(false);
                  setView("matterport");
                }
                setArrivalVersion((value) => value + 1);
                setArrivalPlaybackRequested(true);
                setArrivalOpen(true);
              }}
            >
              {t("Replay Intro")}
            </button>
          )}
          {floor && showBuildingExterior && (
            <button
              className="button secondary small experience-back-building"
              aria-label={t("Back to Building")}
              title={t("Back to Building")}
              onClick={() => changeFloor("")}
            >
              <ArrowLeft size={16} />
              <span>{t("Back to Building")}</span>
            </button>
          )}
        </nav>
      </header>
      {fullViewError && (
        <p className="experience-share-notice" role="status">
          {t(fullViewError)}
        </p>
      )}
      {viewerNotice && view === "2d" && (
        <div
          className="experience-viewer-notice"
          role="status"
          aria-live="polite"
          dir={i18n.dir()}
        >
          {viewerNotice === "fallback" && (
            <strong>{t("Switched to 2D view")}</strong>
          )}
          <span>
            {t(
              viewerNotice === "fallback"
                ? "The 3D experience is temporarily unavailable. You can continue exploring in 2D or select 3D to try again."
                : viewerNotice === "retrying"
                  ? "Connecting to 3D experience…"
                  : "3D is currently unavailable. You can continue exploring in 2D.",
            )}
          </span>
        </div>
      )}
      {floor &&
        scan &&
        !plan &&
        ["unavailable", "native"].includes(viewerReadiness) && (
          <p className="experience-share-notice" role="alert">
            {t(
              "Interactive 3D controls and the 2D plan are unavailable. Select Reload 3D view to try again.",
            )}
          </p>
        )}
      {!loading && sharedResolution.requested && !sharedPoi && (
        <p className="experience-share-notice" role="status">
          {t("This shared location is no longer available.")}
        </p>
      )}
      {!loading &&
        !arrivalOpen &&
        sharedPoi &&
        (!["viewpoint", "equipment"].includes(sharedPoi.navigation) ||
          equipmentPreviewUnavailableId === sharedPoi.id) && (
          <p className="experience-share-notice" role="status">
            {t(
              "3D preview unavailable for this location. Showing its published details.",
            )}
          </p>
        )}
      {loading && !data.buildings.length ? (
        <>
          {!receptionHomeOpen && <ReceptionBackdrop />}
          <span className="sr-only" role="status">
            {t("Loading published building…")}
          </span>
        </>
      ) : error ? (
        <section className="experience-state" role="alert">
          <h1>
            {error.kind === "network"
              ? t("Network connection failed")
              : error.kind === "denied"
                ? t("Public API access denied")
                : t("Building data request failed")}
          </h1>
          <p>{t(error.message)}</p>
          <button
            className="button secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t("Try again")}
          </button>
        </section>
      ) : !building ? (
        <section className="experience-hero">
          <Building2 size={48} />
          <h1>{t("Building not published")}</h1>
          <p>
            {t(
              "The owner has not published a building for visitors yet. Please check back soon.",
            )}
          </p>
          <p>
            {t(
              "Exact building address awaiting owner verification · Charlotte",
            )}
          </p>
        </section>
      ) : (
        <>
          {!floor && showBuildingExterior ? (
            <section className="experience-landing">
              <div className="experience-building-card">
                {floors.length ? (
                  <button
                    className="experience-enter-card"
                    aria-label={t("Explore the 3D Space")}
                    onClick={() =>
                      changeFloor(
                        floors.some((item) => item.id === exteriorFloorId)
                          ? exteriorFloorId
                          : floors[0].id,
                      )
                    }
                  >
                    <span>
                      <strong>{t("Explore the Space")}</strong>
                      <small>{t("Enter the interactive 3D experience")}</small>
                    </span>
                    <ArrowRight size={20} />
                  </button>
                ) : (
                  <p>{t("No published workspace is available.")}</p>
                )}
              </div>
              <div className="experience-exterior experience-exterior-3d">
                <Suspense
                  fallback={
                    <p role="status">{t("Loading interactive building…")}</p>
                  }
                >
                  {preferCustomModel ? (
                    <Building3DViewer
                      immersive
                      building={building}
                      floors={floors}
                      config={buildingExperience}
                      modelUrl={exteriorModelUrl}
                      modelSource={
                        approvedUploadedModel
                          ? "approved"
                          : useBundledExteriorModel
                            ? "bundled"
                            : "approved"
                      }
                      selectedFloorId={exteriorFloorId}
                      onSelectFloor={setExteriorFloorId}
                      onEnterFloor={changeFloor}
                    />
                  ) : (
                    <GooglePhotorealistic3DMap
                      building={building}
                      floors={floors}
                      config={buildingExperience}
                      selectedFloorId={exteriorFloorId}
                      onSelectFloor={setExteriorFloorId}
                      onEnterFloor={changeFloor}
                      fallback={
                        <Building3DViewer
                          immersive
                          building={building}
                          floors={floors}
                          config={buildingExperience}
                          modelUrl={exteriorModelUrl}
                          modelSource={
                            approvedUploadedModel
                              ? "approved"
                              : useBundledExteriorModel
                                ? "bundled"
                                : "approved"
                          }
                          selectedFloorId={exteriorFloorId}
                          onSelectFloor={setExteriorFloorId}
                          onEnterFloor={changeFloor}
                        />
                      }
                    />
                  )}
                </Suspense>
              </div>
            </section>
          ) : floor ? (
            <>
              <div
                className="experience-explorer"
                inert={
                  arrivalOpen || receptionHomeOpen || Boolean(enquiry?.open)
                }
                aria-hidden={
                  arrivalOpen || receptionHomeOpen || Boolean(enquiry?.open)
                }
              >
                <div ref={setFooterHost} className="experience-footer-host" />
                {view === "2d" &&
                  plan &&
                  footerHost &&
                  createPortal(
                    <ViewerNavigationControls
                      onMove={(direction) =>
                        planNavigation.current?.pan(direction)
                      }
                      onZoom={(direction) =>
                        planNavigation.current?.zoom(
                          direction === "in" ? 0.8 : 1.25,
                        )
                      }
                      onReset={() => planNavigation.current?.fit?.()}
                    />,
                    footerHost,
                  )}
                {view === "matterport" && viewControls}
                {(view === "2d" || !scan) && mobileSpaceLauncher}
                <aside
                  ref={searchPanelRef}
                  id="public-space-navigator"
                  className="experience-spaces experience-discovery"
                  aria-label={t("Published spaces")}
                  data-mobile-details-sheet={mobileDetailsSheet}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (mobileDetailsSheet) {
                      collapseDetailsSheet();
                      return;
                    }
                    if (
                      searchPanelRef.current?.querySelector(
                        "[data-global-search]",
                      ) &&
                      (globalQuery || equipmentQuery)
                    ) {
                      setGlobalQuery("");
                      setEquipmentQuery("");
                      focusGlobalSearch();
                      return;
                    }
                    closeSpacePanelAndRestoreFocus();
                  }}
                  data-walkthrough-details={
                    view === "matterport" &&
                    Boolean(focus) &&
                    detailsId === focus
                  }
                  hidden={!spacesOpen}
                >
                  <button
                    className="icon-button experience-spaces-close"
                    aria-label={t("Close spaces")}
                    onClick={closeSpacePanelAndRestoreFocus}
                  >
                    <X size={18} />
                  </button>
                  {spacesOpen && detailsSpace && (
                    <div
                      key={detailsSpace.id}
                      className="experience-room-details"
                      role="region"
                      aria-label={t("Details for {{value0}}", {
                        value0: detailsSpace.office_number,
                      })}
                    >
                      <button
                        className="experience-details-back"
                        onClick={clearSpaceSelection}
                      >
                        <ArrowLeft size={16} aria-hidden="true" />
                        {t("Back to Spaces")}
                      </button>
                      <h2>
                        {String(
                          detailsSpace.office_number || detailsSpace.name,
                        )}
                      </h2>
                      <div className="experience-room-summary">
                        <span>{t(spaceTypeLabel(detailsSpace.type))}</span>
                        {Boolean(detailsSpace.published_status) && (
                          <strong>
                            {t(
                              publishedOccupancyStatus(
                                detailsSpace.published_status,
                              ),
                            )}
                          </strong>
                        )}
                      </div>
                      <div className="experience-detail-actions">
                        {!preview &&
                          view === "matterport" &&
                          arrivedSpaceId === detailsSpace.id && (
                            <ShareLocationButton
                              label={String(
                                detailsSpace.office_number || detailsSpace.name,
                              )}
                              url={poiShareUrl(
                                location.origin,
                                "space",
                                detailsSpace.id,
                                data.spaces,
                              )}
                            />
                          )}
                        <button
                          type="button"
                          className="button primary experience-take-me-there"
                          disabled={
                            !scan || !roomViewpoint(data, scan, detailsSpace.id)
                          }
                          onClick={() => takeMeThere(detailsSpace)}
                        >
                          <ArrowRight size={18} aria-hidden="true" />
                          {t(
                            arrivedSpaceId === detailsSpace.id &&
                              view === "matterport"
                              ? "Look around"
                              : "Take Me There",
                          )}
                        </button>
                        {(mobileViewer ||
                          publishedOccupancyStatus(
                            detailsSpace.published_status,
                          ) === "Available") && (
                          <button
                            type="button"
                            className="button secondary experience-space-enquiry experience-mobile-details-enquiry"
                            aria-label={t("Ask Craig about this space")}
                            onClick={() => openEnquiry(detailsSpace)}
                          >
                            <MessageSquare size={16} aria-hidden="true" />
                            {t("Ask Craig")}
                          </button>
                        )}
                      </div>
                      {scan && !roomViewpoint(data, scan, detailsSpace.id) && (
                        <p className="experience-navigation-note">
                          {t(
                            "A 360° viewpoint is not available for this space yet.",
                          )}
                        </p>
                      )}
                      {detailsOccupied && (
                        <CompanyBrand
                          name={
                            detailsSpace.published_company ||
                            detailsSpace.inventory_member_label
                          }
                          logo={detailsSpace.published_company_logo}
                          website={detailsSpace.published_company_website}
                        />
                      )}
                      <dl className="experience-room-facts">
                        {building?.name && (
                          <div>
                            <dt>{t("Building")}</dt>
                            <dd>{String(building.name)}</dd>
                          </div>
                        )}
                        {floor?.name && (
                          <div>
                            <dt>{t("Floor")}</dt>
                            <dd>{t(String(floor.name))}</dd>
                          </div>
                        )}
                        {detailsSpace.name &&
                          ![detailsSpace.office_number, detailsSpace.type].some(
                            (value) =>
                              String(value || "")
                                .trim()
                                .toLowerCase() ===
                              String(detailsSpace.name)
                                .trim()
                                .replace(/^space\s+/i, "")
                                .toLowerCase(),
                          ) && (
                            <div>
                              <dt>{t("Space name")}</dt>
                              <dd>{t(String(detailsSpace.name))}</dd>
                            </div>
                          )}
                        {detailsSpace.category && (
                          <div>
                            <dt>{t("Category")}</dt>
                            <dd>
                              {t(
                                discoveryCategoryLabel(
                                  discoveryCategory(detailsSpace),
                                ),
                              )}
                            </dd>
                          </div>
                        )}
                        {Array.isArray(detailsSpace.amenities) &&
                          detailsSpace.amenities.length > 0 && (
                            <div>
                              <dt>{t("Amenities")}</dt>
                              <dd>
                                {detailsSpace.amenities
                                  .map((value) => t(String(value)))
                                  .join(", ")}
                              </dd>
                            </div>
                          )}
                        <div>
                          <dt>{t("Space size")}</dt>
                          <dd>
                            {detailsAreaSquareFeet !== null
                              ? t("{{value0}} sq ft", {
                                  value0: detailsAreaSquareFeet.toLocaleString(
                                    i18n.language,
                                  ),
                                })
                              : t("Not available")}
                          </dd>
                        </div>
                      </dl>
                      {(data.desks || []).some(
                        (d) => d.space_id === detailsSpace.id,
                      ) && (
                        <SharedDeskPanel
                          key={detailsSpace.id}
                          desks={(data.desks || []).filter(
                            (d) => d.space_id === detailsSpace.id,
                          )}
                          onEnquire={(desk) => openEnquiry(detailsSpace, desk)}
                          onNavigate={() => takeMeThere(detailsSpace)}
                          navigationAvailable={
                            !!scan &&
                            !!roomViewpoint(data, scan, detailsSpace.id)
                          }
                        />
                      )}
                      {Boolean(
                        detailsSpace.description ||
                        (detailsOccupied &&
                          (detailsSpace.published_company ||
                            detailsSpace.inventory_member_label) &&
                          detailsSpace.published_company_description),
                      ) && (
                        <section
                          className="experience-company-details"
                          aria-label={t("About the Space")}
                        >
                          <h3>{t("About the Space")}</h3>
                          {Boolean(detailsSpace.description) && (
                            <p>{t(String(detailsSpace.description))}</p>
                          )}
                          {detailsOccupied &&
                            Boolean(
                              (detailsSpace.published_company ||
                                detailsSpace.inventory_member_label) &&
                              detailsSpace.published_company_description,
                            ) && (
                              <p>
                                {t(
                                  String(
                                    detailsSpace.published_company_description,
                                  ),
                                )}
                              </p>
                            )}
                        </section>
                      )}
                      {detailsEquipment.length > 0 && (
                        <section
                          className="experience-company-details"
                          aria-label={t("Equipment")}
                        >
                          <h3>{t("Equipment")}</h3>
                          <ul className="experience-equipment-list">
                            {detailsEquipment.map((item) => (
                              <li key={item.id}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    chooseEquipment(detailsSpace, item)
                                  }
                                >
                                  {t(equipmentLabel(item))}
                                </button>
                                {Boolean(item.description) && (
                                  <p>{t(String(item.description))}</p>
                                )}
                                {Boolean(
                                  item.manufacturer ||
                                  item.equipment_model ||
                                  item.keywords,
                                ) && (
                                  <dl className="experience-equipment-facts">
                                    {Boolean(item.manufacturer) && (
                                      <div>
                                        <dt>{t("Manufacturer")}</dt>
                                        <dd>{String(item.manufacturer)}</dd>
                                      </div>
                                    )}
                                    {Boolean(item.equipment_model) && (
                                      <div>
                                        <dt>{t("Model")}</dt>
                                        <dd>{String(item.equipment_model)}</dd>
                                      </div>
                                    )}
                                    {Boolean(item.keywords) && (
                                      <div>
                                        <dt>{t("Search keywords")}</dt>
                                        <dd>
                                          {Array.isArray(item.keywords)
                                            ? item.keywords.join(", ")
                                            : String(item.keywords)}
                                        </dd>
                                      </div>
                                    )}
                                  </dl>
                                )}
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      {((detailsSpace.photos as string[]) || []).map((path) => (
                        <PublishedImage
                          key={path}
                          path={path}
                          preview={preview}
                          alt={t("Space {{value0}}", {
                            value0: detailsSpace.office_number,
                          })}
                        />
                      ))}
                    </div>
                  )}
                  <div
                    hidden={Boolean(detailsSpace)}
                    className="experience-spaces-browser"
                  >
                    <header className="discovery-console-heading">
                      <h2>{t("Search Spaces")}</h2>
                    </header>
                    <GlobalExperienceSearch
                      data={data}
                      equipment={nativeEquipment}
                      query={globalQuery}
                      onQuery={setGlobalQuery}
                      onSelect={selectGlobalResult}
                    />
                    <div
                      className="discovery-local-browser"
                      hidden={Boolean(globalQuery.trim())}
                    >
                      <div
                        className="discovery-views"
                        role="group"
                        aria-label={t("Browse spaces or equipment")}
                      >
                        <button
                          type="button"
                          aria-pressed={!equipmentMode}
                          onClick={() => setEquipmentMode(false)}
                        >
                          {t("Spaces")}
                          <span className="discovery-count">
                            {spaces.length}
                          </span>
                        </button>
                        <button
                          ref={equipmentTabRef}
                          type="button"
                          data-content-filter="equipment"
                          aria-pressed={equipmentMode}
                          onClick={() => {
                            setEquipmentQuery("");
                            setEquipmentMode(true);
                          }}
                        >
                          {t("Equipment")}
                          <span className="discovery-count">
                            {nativeEquipment.length}
                          </span>
                        </button>
                      </div>
                      {spacesOpen && !equipmentMode && (
                        <VisitorSpaceSearch
                          selection={activeSearch}
                          onTypesChange={(types) =>
                            setActiveSearch((selection) =>
                              withVisitorTypes(selection, types),
                            )
                          }
                          onStatusesChange={(statuses) =>
                            setActiveSearch((selection) =>
                              withVisitorStatuses(selection, statuses),
                            )
                          }
                        />
                      )}
                      <div className="discovery-results-toolbar">
                        <div
                          className="discovery-results-heading"
                          aria-live="polite"
                          aria-atomic="true"
                        >
                          <strong>
                            {equipmentMode
                              ? t("Equipment assets")
                              : visitorSearchSummary(activeSearch)}
                          </strong>
                          <span className="discovery-count">
                            {equipmentMode
                              ? filterNativeEquipment(
                                  nativeEquipment,
                                  equipmentQuery,
                                ).length
                              : results.length}
                          </span>
                        </div>
                        {!equipmentMode && (
                          <button
                            type="button"
                            className="visitor-space-search-clear"
                            onClick={clearVisitorSearch}
                          >
                            {t("Clear")}
                          </button>
                        )}
                      </div>
                      {!equipmentMode &&
                        selectedSearchTypes.includes("shared") && (
                          <SharedDeskSummary
                            desks={(data.desks || []).filter((d) =>
                              results.some((space) => space.id === d.space_id),
                            )}
                          />
                        )}
                      {equipmentMode && (
                        <SearchResults
                          items={filterNativeEquipment(
                            nativeEquipment,
                            equipmentQuery,
                          )}
                          resetKey={equipmentQuery}
                          empty={
                            <p className="experience-empty-results">
                              {t("No equipment found")}
                            </p>
                          }
                        >
                          {(pageItems) => (
                            <NativeEquipmentList
                              key={scan?.id}
                              items={pageItems}
                              query=""
                              compact={
                                !(
                                  sharedPoi?.kind === "equipment" &&
                                  sharedPoi.navigation !== "equipment"
                                )
                              }
                              selectedId={
                                nativeEquipment.find(
                                  (item) =>
                                    item.matterport_tag_id ===
                                    focusEquipmentTagId,
                                )?.id ||
                                (sharedPoi?.kind === "equipment"
                                  ? sharedPoi.id
                                  : "")
                              }
                              onSelect={(item) => {
                                if (!item.matterport_tag_id) {
                                  clearSpaceSelection();
                                  setEquipmentMode(true);
                                  setEquipmentQuery(String(item.name || ""));
                                  setSpacesOpen(true);
                                  return;
                                }
                                openEquipmentInViewer(
                                  String(item.matterport_tag_id),
                                );
                              }}
                            />
                          )}
                        </SearchResults>
                      )}
                      {!equipmentMode && (
                        <SearchResults
                          items={results}
                          resetKey={`${floorId}:${selectedSearchTypes.join(",")}:${selectedSearchStatuses.join(",")}`}
                          empty={
                            <p className="experience-empty-results">
                              {t("No spaces match this selection.")}
                            </p>
                          }
                        >
                          {(pageItems) => (
                            <div className="experience-spaces-list">
                              {pageItems.map((s) => {
                                const status = publishedOccupancyStatus(
                                  s.published_status,
                                );
                                return (
                                  <article
                                    key={s.id}
                                    className={`space-card${s.id === selected ? " is-selected" : ""}`}
                                    style={
                                      {
                                        "--room-status-color":
                                          publishedOccupancyColors[status],
                                      } as CSSProperties
                                    }
                                    data-space-id={s.id}
                                  >
                                    <div className="space-card-header">
                                      <button
                                        className="experience-space"
                                        aria-pressed={s.id === selected}
                                        onClick={() => chooseSearchSpace(s)}
                                      >
                                        <PublicSpaceSummary
                                          space={s}
                                          desks={data.desks || []}
                                        />
                                      </button>
                                    </div>
                                  </article>
                                );
                              })}
                            </div>
                          )}
                        </SearchResults>
                      )}
                    </div>
                  </div>
                </aside>
                <section
                  className="experience-stage"
                  aria-label={t("Floor explorer")}
                >
                  <div
                    className="experience-public-view experience-3d-view"
                    data-background-loading={viewerReadiness === "connecting"}
                    data-inactive={
                      (Boolean(plan) || sharedPoi?.navigation === "card") &&
                      view !== "matterport"
                    }
                    aria-hidden={
                      (Boolean(plan) || sharedPoi?.navigation === "card") &&
                      view !== "matterport"
                    }
                    inert={
                      (Boolean(plan) || sharedPoi?.navigation === "card") &&
                      view !== "matterport"
                    }
                  >
                    {scan && receptionHomeOpen ? (
                      <ReceptionBackdrop />
                    ) : scan && !viewerSuspended ? (
                      <Suspense
                        fallback={
                          <>
                            <ReceptionBackdrop />
                            <span className="sr-only" role="status">
                              {t("Loading viewer…")}
                            </span>
                          </>
                        }
                      >
                        <MatterportViewer
                          key={`${scan.id}-${viewerAttempt}`}
                          scan={scan}
                          data={publicData}
                          active={view === "matterport"}
                          loadRequested={
                            !receptionHomeOpen &&
                            (view === "matterport" || arrivalOpen || retrying3d)
                          }
                          viewportOcclusions={viewportOcclusions}
                          onRoomOccluded={
                            detailsSpace
                              ? undefined
                              : () => setSpacesOpen(false)
                          }
                          detailsOpen={spacesOpen && Boolean(detailsSpace)}
                          editable={false}
                          publicMode
                          footerHost={footerHost}
                          onActivateView={() => changeView("matterport")}
                          planNavigation={
                            view === "2d"
                              ? {
                                  pan: (direction) =>
                                    planNavigation.current?.pan(direction),
                                  zoom: (factor) =>
                                    planNavigation.current?.zoom(factor),
                                }
                              : undefined
                          }
                          mobileViewer={mobileViewer}
                          tourPreview={tourPreview}
                          experienceDevice={tourPreview ? device : undefined}
                          onTourOpen={
                            tourPreview ? () => setSpacesOpen(false) : undefined
                          }
                          accessibilityPublishedSource={!preview}
                          shareableSpaces={preview ? undefined : data.spaces}
                          initialOverview="INSIDE"
                          onFloorPlan={
                            plan ? () => changeView("2d") : undefined
                          }
                          spaceSearchOpen={spacesOpen && !detailsSpace}
                          onSearchSpaces={() => {
                            setEquipmentMode(false);
                            openSpaceSearch();
                          }}
                          onReadinessChange={(state) => {
                            setViewerReadiness(state);
                            if (state === "unavailable" || state === "native")
                              fallbackToPlan(state);
                            else if (state === "ready" && retrying3d) {
                              console.info("connectlabs.viewer", {
                                event: "recovered",
                              });
                              setRetrying3d(false);
                              setViewerNotice(null);
                              setSpacesOpen(false);
                              setView("matterport");
                              if (
                                selected &&
                                roomViewpoint(data, scan, selected)
                              )
                                queueSpaceNavigation(selected);
                            }
                          }}
                          onRoomArrival={(id) => {
                            setArrivedSpaceId(id);
                            trackSpaceVisit(id, "arrival");
                            if (id && searchHandoffRoomId === id) {
                              clearSearchHandoff();
                              setGlobalQuery("");
                            }
                            if (id && floorplanHandoff?.roomId === id) {
                              if (floorplanHandoffTimer.current !== null)
                                window.clearTimeout(
                                  floorplanHandoffTimer.current,
                                );
                              setFloorplanHandoff({
                                roomId: id,
                                phase: "releasing",
                              });
                              floorplanHandoffTimer.current = window.setTimeout(
                                clearFloorplanHandoff,
                                400,
                              );
                            }
                          }}
                          onEquipmentArrival={receiveEquipmentArrival}
                          onAskCraig={() => openEnquiry()}
                          mobileDetailsLauncher={
                            view === "matterport"
                              ? mobileSpaceLauncher
                              : undefined
                          }
                          mobileDetailsSpaceId={mobileDetailsSpace?.id}
                          onSpaceEnquiry={(space) => openEnquiry(space)}
                          onRefresh={async () => {}}
                          onDetails={choose}
                          onSelectSpace={setSelected}
                          onEquipmentSelect={(item) => {
                            if (tourPreview)
                              window.dispatchEvent(
                                new CustomEvent(
                                  "connectlabs:tour-interaction",
                                  { detail: { revisit: true } },
                                ),
                              );
                            openEquipmentInViewer(
                              String(item.matterport_tag_id),
                            );
                          }}
                          onBackToEquipment={backToEquipment}
                          selectedSpaceId={selected}
                          focusSpaceId={focus}
                          directSpaceNavigationId={directSpaceNavigationId}
                          focusRequestId={
                            animateFocus ? focusRequestId : undefined
                          }
                          animateDestination={animateFocus}
                          cinematicRoomFocus={cinematicRoomFocus}
                          sharedLookAround={sharedLookAround}
                          focusEquipmentTagId={focusEquipmentTagId}
                          onNativeTags={setNativeTagCandidates}
                          visibleSpaceIds={visibleSpaceIds}
                        />
                      </Suspense>
                    ) : !scan ? (
                      <p className="experience-state">
                        {t("No 3D Space is configured for this floor.")}
                      </p>
                    ) : null}
                  </div>
                  {plan && (view === "2d" || floorplanOpened) && (
                    <div
                      className="experience-public-view experience-floorplan-view"
                      data-inactive={view !== "2d"}
                      data-handoff={floorplanHandoff?.phase}
                      aria-hidden={view !== "2d"}
                      inert={view !== "2d"}
                    >
                      <Suspense
                        fallback={
                          <p role="status">{t("Loading FloorPlan…")}</p>
                        }
                      >
                        <PublicFloorplan
                          navigationRef={planNavigation}
                          viewControls={view === "2d" ? viewControls : null}
                          autoFitActive={view === "2d"}
                          viewportOcclusions={viewportOcclusions}
                          plan={plan}
                          polygons={data.polygons.filter(
                            (item) => item.blueprint_id === plan.id,
                          )}
                          spaces={spaces}
                          visibleSpaceIds={visibleSpaceIds}
                          selectedSpaceId={selected}
                          onSelectSpace={(room) => choose(room, true)}
                          onNavigate3D={takeMeThere}
                          footerControls={
                            <OccupancyFilterFooter
                              value={floorplanFilter}
                              onChange={changeFloorplanFilter}
                              floorplan
                              publicMode
                            />
                          }
                        />
                      </Suspense>
                    </div>
                  )}
                </section>
              </div>
            </>
          ) : floors.length ? (
            <>
              <ReceptionBackdrop />
              <span className="sr-only" role="status">
                {t("Opening 3D Space…")}
              </span>
            </>
          ) : (
            <p className="experience-state" role="status">
              {t("No published workspace is available.")}
            </p>
          )}
        </>
      )}
      {receptionHomeOpen && (
        <ReceptionHome
          canEnter={arrivalEligible}
          viewerState={viewerReadiness}
          lazyViewer
          device={device}
          enquiryOpen={Boolean(enquiry?.open)}
          onExplore={() => enterFromReception()}
          onAvailable={() => enterFromReception(true)}
          onAskCraig={() => openEnquiry()}
        />
      )}
      {arrivalOpen && building && floor && (
        <Suspense
          fallback={
            <div className="experience-arrival-fallback">
              <ReceptionBackdrop />
              <span className="sr-only" role="status">
                {t("Preparing your 3D experience…")}
              </span>
              <button
                className="button secondary"
                onClick={() => setArrivalOpen(false)}
              >
                {t("Skip Intro")}
              </button>
            </div>
          }
        >
          <CinematicArrival
            key={arrivalVersion}
            previewDevice={tourPreview ? device : undefined}
            playbackRequested={arrivalPlaybackRequested}
            onReduceMotion={() => setArrivalPlaybackRequested(false)}
            destinationLabel={sharedPoi?.label}
            destinationPolygon={sharedPoi?.polygon}
            destinationWalkthrough={
              sharedPoi?.navigation === "viewpoint" ||
              (sharedPoi?.navigation === "equipment" &&
                equipmentPreviewUnavailableId !== sharedPoi.id)
            }
            destinationReady={
              sharedPoi?.kind === "space"
                ? arrivedSpaceId === sharedPoi.id
                : sharedPoi?.kind === "equipment"
                  ? arrivedEquipmentId === sharedPoi.id
                  : true
            }
            plan={plan}
            floors={floors}
            selectedFloorId={floorId}
            viewerState={viewerReadiness}
            onAskCraig={() => openEnquiry()}
            onComplete={
              sharedPoi &&
              sharedPoi.kind === "equipment" &&
              (sharedPoi.navigation === "viewpoint" ||
                sharedPoi.navigation === "equipment")
                ? () =>
                    setSharedLookAround({
                      kind: sharedPoi.kind,
                      id: sharedPoi.id,
                      explicitPlayback: arrivalPlaybackRequested,
                    })
                : undefined
            }
            onClose={() => {
              setArrivalOpen(false);
              requestAnimationFrame(() =>
                layoutRef.current
                  ?.querySelector<HTMLButtonElement>(
                    ".experience-view-controls button, .experience-view-toggle button, .arrival-replay",
                  )
                  ?.focus(),
              );
            }}
            onAvailable={() => {
              setArrivalOpen(false);
              setActiveSearch({ type: "all", status: "Available" });
              setEquipmentMode(false);
              setSpacesOpen(true);
            }}
          />
        </Suspense>
      )}
      {enquiry && (
        <AskCraigDrawer
          open={enquiry.open}
          context={enquiry.context}
          roomNumber={enquiry.roomNumber}
          onClose={() =>
            setEnquiry((current) => current && { ...current, open: false })
          }
        />
      )}
      {showSpaceAssistant && (
        <Suspense fallback={null}>
          <SpaceAssistant
            mode="public"
            buildingId={buildingId}
            floorId={floorId}
            onViewRoom={(roomId) => {
              const target = data.spaces.find(
                (candidate) => candidate.id === roomId,
              );
              if (!target) return;
              setBuildingId(String(target.building_id || buildingId));
              setFloorId(String(target.floor_id || floorId));
              setView("matterport");
              choose(target);
              setAnimateFocus(false);
              setFocus("");
              window.requestAnimationFrame(() => setFocus(roomId));
            }}
          />
        </Suspense>
      )}
    </main>
  );
}
