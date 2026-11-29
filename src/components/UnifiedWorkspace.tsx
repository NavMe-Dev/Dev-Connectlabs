import { t, useTranslation } from "../i18n";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  useRef,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Box,
  Plus,
  CircleUserRound,
  ChevronRight,
  Eye,
  Search,
  ScanLine,
  LogOut,
  Users,
  Wrench,
  MessageSquare,
  Info,
  ChartNoAxesColumnIncreasing,
  House,
  Sun,
  Languages,
} from "lucide-react";
import { client, message } from "../lib/client";
import { floorDisplayName } from "../lib/floor-label";
import BrandLogo from "./BrandLogo";
import { ThemeSwitcher } from "../theme";
import { LanguageSelector } from "./LanguageSelector";
import { canManageBuilding, emptyData, loadData, type Data } from "../lib/data";
import type { Entity, Row } from "../lib/types";
import type { Position } from "../lib/matterport";
import { EntityForm } from "./EntityForm";
import { Modal } from "./Dialog";
import { ScanSetup } from "./ScanSetup";
import { workspaceFailure } from "../lib/scan-management";
import { BlueprintViewer } from "./BlueprintViewer";
import { businessDate } from "../lib/occupancy";
import { roomViewpoint } from "../lib/room-navigation";
import { SpacePanel } from "./SpacePanel";
import { CompanyManagement } from "./CompanyManagement";
import { EnquiryManagement } from "./EnquiryManagement";
import { SpaceAnalytics } from "./SpaceAnalytics";
import { GuidedTourEditor } from "./GuidedTourEditor";
import { NarratedTourManager } from "./NarratedTourManager";
import { type CapturedTourViewpoint } from "../lib/guided-tour-draft";
import {
  buildDraftNarratedTour,
  orderedDraftTourStops,
} from "../lib/draft-tour-content";
import { withCapturedDraftTourViewpoint } from "../lib/guided-tour-capture";
import {
  resolveTourLocation,
  syncDraftPointOfInterest,
} from "../lib/guided-tour-locations";
import { useGuidedTourStore } from "../lib/use-guided-tour-store";
import { hydrateGuidedTourDocument } from "../lib/guided-tour-document";
import {
  materializeGuidedTourDraft,
  evaluateGuidedTourReadiness,
} from "../lib/guided-tour-readiness";
import type { GuidedTourServerDocument } from "../lib/guided-tour-rpc";
import {
  createCameraSequence,
  isDraftCameraSequence,
  invalidateCameraPointCueTimings,
} from "../lib/guided-camera-sequence";
import {
  guidedTourConfigColumn,
  type GuidedTourKind,
} from "../lib/guided-tour-stops";
import { filterAdminNavigatorSpaces, RoomNavigator } from "./RoomNavigator";
import { SpaceLifecycleDialog } from "./SpaceLifecycleDialog";
import { OccupancyFilterFooter } from "./OccupancyFilterFooter";
import { showSpaceAssistant } from "../lib/experience-features";
import {
  hasEquipmentPosition,
  nativeEquipmentForModel,
} from "../lib/equipment";
import { useViewerLayout } from "../lib/use-viewer-layout";
import { useExperienceDevice } from "../lib/use-experience-device";
import { ALL_CATEGORIES } from "../lib/space-categories";
import { AMENITIES_FILTER } from "../lib/space-discovery";
import { ViewerPlatformCredit } from "./ViewerPlatformBrand";
import { EquipmentEditor } from "./EquipmentEditor";
import { EquipmentManagement } from "./EquipmentManagement";
import { EquipmentImport } from "./EquipmentImport";
import { AdminGlobalSearch } from "./AdminGlobalSearch";
import type { AdminSearchResult } from "../lib/admin-catalog-search";
import type { PlanNavigation } from "./ViewerNavigationControls";
import { ReceptionHome } from "./ReceptionHome";
import { ReceptionBackdrop } from "./ReceptionBackdrop";
import { publishedArrivalEntry } from "./cinematic/entry";
import type { ViewerReadiness } from "./cinematic/CinematicArrival";
import "./ExperienceSearch.css";
import "./AdminExperience.css";
const MatterportViewer = lazy(() => import("./MatterportViewer"));
const SpaceAssistant = lazy(() => import("./SpaceAssistant"));
const CinematicArrival = lazy(() => import("./cinematic/CinematicArrival"));
export default function UnifiedWorkspace({ session }: { session: Session }) {
  useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const narratedManagerOpen = location.pathname === "/admin/guided-tours";
  useEffect(() => {
    if (narratedManagerOpen)
      window.dispatchEvent(new Event("connectlabs:close-guided-tour"));
  }, [narratedManagerOpen]);
  const [data, setData] = useState<Data>(emptyData),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [failure, setFailure] = useState<ReturnType<
    typeof workspaceFailure
  > | null>(null);
  const request = useRef(0);
  const layoutRef = useRef<HTMLElement>(null);
  const accountButton = useRef<HTMLButtonElement>(null);
  const device = useExperienceDevice();
  const mobileViewer = device.layout === "phone";
  const [mobileEditSlot, setMobileEditSlot] = useState<HTMLDivElement | null>(
    null,
  );
  const [viewerReadiness, setViewerReadiness] =
    useState<ViewerReadiness>("connecting");
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null);
  const planNavigation = useRef<PlanNavigation | null>(null);
  const [homeOpen, setHomeOpen] = useState(false);
  const [arrivalOpen, setArrivalOpen] = useState(false);
  const [arrivalPlaybackRequested, setArrivalPlaybackRequested] =
    useState(false);
  const [arrivalVersion, setArrivalVersion] = useState(0);
  const [viewerAuthoring, setViewerAuthoring] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [view, setView] = useState<"3d" | "blueprint">("3d");
  const [viewpointSpaceId, setViewpointSpaceId] = useState("");
  const [nativeTagCandidates, setNativeTagCandidates] = useState<Row[]>([]);
  const [focusEquipmentTagId, setFocusEquipmentTagId] = useState("");
  const equipmentFocusFrame = useRef(0);
  const equipmentTabRef = useRef<HTMLButtonElement>(null);
  const [equipmentEditor, setEquipmentEditor] = useState<{
    row?: Row;
    position?: Position | null;
  } | null>(null);
  const [equipmentPlacement, setEquipmentPlacement] = useState(false);
  const [equipmentViewpointId, setEquipmentViewpointId] = useState("");
  const [equipmentImport, setEquipmentImport] = useState(false);
  const [equipmentManagement, setEquipmentManagement] = useState<
    "closed" | "open" | "viewing"
  >("closed");
  const [selectedSpaceId, setSelectedSpaceId] = useState(
    () =>
      localStorage.getItem(`connectlabs-selected-space-${session.user.id}`) ||
      "",
  );
  // Start with an unobstructed model. Spaces opens on demand as an overlay and
  // never changes the Matterport iframe dimensions or camera framing.
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const closeNavigator = useCallback(() => setNavigatorOpen(false), []);
  const [navigatorTab, setNavigatorTab] = useState<"spaces" | "equipment">(
    "spaces",
  );
  const [viewNotice, setViewNotice] = useState("");
  const [blueprintRevision, setBlueprintRevision] = useState(0);
  const [spaceLifecycle, setSpaceLifecycle] = useState<{
    space: Row;
    mode: "delete" | "restore";
  } | null>(null);
  const [, setEffectiveDate] = useState(businessDate());
  // Re-resolve dated stays at midnight and after a suspended tab returns.
  useEffect(() => {
    const tick = () => setEffectiveDate(businessDate());
    const interval = window.setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const [scanSetup, setScanSetup] = useState(false);
  const [companyManagement, setCompanyManagement] = useState(false);
  const [enquiryManagement, setEnquiryManagement] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [editingGuidedTour, setEditingGuidedTour] = useState<{
    scanId: string;
    kind: GuidedTourKind;
  } | null>(null);
  const [captureTourStop, setCaptureTourStop] = useState<{
    id: string;
    title: string;
    floorId: string;
    target?: "opposite";
    quick?: boolean;
    position?: number;
    total?: number;
    sequenceCapture?: boolean;
    sequencePointId?: string;
    baseRevision?: number;
    baseTourId?: string;
    baseDocument?: GuidedTourServerDocument;
  } | null>(null);
  const captureOwner = useRef(captureTourStop);
  captureOwner.current = captureTourStop;
  const [tourManagerStopId, setTourManagerStopId] = useState<string>();
  const [tourManagerTab, setTourManagerTab] = useState<"Camera Sequence">();
  const [sharedTourId, setSharedTourId] = useState<string>();
  const [scanId, setScanId] = useState(
    () => localStorage.getItem(`connectlabs-scan-${session.user.id}`) || "",
  );
  const [form, setForm] = useState<{
    entity: Entity;
    row?: Row;
    defaults?: Partial<Row>;
  } | null>(null);
  const [settings, setSettings] = useState(false),
    [manage, setManage] = useState(false);
  const [filter, setFilter] = useState("All"),
    [category, setCategory] = useState(ALL_CATEGORIES),
    [query, setQuery] = useState("");
  const [focus, setFocus] = useState<{ id: string; motion?: number } | null>(
    null,
  );
  const focusFrame = useRef(0);
  const focusSequence = useRef(0);
  useEffect(() => () => cancelAnimationFrame(focusFrame.current), []);
  useEffect(() => () => cancelAnimationFrame(equipmentFocusFrame.current), []);
  useEffect(() => {
    const cancelQueuedNavigation = () => {
      cancelAnimationFrame(focusFrame.current);
      cancelAnimationFrame(equipmentFocusFrame.current);
      setFocus(null);
      setFocusEquipmentTagId("");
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
  function clearRoomFocus() {
    cancelAnimationFrame(focusFrame.current);
    setFocus(null);
  }
  function focusRoom(id: string, animate = false) {
    clearRoomFocus();
    const motion = animate ? ++focusSequence.current : undefined;
    focusFrame.current = requestAnimationFrame(() => setFocus({ id, motion }));
  }
  const [space, setSpace] = useState<Row | null>(null),
    [position, setPosition] = useState<Position | null>(null),
    [addRequest, setAddRequest] = useState(0),
    [moveRequest, setMoveRequest] = useState("");
  const refresh = useCallback(async () => {
    const run = ++request.current;
    setLoading(true);
    try {
      const { data: auth, error: authError } = await client().auth.getUser();
      if (authError) throw authError;
      if (!auth.user || auth.user.id !== session.user.id) throw { status: 401 };
      const next = await loadData();
      if (run === request.current) {
        setData(next);
        setError("");
        setFailure(null);
      }
    } catch (e) {
      if (run === request.current) {
        setError(message(e));
        setFailure(workspaceFailure(e));
      }
      throw e;
    } finally {
      if (run === request.current) setLoading(false);
    }
  }, [session.user.id]);
  useEffect(() => {
    void refresh().catch(() => {});
    return () => {
      request.current++;
    };
  }, [refresh]);
  const blueprintScanId = data.blueprints.find(
    (blueprint) => blueprint.source_key === "pearl-l7",
  )?.scan_id;
  const scan =
    data.scans.find((s) => s.id === scanId) ||
    data.scans.find((s) => s.id === blueprintScanId) ||
    data.scans[0];
  const tourSessionActive =
    location.pathname.includes("guided-tours") ||
    Boolean(captureTourStop) ||
    new URLSearchParams(location.search).get("guidedTourPreview") === "1";
  const { state: sharedTour, store: sharedTourStore } = useGuidedTourStore(
    scan && tourSessionActive
      ? {
          userId: session.user.id,
          scanId: String(scan.id),
          modelId: String(scan.model_id),
          tourId: sharedTourId,
        }
      : null,
  );
  const viewportOcclusions = useViewerLayout({
    rootRef: layoutRef,
    layoutKey: `${scan?.id || ""}:${view}`,
    panelOpen: navigatorOpen,
  });
  const hasLevel7Blueprint = data.blueprints.some(
    (blueprint) =>
      blueprint.scan_id === scan?.id && blueprint.source_key === "pearl-l7",
  );
  const arrivalEntry = scan?.building_id
    ? publishedArrivalEntry(data, scan.building_id, false, undefined, scan.id)
    : undefined;
  const arrivalPlan = data.blueprints.find(
    (plan) =>
      plan.scan_id === scan?.id && plan.floor_id === arrivalEntry?.floorId,
  );
  const presentationBlocked =
    viewerAuthoring ||
    !!space ||
    !!form ||
    settings ||
    manage ||
    scanSetup ||
    companyManagement ||
    enquiryManagement ||
    analyticsOpen ||
    equipmentImport ||
    equipmentManagement === "open" ||
    !!spaceLifecycle ||
    !!viewpointSpaceId ||
    !!equipmentViewpointId ||
    !!equipmentEditor ||
    equipmentPlacement ||
    !!editingGuidedTour;
  useEffect(() => {
    if (!arrivalEntry) {
      setHomeOpen(false);
      setArrivalOpen(false);
    }
  }, [arrivalEntry?.scanId]);
  useEffect(() => {
    if (scan)
      localStorage.setItem(`connectlabs-scan-${session.user.id}`, scan.id);
  }, [scan?.id, session.user.id]);
  useEffect(() => setNavigatorTab("spaces"), [scan?.id]);
  useEffect(() => setEquipmentViewpointId(""), [scan?.id]);
  const editable =
    !!scan && canManageBuilding(data, scan.building_id, session.user.id);
  function beginRoomViewpoint(room: Row) {
    if (!editable) return;
    setView("3d");
    setSpace(null);
    setPosition(null);
    setNavigatorOpen(false);
    clearRoomFocus();
    setFocusEquipmentTagId("");
    setSelectedSpaceId(room.id);
    setViewpointSpaceId(room.id);
  }
  const floors = data.scan_floors
    .filter((f) => f.scan_id === scan?.id)
    .map((f) => f.floor_id);
  const inScanScope = (space: Row) =>
    space.building_id === scan?.building_id &&
    (!space.floor_id || floors.includes(space.floor_id));
  const spaces = data.spaces.filter((s) => inScanScope(s) && !s.archived_at);
  // Sharing carries only canonical IDs. Unpublished parent/room inventory
  // stays private even though the signed-in editor can search and edit it.
  const publishedParent = (item: Row) =>
    data.buildings.some(
      (building) =>
        building.id === item.building_id && building.public_published === true,
    ) &&
    data.floors.some(
      (floor) =>
        floor.id === item.floor_id &&
        floor.building_id === item.building_id &&
        floor.public_published === true,
    ) &&
    data.scan_floors.some(
      (link) => link.scan_id === scan?.id && link.floor_id === item.floor_id,
    );
  const shareableSpaces = spaces.filter(
    (room) => room.public_published === true && publishedParent(room),
  );
  const shareableEquipment = data.equipment.filter(
    (item) =>
      item.scan_id === scan?.id &&
      (!item.model_id || item.model_id === scan?.model_id) &&
      item.visible !== false &&
      item.review_status === "Approved" &&
      item.public_published === true &&
      publishedParent(item) &&
      (!item.space_id ||
        shareableSpaces.some((room) => room.id === item.space_id)),
  );
  const archivedSpaces = data.spaces.filter(
    (space) => inScanScope(space) && !!space.archived_at,
  );
  useEffect(() => {
    if (selectedSpaceId)
      localStorage.setItem(
        `connectlabs-selected-space-${session.user.id}`,
        selectedSpaceId,
      );
    else
      localStorage.removeItem(`connectlabs-selected-space-${session.user.id}`);
  }, [selectedSpaceId, session.user.id]);
  useEffect(() => {
    if (
      selectedSpaceId &&
      !loading &&
      !spaces.some((candidate) => candidate.id === selectedSpaceId)
    )
      setSelectedSpaceId("");
  }, [loading, selectedSpaceId, spaces]);
  const effectiveFilter = category === AMENITIES_FILTER ? "All" : filter;
  function changeBlueprintFilter(status: string) {
    if (status === "Common") {
      setCategory(AMENITIES_FILTER);
      setFilter("All");
      return;
    }
    if (status === "All" || category === AMENITIES_FILTER)
      setCategory(ALL_CATEGORIES);
    setFilter(status);
  }
  const visible = filterAdminNavigatorSpaces(spaces, data, {
    category,
    status: effectiveFilter,
    query,
  });
  const visibleSpaceIds = visible.map((room) => room.id);
  const ownedData = {
    ...data,
    buildings: data.buildings.filter((b) => b.owner_id === session.user.id),
  };
  function setup() {
    setScanSetup(true);
  }
  function selectScan(id: string) {
    setScanId(id);
    setSharedTourId(undefined);
    setCaptureTourStop(null);
    setTourManagerStopId(undefined);
    setViewpointSpaceId("");
    setFilter("All");
    setCategory(ALL_CATEGORIES);
    setQuery("");
    clearRoomFocus();
    setSelectedSpaceId("");
    setSpace(null);
    setPosition(null);
    setMoveRequest("");
    setHomeOpen(false);
    setArrivalOpen(false);
  }
  function showRoomDetails(room: Row) {
    clearRoomFocus();
    setSelectedSpaceId(room.id);
    setNavigatorOpen(false);
    setPosition(null);
    setSpace(room);
  }
  function navigateToRoom(room: Row) {
    setViewNotice("");
    setSpace(null);
    setPosition(null);
    setView("3d");
    setSelectedSpaceId(room.id);
    setFocusEquipmentTagId("");
    focusRoom(room.id, true);
  }
  function focusEquipment(item: Row) {
    setViewNotice("");
    setView("3d");
    setSpace(null);
    clearRoomFocus();
    cancelAnimationFrame(equipmentFocusFrame.current);
    setFocusEquipmentTagId("");
    equipmentFocusFrame.current = requestAnimationFrame(() =>
      setFocusEquipmentTagId(String(item.matterport_tag_id)),
    );
  }
  function beginEquipmentViewpoint(item: Row) {
    cancelAnimationFrame(equipmentFocusFrame.current);
    setFocusEquipmentTagId("");
    clearRoomFocus();
    setView("3d");
    setViewpointSpaceId("");
    setEquipmentEditor(null);
    setEquipmentPlacement(false);
    setEquipmentManagement("viewing");
    setNavigatorOpen(false);
    setEquipmentViewpointId(item.id);
  }
  function backToEquipment() {
    cancelAnimationFrame(equipmentFocusFrame.current);
    setFocusEquipmentTagId("");
    if (equipmentManagement === "viewing") {
      setEquipmentManagement("open");
      return;
    }
    setNavigatorTab("equipment");
    setNavigatorOpen(true);
    requestAnimationFrame(() =>
      equipmentTabRef.current?.focus({ preventScroll: true }),
    );
  }
  function openBlueprint() {
    clearRoomFocus();
    setView("blueprint");
    setNavigatorOpen(false);
    setViewNotice("");
  }
  function openPresentation(intro = false, fromSettings = false) {
    if (
      !arrivalEntry ||
      (presentationBlocked && !(fromSettings && settings && !viewerAuthoring))
    )
      return;
    window.dispatchEvent(new Event("connectlabs:close-guided-tour"));
    clearRoomFocus();
    cancelAnimationFrame(equipmentFocusFrame.current);
    setFocusEquipmentTagId("");
    setSelectedSpaceId("");
    setNavigatorOpen(false);
    setView("3d");
    setHomeOpen(!intro);
    setArrivalVersion((value) => value + 1);
    setArrivalOpen(intro);
    setArrivalPlaybackRequested(intro);
  }
  function enterWorkspace(available = false) {
    setHomeOpen(false);
    setArrivalOpen(false);
    if (available) {
      setCategory(ALL_CATEGORIES);
      setFilter("Available");
      setQuery("");
      setGlobalQuery("");
      setNavigatorTab("spaces");
      setNavigatorOpen(true);
    }
    requestAnimationFrame(() =>
      layoutRef.current
        ?.querySelector<HTMLElement>(
          available
            ? "#spaces-navigator input"
            : ".workspace-view-controls button",
        )
        ?.focus(),
    );
  }
  function selectGlobalResult(result: AdminSearchResult) {
    if (!result.scanId) {
      setViewNotice("Navigation is not configured.");
      return;
    }
    if (result.scanId !== scan?.id) selectScan(result.scanId);
    setGlobalQuery("");
    setQuery("");
    setCategory(ALL_CATEGORIES);
    setFilter("All");
    setNavigatorOpen(false);
    if (result.kind === "space") navigateToRoom(result.item);
    else if (hasEquipmentPosition(result.item) && result.item.matterport_tag_id)
      focusEquipment(result.item);
    else {
      setEquipmentEditor({ row: result.item });
      setEquipmentPlacement(false);
    }
  }
  const selectedRoom = mobileViewer
    ? spaces.find((room) => room.id === selectedSpaceId)
    : undefined;
  const mobileDetailsLauncher = selectedRoom &&
    !navigatorOpen &&
    !space &&
    !viewpointSpaceId &&
    !equipmentViewpointId &&
    !equipmentPlacement &&
    !focusEquipmentTagId && (
      <button
        className="button secondary admin-room-details-launcher"
        type="button"
        aria-label={t("{{value0}} · Space details", {
          value0: String(selectedRoom.office_number || selectedRoom.name || ""),
        })}
        aria-haspopup="dialog"
        onClick={() => showRoomDetails(selectedRoom)}
      >
        <Info size={16} aria-hidden="true" />
        <span>
          {String(selectedRoom.office_number || selectedRoom.name || "")}
        </span>
        <span>{t("Details")}</span>
      </button>
    );
  const viewControls = (
    <nav
      className="experience-view-controls workspace-view-controls"
      aria-label={t("Workspace view")}
    >
      <button
        className="experience-view-button"
        aria-pressed={view === "3d"}
        disabled={!!space}
        onClick={() => {
          setView("3d");
          setViewNotice("");
        }}
      >
        {t("3D")}
      </button>
      {hasLevel7Blueprint && (
        <button
          className="experience-view-button"
          aria-pressed={view === "blueprint"}
          disabled={!!space}
          onClick={openBlueprint}
        >
          {t("2D")}
        </button>
      )}
      <button
        className="experience-spaces-toggle"
        aria-label={t("Search spaces")}
        title={t("Search Spaces")}
        aria-expanded={navigatorOpen}
        aria-controls="spaces-navigator"
        onClick={() => setNavigatorOpen((open) => !open)}
      >
        <Search size={18} strokeWidth={2} aria-hidden="true" />
      </button>
    </nav>
  );
  return (
    <main
      ref={layoutRef}
      className="connect-workspace experience experience-immersive admin-experience"
      data-mobile-viewer={mobileViewer}
      data-exploring-floor={Boolean(scan)}
      data-spaces-open={navigatorOpen}
      data-floor-view={view === "blueprint" ? "2d" : "matterport"}
      data-reception-home={homeOpen}
      data-arrival={arrivalOpen}
      data-enquiry-open={enquiryManagement}
      data-admin-panel-open={
        !!space ||
        settings ||
        manage ||
        !!form ||
        enquiryManagement ||
        analyticsOpen ||
        scanSetup ||
        !!equipmentEditor ||
        equipmentManagement === "open"
      }
      id="main"
    >
      <header className="connect-header experience-header">
        <button
          type="button"
          className="connect-identity experience-brand"
          aria-label={t("Reload workspace")}
          title={t("Reload workspace")}
          onClick={() => window.location.reload()}
        >
          <BrandLogo eager />
        </button>
        {mobileViewer && <ViewerPlatformCredit placement="header" />}
        <nav className="actions" aria-label={t("Experience navigation")}>
          <ThemeSwitcher />
          {arrivalEntry && (
            <button
              className="button secondary small arrival-replay"
              aria-label={t("Replay Intro")}
              title={t("Replay Intro")}
              disabled={presentationBlocked || homeOpen || arrivalOpen}
              onClick={() => openPresentation(true)}
            >
              {t("Replay Intro")}
            </button>
          )}
          {editable && (
            <div className="admin-mobile-edit-slot" ref={setMobileEditSlot} />
          )}
          <button
            ref={accountButton}
            className="connect-header-account"
            aria-label={`${t("Admin")}: ${t("Profile and account")}`}
            disabled={!!space}
            onClick={() => setSettings(true)}
          >
            <span className="connect-header-account-icon">
              <CircleUserRound size={18} strokeWidth={1.8} />
            </span>
            <span className="connect-header-account-label">{t("Admin")}</span>
          </button>
        </nav>
      </header>
      {viewNotice && (
        <p className="workspace-view-notice" role="status">
          {t(viewNotice)}
        </p>
      )}
      {error && scan && (
        <div className="connect-error error" role="alert">
          <strong>{failure?.title || t("Workspace update failed")}</strong>{" "}
          {failure?.hint || t(error)}
          <button
            className="text-button"
            onClick={() => void refresh().catch(() => {})}
          >
            {t("Retry")}
          </button>
        </div>
      )}
      {loading && !scan ? (
        <div className="connect-empty" role="status">
          {t("Loading your ConnectLabs workspace…")}
        </div>
      ) : scan ? (
        <div
          className="workspace-stage"
          data-navigator-open={navigatorOpen}
          data-view={view}
          inert={homeOpen || arrivalOpen}
          aria-hidden={homeOpen || arrivalOpen}
        >
          <div
            ref={setFooterHost}
            className="experience-footer-host experience-shared-footer admin-footer-host"
          />
          {view !== "blueprint" && viewControls}
          <div
            className="workspace-view matterport-view"
            data-background-loading={viewerReadiness === "connecting"}
            data-inactive={view !== "3d"}
            aria-hidden={view !== "3d"}
            inert={view !== "3d"}
          >
            <Suspense
              fallback={
                <div className="connect-empty" role="status">
                  {t("Opening 3D Viewer…")}
                </div>
              }
            >
              <MatterportViewer
                key={scan.id}
                scan={scan}
                data={data}
                adminPreview
                tourDraftUserId={session.user.id}
                sharedTourDraft={
                  sharedTour.document
                    ? hydrateGuidedTourDocument(sharedTour.document)
                    : null
                }
                captureTourStop={captureTourStop}
                onCaptureTourStop={async (
                  id,
                  viewpoint: CapturedTourViewpoint,
                  target,
                ) => {
                  if (!sharedTourStore)
                    throw new Error(
                      "Load the shared tour before capturing a viewpoint.",
                    );
                  const startedCapture = captureTourStop;
                  const base =
                    captureTourStop?.baseDocument ||
                    sharedTourStore.getState().snapshot?.document;
                  const baseRevision =
                    captureTourStop?.baseRevision ??
                    sharedTourStore.getState().snapshot?.revision;
                  const baseTourId = captureTourStop?.baseTourId;
                  if (
                    !base ||
                    baseRevision === undefined ||
                    !baseTourId ||
                    sharedTourStore.getState().snapshot?.tour_id !== baseTourId
                  )
                    throw new Error(
                      "The shared draft has not loaded. Return to Guided Tours and refresh.",
                    );
                  const draft = hydrateGuidedTourDocument(base);
                  const saveCapture = async (next: typeof draft) => {
                    for (const stopId of Object.keys(next.stops))
                      next = syncDraftPointOfInterest(next, stopId);
                    const materialized = materializeGuidedTourDraft(
                      data,
                      scan,
                      next,
                    );
                    const prior = base.resolved_stops || [];
                    for (const stop of materialized.resolved_stops) {
                      const previous = prior.find(
                        (candidate) => candidate.id === stop.id,
                      );
                      if (previous?.media && Object.keys(previous.media).length)
                        stop.media = previous.media;
                    }
                    const saved = await sharedTourStore.saveFromRevision(
                      materialized,
                      baseRevision,
                      baseTourId,
                    );
                    if (!saved.document)
                      throw new Error(
                        "The server did not confirm the captured tour revision.",
                      );
                    return {
                      draft: hydrateGuidedTourDocument(saved.document),
                      snapshot: saved,
                    };
                  };
                  const publishedFloor = (floorId: string) =>
                    data.floors.some(
                      (floor) =>
                        floor.id === floorId &&
                        floor.building_id === scan.building_id &&
                        floor.public_published === true &&
                        data.scan_floors.some(
                          (link) =>
                            link.scan_id === scan.id &&
                            link.floor_id === floor.id,
                        ),
                    );
                  if (!publishedFloor(viewpoint.floorId))
                    throw new Error(
                      "Choose a published floor linked to this scan before saving the view.",
                    );
                  if (captureTourStop?.sequenceCapture) {
                    if (
                      !orderedDraftTourStops(draft).some(
                        (stop) => stop.id === id,
                      )
                    )
                      throw new Error(
                        "This tour stop is no longer active. Return to Guided Tours.",
                      );
                    const stop = draft.stops[id] || {};
                    const sequence =
                      stop.cameraSequence ||
                      createCameraSequence(
                        stop.viewpoint,
                        stop.locationReviewed,
                      );
                    if (!isDraftCameraSequence(sequence))
                      throw new Error(
                        "This camera sequence is incomplete or damaged. Return to the editor before capturing.",
                      );
                    const pointId =
                      captureTourStop.sequencePointId ||
                      `point:${crypto.randomUUID()}`;
                    const existing = sequence.points.find(
                      (point) => point.id === pointId,
                    );
                    const newEquipmentId =
                      !existing && pointId.startsWith("equipment:")
                        ? pointId.slice("equipment:".length)
                        : undefined;
                    const equipmentCapture =
                      newEquipmentId &&
                      stop.locationSource?.type === "existing_equipment" &&
                      stop.locationSource.equipmentIds?.includes(
                        newEquipmentId,
                      ) &&
                      !resolveTourLocation(
                        data,
                        scan,
                        stop.locationSource,
                        draft.pointsOfInterest,
                      ).error &&
                      data.equipment.find(
                        (item) =>
                          item.id === newEquipmentId &&
                          item.scan_id === scan.id &&
                          item.model_id === scan.model_id &&
                          item.floor_id === viewpoint.floorId,
                      );
                    if (
                      captureTourStop.sequencePointId &&
                      !existing &&
                      !equipmentCapture
                    )
                      throw new Error(
                        "This scan point was removed while its view was being replaced. Return to the editor.",
                      );
                    if (
                      !existing &&
                      sequence.points.length >= sequence.maxPoints
                    )
                      throw new Error(
                        "The sequence has reached its configured scan point limit.",
                      );
                    const point = {
                      ...(existing
                        ? invalidateCameraPointCueTimings(existing)
                        : {
                            id: pointId,
                            name: equipmentCapture
                              ? String(equipmentCapture.name || "Equipment")
                              : `Point ${sequence.points.length + 1}`,
                            holdMs: 0,
                            transition: "direct" as const,
                          }),
                      viewpoint,
                      reviewed: false,
                    };
                    await saveCapture({
                      ...draft,
                      stops: {
                        ...draft.stops,
                        [id]: {
                          ...stop,
                          cameraSequence: {
                            ...sequence,
                            reviewed: false,
                            points: existing
                              ? sequence.points.map((item) =>
                                  item.id === pointId ? point : item,
                                )
                              : [...sequence.points, point],
                          },
                        },
                      },
                    });
                    if (captureOwner.current !== startedCapture) return;
                    setTourManagerStopId(id);
                    setTourManagerTab("Camera Sequence");
                    setCaptureTourStop(null);
                    navigate("/admin/guided-tours");
                    return;
                  }
                  const quick =
                    captureTourStop?.quick === true && target !== "opposite";
                  const confirmed = await saveCapture(
                    withCapturedDraftTourViewpoint(
                      draft,
                      id,
                      viewpoint,
                      target,
                      quick,
                    ),
                  );
                  const saved = confirmed.draft;
                  if (captureOwner.current !== startedCapture) return;
                  setTourManagerStopId(id);
                  if (quick) {
                    const ordered = orderedDraftTourStops(saved);
                    const currentIndex = ordered.findIndex(
                      (stop) => stop.id === id,
                    );
                    const pending = new Set(
                      evaluateGuidedTourReadiness({ data, scan, draft: saved })
                        .stops.filter((stop) => !stop.locationReady)
                        .map((stop) => stop.id),
                    );
                    const next = [
                      ...ordered.slice(currentIndex + 1),
                      ...ordered.slice(0, currentIndex),
                    ].find((stop) => pending.has(stop.id));
                    if (next) {
                      const nextEdit = saved.stops[next.id];
                      const room = data.spaces.find(
                        (item) =>
                          item.id === nextEdit?.roomId &&
                          item.building_id === scan.building_id &&
                          item.public_published === true &&
                          !item.archived_at,
                      );
                      const nextFloor = [
                        nextEdit?.viewpoint?.floorId,
                        room?.floor_id,
                        viewpoint.floorId,
                      ].find(
                        (floorId) =>
                          typeof floorId === "string" &&
                          publishedFloor(floorId),
                      );
                      setTourManagerStopId(next.id);
                      setCaptureTourStop({
                        id: next.id,
                        title: nextEdit?.titles?.["en-US"] || next.title,
                        floorId: String(nextFloor || ""),
                        quick: true,
                        baseRevision: confirmed.snapshot.revision,
                        baseTourId: confirmed.snapshot.tour_id!,
                        baseDocument: confirmed.snapshot.document!,
                        position: ordered.indexOf(next) + 1,
                        total: ordered.length,
                      });
                      return;
                    }
                  }
                  setCaptureTourStop(null);
                  navigate("/admin/guided-tours");
                }}
                onTourCaptureFloorChange={(floorId) =>
                  setCaptureTourStop((current) =>
                    current ? { ...current, floorId } : null,
                  )
                }
                onCancelTourCapture={() => {
                  setTourManagerStopId(captureTourStop?.id);
                  setTourManagerTab(
                    captureTourStop?.sequenceCapture
                      ? "Camera Sequence"
                      : undefined,
                  );
                  setCaptureTourStop(null);
                  navigate("/admin/guided-tours");
                }}
                initialOverview="INSIDE"
                footerHost={footerHost}
                planNavigation={
                  view === "blueprint"
                    ? {
                        pan: (direction) =>
                          planNavigation.current?.pan(direction),
                        zoom: (factor) => planNavigation.current?.zoom(factor),
                      }
                    : undefined
                }
                shareableSpaces={shareableSpaces}
                shareableEquipment={shareableEquipment}
                spaceSearchOpen={navigatorOpen}
                onTourOpen={closeNavigator}
                onAuthoringChange={setViewerAuthoring}
                onReadinessChange={setViewerReadiness}
                onActivateView={() => setView("3d")}
                mobileViewer={mobileViewer}
                mobileEditSlot={mobileEditSlot}
                experienceDevice={device}
                active={view === "3d" && !homeOpen && !arrivalOpen}
                viewportOcclusions={viewportOcclusions}
                onRoomOccluded={() => setNavigatorOpen(false)}
                onStartEditing={() => {
                  clearRoomFocus();
                  setNavigatorOpen(false);
                }}
                editable={editable}
                onEditGuidedTour={
                  editable
                    ? (kind) => setEditingGuidedTour({ scanId: scan.id, kind })
                    : undefined
                }
                onRefresh={refresh}
                occupancyFilter={effectiveFilter}
                onOccupancyFilterChange={
                  category !== AMENITIES_FILTER ? setFilter : undefined
                }
                onDetails={showRoomDetails}
                onAskCraig={
                  editable && !mobileDetailsLauncher
                    ? () => {
                        clearRoomFocus();
                        setEnquiryManagement(true);
                      }
                    : undefined
                }
                onSearchSpaces={() => setNavigatorOpen(true)}
                onExploreTourCategory={(target) => {
                  setGlobalQuery("");
                  setQuery("");
                  if (target === "equipment") {
                    setNavigatorTab("equipment");
                  } else {
                    setNavigatorTab("spaces");
                    setCategory(target === "labs" ? "Lab" : "Office");
                    setFilter("Available");
                  }
                  setNavigatorOpen(true);
                }}
                onFloorPlan={hasLevel7Blueprint ? openBlueprint : undefined}
                detailsOpen={
                  view !== "3d" ||
                  !!space ||
                  !!form ||
                  manage ||
                  settings ||
                  enquiryManagement ||
                  analyticsOpen ||
                  scanSetup ||
                  (navigatorOpen && mobileViewer)
                }
                visibleSpaceIds={visibleSpaceIds}
                focusSpaceId={focus?.id}
                focusRequestId={focus?.motion}
                animateDestination={focus?.motion !== undefined}
                selectedSpaceId={selectedSpaceId}
                onSelectSpace={(id) => {
                  setSelectedSpaceId(id);
                  if (mobileViewer) setNavigatorOpen(false);
                }}
                viewpointSpaceId={viewpointSpaceId}
                onSetViewpoint={beginRoomViewpoint}
                onFinishViewpoint={() => setViewpointSpaceId("")}
                onNativeTags={setNativeTagCandidates}
                focusEquipmentTagId={focusEquipmentTagId}
                equipmentPlacement={editable && equipmentPlacement}
                equipmentViewpointId={editable ? equipmentViewpointId : ""}
                onFinishEquipmentViewpoint={() => {
                  setEquipmentViewpointId("");
                  setEquipmentManagement("open");
                }}
                equipmentDraftPosition={equipmentEditor?.position || null}
                onEquipmentPosition={(point) => {
                  setEquipmentEditor((draft) => ({
                    ...draft,
                    position: point,
                  }));
                  setEquipmentPlacement(false);
                }}
                onCancelEquipmentPlacement={() => setEquipmentPlacement(false)}
                onBackToEquipment={backToEquipment}
                onEquipmentDetailsOpen={
                  mobileViewer || device.width <= 640
                    ? closeNavigator
                    : undefined
                }
                onEquipmentSelect={(item) => {
                  setNavigatorOpen(true);
                  setFocusEquipmentTagId(String(item.matterport_tag_id));
                }}
                addRequest={addRequest}
                moveSpaceId={moveRequest}
                onCreateAt={(p) => {
                  setNavigatorOpen(false);
                  setPosition(p);
                  setSpace({
                    id: "",
                    building_id: scan.building_id,
                    floor_id: floors[0],
                    status: "Reserved",
                  });
                }}
              />
            </Suspense>
          </div>
          {view === "3d" && mobileDetailsLauncher}
          {hasLevel7Blueprint && (
            <div className="workspace-view" hidden={view !== "blueprint"}>
              <BlueprintViewer
                navigationRef={planNavigation}
                key={`${scan.id}-${blueprintRevision}`}
                scan={scan}
                data={data}
                autoFitActive={view === "blueprint"}
                viewControls={viewControls}
                filterControls={
                  <OccupancyFilterFooter
                    value={category === AMENITIES_FILTER ? "Common" : filter}
                    onChange={changeBlueprintFilter}
                    floorplan
                  />
                }
                toolbarEnd={mobileDetailsLauncher}
                compactDetails={mobileViewer}
                viewportOcclusions={viewportOcclusions}
                spaces={spaces}
                visibleSpaceIds={visibleSpaceIds}
                showUnregistered={category === ALL_CATEGORIES}
                query={query}
                filter={effectiveFilter}
                blocked={!!space || !!form || manage || settings || scanSetup}
                selectedSpaceId={selectedSpaceId}
                onSelectSpace={(room) => {
                  setSelectedSpaceId(room.id);
                  if (mobileViewer) setNavigatorOpen(false);
                }}
                onNavigate3D={navigateToRoom}
                onDetails={showRoomDetails}
                onSetViewpoint={beginRoomViewpoint}
                onRegister={(room) => {
                  const existing = spaces.find(
                    (s) =>
                      String(s.office_number).trim().toLowerCase() ===
                      room.room_number.toLowerCase(),
                  );
                  setPosition(null);
                  setSpace(
                    existing || {
                      id: "",
                      building_id: scan.building_id,
                      office_number: room.room_number,
                      status: "Reserved",
                    },
                  );
                }}
              />
            </div>
          )}
          <RoomNavigator
            globalSearch={
              <AdminGlobalSearch
                data={data}
                query={globalQuery}
                onQuery={setGlobalQuery}
                onLocalQuery={setQuery}
                onSelect={selectGlobalResult}
                showResults={navigatorTab === "spaces"}
              />
            }
            globalSearchActive={
              navigatorTab === "spaces" && !!globalQuery.trim()
            }
            open={navigatorOpen}
            tab={navigatorTab}
            onTab={setNavigatorTab}
            equipmentTabRef={equipmentTabRef}
            data={data}
            scan={scan}
            spaces={spaces}
            matchingSpaces={visible}
            archivedSpaces={archivedSpaces}
            category={category}
            filter={filter}
            query={query}
            selectedSpaceId={selectedSpaceId}
            editable={editable}
            nativeEquipment={nativeEquipmentForModel(
              nativeTagCandidates,
              scan,
              data.equipment,
              spaces,
            )}
            onNativeEquipmentSelect={(item) => {
              setEquipmentManagement("closed");
              focusEquipment(item);
            }}
            selectedEquipmentId={
              data.equipment.find(
                (item) =>
                  item.scan_id === scan.id &&
                  item.matterport_tag_id === focusEquipmentTagId,
              )?.id || focusEquipmentTagId
            }
            showToggle={false}
            onEditEquipment={(item) => {
              setSpace(null);
              const saved = data.equipment.find(
                (entry) =>
                  entry.scan_id === scan.id &&
                  entry.matterport_tag_id === item.matterport_tag_id,
              );
              // Native-only candidates first go through the validated import;
              // they are never mistaken for a database UUID to update.
              if (saved) setEquipmentEditor({ row: saved });
              else setEquipmentImport(true);
            }}
            onToggle={() => setNavigatorOpen((open) => !open)}
            onCategory={setCategory}
            onFilter={setFilter}
            onQuery={(value) => {
              setQuery(value);
              setGlobalQuery(value);
            }}
            onSelect={(room) => {
              setSelectedSpaceId(room.id);
              if (mobileViewer) setNavigatorOpen(false);
              setFocusEquipmentTagId("");
              if (view === "blueprint") clearRoomFocus();
              else focusRoom(room.id, true);
            }}
            onDetails={showRoomDetails}
            onSetViewpoint={beginRoomViewpoint}
            onLifecycle={(room, mode) => {
              setSpaceLifecycle({ space: room, mode });
            }}
            onEquipmentSelect={(room, item) => {
              setSelectedSpaceId(room.id);
              if (hasEquipmentPosition(item) && item.matterport_tag_id) {
                setNavigatorOpen(false);
                setEquipmentManagement("closed");
                focusEquipment(item);
              } else {
                setNavigatorOpen(false);
                setSpace(room);
              }
            }}
          />
        </div>
      ) : failure ? (
        <section className="connect-empty" role="alert">
          <h1>{failure.title}</h1>
          <p>{failure.hint}</p>
          <button
            className="button primary"
            onClick={() => void refresh().catch(() => {})}
          >
            {t("Retry loading workspace")}
          </button>
          {failure.kind === "auth" && (
            <button
              className="button secondary"
              onClick={() => void client().auth.signOut({ scope: "local" })}
            >
              {t("Return to sign in")}
            </button>
          )}
        </section>
      ) : (
        <section className="connect-empty">
          <Box size={44} />
          <h1>{t("Your space, connected.")}</h1>
          <p>
            {t(
              "Save a 3D Space once. Manage rooms and company occupancy right inside the walkthrough.",
            )}
          </p>
          <button className="button primary" onClick={setup}>
            {t("Add 3D Space")}
          </button>
          <p className="muted">
            {t(
              "No floor setup required. Save the URL to your account to restore it next time.",
            )}
          </p>
        </section>
      )}
      {homeOpen && arrivalEntry && (
        <ReceptionHome
          canEnter
          viewerState={viewerReadiness}
          device={device}
          enquiryOpen={enquiryManagement}
          onExplore={() => enterWorkspace()}
          onAvailable={() => enterWorkspace(true)}
          onAskCraig={() => setEnquiryManagement(true)}
        />
      )}
      {arrivalOpen && arrivalEntry && (
        <Suspense
          fallback={
            <div className="experience-arrival-fallback">
              <ReceptionBackdrop />
              <button
                className="button secondary"
                onClick={() => enterWorkspace()}
              >
                {t("Skip Intro")}
              </button>
            </div>
          }
        >
          <CinematicArrival
            key={arrivalVersion}
            plan={arrivalPlan}
            floors={data.floors.filter(
              (floor) => floor.building_id === scan?.building_id,
            )}
            selectedFloorId={arrivalEntry.floorId}
            viewerState={viewerReadiness}
            playbackRequested={arrivalPlaybackRequested}
            onReduceMotion={() => setArrivalPlaybackRequested(false)}
            previewDevice={device}
            onClose={() => enterWorkspace()}
            onAvailable={() => enterWorkspace(true)}
            onAskCraig={() => {
              setArrivalOpen(false);
              setEnquiryManagement(true);
            }}
          />
        </Suspense>
      )}
      {scan && editable && equipmentManagement !== "closed" && (
        <EquipmentManagement
          key={scan.building_id}
          data={data}
          scan={scan}
          suspended={!!equipmentEditor || equipmentManagement === "viewing"}
          onClose={() => setEquipmentManagement("closed")}
          onAdd={() => {
            setView("3d");
            setNavigatorOpen(false);
            setEquipmentEditor({});
            setEquipmentPlacement(true);
          }}
          onEdit={(item) => setEquipmentEditor({ row: item })}
          onViewpoint={beginEquipmentViewpoint}
          onFocus={(item) => {
            setEquipmentManagement("viewing");
            setNavigatorOpen(false);
            focusEquipment(item);
          }}
          onUpdated={(item) =>
            setData((current) => ({
              ...current,
              equipment: current.equipment.map((row) =>
                row.id === item.id ? item : row,
              ),
            }))
          }
        />
      )}
      {scan && editable && equipmentEditor && (
        <EquipmentEditor
          key={equipmentEditor.row?.id || "new-equipment"}
          equipment={equipmentEditor.row}
          scan={
            data.scans.find((row) => row.id === equipmentEditor.row?.scan_id) ||
            scan
          }
          data={data}
          position={equipmentEditor.position}
          placementActive={equipmentPlacement}
          onPlace={() => {
            setView("3d");
            setEquipmentPlacement(true);
          }}
          onCancel={() => {
            setEquipmentEditor(null);
            setEquipmentPlacement(false);
          }}
          onSaved={async () => {
            await refresh();
            setEquipmentEditor(null);
            setEquipmentPlacement(false);
            if (equipmentManagement === "closed") setNavigatorOpen(true);
          }}
        />
      )}
      {scan && editable && equipmentImport && (
        <EquipmentImport
          scan={scan}
          onSaved={refresh}
          onCancel={() => setEquipmentImport(false)}
        />
      )}
      {manage && (
        <Modal
          title={t("Manage 3D Space and property")}
          drawer
          onClose={() => setManage(false)}
        >
          <div className="detail-content">
            <p>
              {t("Save a model URL directly. Floor associations are optional.")}
            </p>
            <div className="detail-links">
              {scan && editable && (
                <button
                  className="button secondary"
                  onClick={() => {
                    setManage(false);
                    setForm({ entity: "scans", row: scan });
                  }}
                >
                  {t("Edit current 3D Space")}
                </button>
              )}
              {ownedData.buildings.map((b) => (
                <div key={b.id}>
                  <strong>{b.name}</strong>
                  <button
                    className="text-button"
                    onClick={() => {
                      setManage(false);
                      setForm({ entity: "buildings", row: b });
                    }}
                  >
                    {t("Edit building")}
                  </button>
                  <button
                    className="text-button"
                    onClick={() => {
                      setManage(false);
                      setForm({
                        entity: "floors",
                        defaults: { building_id: b.id },
                      });
                    }}
                  >
                    {t("Add floor")}
                  </button>
                  {data.floors
                    .filter((f) => f.building_id === b.id)
                    .map((f) => (
                      <button
                        key={f.id}
                        className="text-button"
                        onClick={() => {
                          setManage(false);
                          setForm({ entity: "floors", row: f });
                        }}
                      >
                        {floorDisplayName(f)}
                        {t("· Edit")}
                      </button>
                    ))}
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
      {settings && (
        <Modal
          title={t("ConnectLabs account")}
          drawer
          className="account-drawer"
          onClose={() => setSettings(false)}
        >
          <div
            className="detail-content account-settings"
            tabIndex={0}
            role="region"
            aria-label={t("Account settings")}
          >
            <button
              className="account-action-card"
              disabled={!editable || !!space}
              onClick={() => {
                setSettings(false);
                setView("3d");
                setMoveRequest("");
                setAddRequest((n) => n + 1);
              }}
            >
              <span className="account-action-icon">
                <Plus size={19} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Add Space")}</strong>
                <small>{t("Add a room or space to this 3D model.")}</small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </button>
            {editable && (
              <button
                type="button"
                className="account-action-card"
                disabled={!!space}
                onClick={() => {
                  clearRoomFocus();
                  setSettings(false);
                  setAnalyticsOpen(true);
                }}
              >
                <span className="account-action-icon">
                  <ChartNoAxesColumnIncreasing size={18} />
                </span>
                <span className="account-manage-copy">
                  <strong>{t("Analytics")}</strong>
                  <small>{t("See which spaces visitors explore.")}</small>
                </span>
                <ChevronRight className="account-manage-chevron" size={19} />
              </button>
            )}
            <button
              className="account-action-card"
              disabled={!editable || !!space}
              onClick={() => {
                setSettings(false);
                setCompanyManagement(true);
              }}
            >
              <span className="account-action-icon">
                <Users size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Companies")}</strong>
                <small>{t("Manage companies in your spaces.")}</small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </button>
            <button
              className="account-action-card"
              disabled={!editable || !!space}
              onClick={() => {
                setSettings(false);
                setEnquiryManagement(true);
              }}
            >
              <span className="account-action-icon">
                <MessageSquare size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Enquiries")}</strong>
                <small>{t("Review Ask Craig messages and follow up.")}</small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </button>
            <button
              className="account-action-card"
              disabled={!editable || !scan || !!space}
              onClick={() => {
                setSettings(false);
                setEquipmentManagement("open");
              }}
            >
              <span className="account-action-icon">
                <Wrench size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Equipment")}</strong>
                <small>{t("Manage equipment, publishing and details.")}</small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </button>
            <Link
              className="account-action-card account-manage-card"
              to="/admin/guided-tours"
              onClick={() => setSettings(false)}
            >
              <span className="account-action-icon">
                <Box size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>Guided Tours</strong>
                <small>
                  Manage draft narration, translations and viewpoints.
                </small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </Link>
            {arrivalEntry && (
              <button
                type="button"
                className="account-action-card"
                disabled={viewerAuthoring || homeOpen || arrivalOpen}
                onClick={() => {
                  openPresentation(false, true);
                  setSettings(false);
                }}
              >
                <span className="account-action-icon">
                  <House size={18} />
                </span>
                <span className="account-manage-copy">
                  <strong>{t("Home")}</strong>
                  <small>{t("Explore the Space")}</small>
                </span>
                <ChevronRight className="account-manage-chevron" size={19} />
              </button>
            )}
            <div
              className="account-action-card account-preference-card"
              role="group"
              aria-label={t("Language")}
            >
              <span className="account-action-icon" aria-hidden="true">
                <Languages size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Language")}</strong>
                <small>{t("Interface language.")}</small>
              </span>
              <LanguageSelector />
            </div>
            <button
              className="account-action-card account-manage-card"
              disabled={!!space}
              onClick={() => {
                setSettings(false);
                setManage(true);
              }}
            >
              <span className="account-manage-icon">
                <ScanLine size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Manage 3D Space")}</strong>
                <small>{t("Open and organise your spaces.")}</small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </button>
            <Link
              className="account-action-card account-manage-card"
              to="/master-data"
            >
              <span className="account-action-icon">
                <Wrench size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Master Data")}</strong>
                <small>
                  {t("Manage categories, space types, amenities and records.")}
                </small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </Link>
            <Link
              className="account-action-card"
              to="/publishing"
              aria-label={t("Publish & preview")}
              onClick={() => setSettings(false)}
            >
              <span className="account-action-icon">
                <Eye size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Publish & Preview")}</strong>
                <small>{t("Review and publish your spaces.")}</small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </Link>
            <div
              className="account-action-card account-preference-card"
              role="group"
              aria-label={t("Theme")}
            >
              <span className="account-action-icon" aria-hidden="true">
                <Sun size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("Theme")}</strong>
                <small>{t("Choose Light or Dark.")}</small>
              </span>
              <ThemeSwitcher variant="segmented" showLanguage={false} />
            </div>
            <Link
              className="account-action-card account-manage-card"
              to="/user-management"
            >
              <span className="account-action-icon">
                <Users size={18} />
              </span>
              <span className="account-manage-copy">
                <strong>{t("User Management")}</strong>
                <small>
                  {t("Choose each user's properties and section permissions.")}
                </small>
              </span>
              <ChevronRight className="account-manage-chevron" size={19} />
            </Link>
            <button
              className="account-sign-out"
              onClick={async () => {
                const { error } = await client().auth.signOut();
                if (error) setError(message(error));
              }}
            >
              <LogOut size={16} />
              {t("Sign out")}
            </button>
          </div>
        </Modal>
      )}
      {scanSetup && (
        <ScanSetup
          data={ownedData}
          userId={session.user.id}
          onClose={() => setScanSetup(false)}
          onSaved={async (row) => {
            selectScan(row.id);
            await refresh();
            setScanSetup(false);
          }}
        />
      )}
      {form && (
        <EntityForm
          key={`${form.entity}-${form.row?.id || "new"}`}
          {...form}
          data={ownedData}
          userId={session.user.id}
          buildingId={String(
            form.defaults?.building_id ||
              scan?.building_id ||
              ownedData.buildings[0]?.id ||
              "",
          )}
          onClose={() => setForm(null)}
          onOptionsChanged={() => void refresh().catch(() => {})}
          onSaved={async (row) => {
            const entity = form.entity;
            setForm(null);
            await refresh().catch(() => {});
            if (entity === "scans") selectScan(row.id);
            else if (!scan && entity === "buildings")
              setForm({ entity: "floors", defaults: { building_id: row.id } });
            else if (!scan && entity === "floors")
              setForm({
                entity: "scans",
                defaults: { building_id: row.building_id },
              });
          }}
        />
      )}
      {space && scan && (
        <SpacePanel
          key={space.id || "new"}
          row={data.spaces.find((s) => s.id === space.id) || space}
          scan={scan}
          data={data}
          position={position}
          editable={editable}
          onView3D={() => navigateToRoom(space)}
          hasViewpoint={!!roomViewpoint(data, scan, space.id)}
          nativeTagCandidates={nativeTagCandidates}
          onFocusEquipment={(item) => {
            setSpace(null);
            setView("3d");
            setFocusEquipmentTagId("");
            requestAnimationFrame(() =>
              setFocusEquipmentTagId(String(item.matterport_tag_id || "")),
            );
          }}
          onSetViewpoint={() => beginRoomViewpoint(space)}
          onRefresh={refresh}
          onClose={() => {
            setSpace(null);
            setPosition(null);
          }}
          onMove={() => {
            setView("3d");
            setPosition(null);
            setMoveRequest(space.id);
            setAddRequest((n) => n + 1);
            setSpace(null);
          }}
        />
      )}
      {companyManagement && scan && editable && (
        <CompanyManagement
          data={data}
          buildingId={String(scan.building_id)}
          onRefresh={refresh}
          onClose={() => setCompanyManagement(false)}
        />
      )}
      {enquiryManagement && scan && editable && (
        <EnquiryManagement
          key={String(scan.building_id)}
          buildingId={String(scan.building_id)}
          buildingName={String(
            data.buildings.find((building) => building.id === scan.building_id)
              ?.name || "ConnectLabs",
          )}
          scans={data.scans.filter(
            (item) => item.building_id === scan.building_id,
          )}
          spaces={data.spaces.filter(
            (item) => item.building_id === scan.building_id,
          )}
          onClose={() => setEnquiryManagement(false)}
        />
      )}
      {analyticsOpen && scan && editable && (
        <SpaceAnalytics
          key={String(scan.building_id)}
          data={data}
          buildingId={String(scan.building_id)}
          buildingName={String(
            data.buildings.find((building) => building.id === scan.building_id)
              ?.name || "ConnectLabs",
          )}
          onClose={() => {
            setAnalyticsOpen(false);
            window.requestAnimationFrame(() => {
              accountButton.current?.focus({ preventScroll: true });
            });
          }}
        />
      )}
      {scan && editable && editingGuidedTour?.scanId === scan.id && (
        <GuidedTourEditor
          key={`${scan.id}:${editingGuidedTour.kind}`}
          data={data}
          scan={scan}
          kind={editingGuidedTour.kind}
          onClose={() => setEditingGuidedTour(null)}
          onSaved={(ids) => {
            const column = guidedTourConfigColumn(editingGuidedTour.kind);
            setData((current) => ({
              ...current,
              scans: current.scans.map((item) =>
                item.id === scan.id && item.model_id === scan.model_id
                  ? { ...item, [column]: ids }
                  : item,
              ),
            }));
            setEditingGuidedTour(null);
          }}
          onSetViewpoint={(room) => {
            setEditingGuidedTour(null);
            beginRoomViewpoint(room);
          }}
        />
      )}
      {scan && editable && narratedManagerOpen && (
        <NarratedTourManager
          key={`${scan.id}:${scan.model_id}`}
          data={data}
          scan={scan}
          userId={session.user.id}
          tourId={sharedTourId}
          onSelectTour={(id) => {
            captureOwner.current = null;
            setCaptureTourStop(null);
            setSharedTourId(id);
          }}
          initialStopId={tourManagerStopId}
          initialTab={tourManagerTab}
          onClose={() => navigate("/editor")}
          onPreview={() => {
            setView("3d");
            setHomeOpen(false);
            setArrivalOpen(false);
            navigate("/admin?guidedTourPreview=1&fullTourPreview=1");
          }}
          onPreviewStop={(id, scope) => {
            setView("3d");
            setHomeOpen(false);
            setArrivalOpen(false);
            const query = new URLSearchParams({
              guidedTourPreview: "1",
              fullTourPreview: "1",
              guidedTourStop: id,
            });
            if (scope?.pointId) query.set("guidedTourPoint", scope.pointId);
            if (scope?.actionId) query.set("guidedTourAction", scope.actionId);
            if (scope?.autoStart) query.set("guidedTourAutoStart", "1");
            if (scope?.withoutVoice) query.set("guidedTourWithoutVoice", "1");
            navigate(`/admin?${query}`);
          }}
          onCaptureSequencePoint={(id, title, floorId, pointId) => {
            const base = sharedTourStore?.getState().snapshot;
            if (!base?.document) return;
            setView("3d");
            setHomeOpen(false);
            setArrivalOpen(false);
            setTourManagerStopId(id);
            setTourManagerTab("Camera Sequence");
            setCaptureTourStop({
              id,
              title,
              floorId,
              sequenceCapture: true,
              sequencePointId: pointId,
              baseRevision: base.revision,
              baseTourId: base.tour_id!,
              baseDocument: base.document,
            });
            navigate("/admin");
          }}
          onCapture={(id, title, floorId, target, quick) => {
            const base = sharedTourStore?.getState().snapshot;
            if (!base?.document) return;
            setView("3d");
            setHomeOpen(false);
            setArrivalOpen(false);
            setTourManagerStopId(id);
            setTourManagerTab(undefined);
            const draft = hydrateGuidedTourDocument(base.document);
            const stops = orderedDraftTourStops(draft);
            setCaptureTourStop({
              id,
              title,
              floorId,
              target,
              quick,
              position: stops.findIndex((stop) => stop.id === id) + 1,
              total: stops.length,
              baseRevision: base.revision,
              baseTourId: base.tour_id!,
              baseDocument: base.document,
            });
            navigate("/admin");
          }}
        />
      )}
      {spaceLifecycle && (
        <SpaceLifecycleDialog
          data={data}
          space={spaceLifecycle.space}
          mode={spaceLifecycle.mode}
          onClose={() => setSpaceLifecycle(null)}
          onComplete={(result, changedSpace) => {
            setData((current) => {
              if (result.action === "deleted")
                return {
                  ...current,
                  spaces: current.spaces.filter(
                    (candidate) => candidate.id !== changedSpace.id,
                  ),
                  markers: current.markers.filter(
                    (marker) => marker.space_id !== changedSpace.id,
                  ),
                  occupancies: current.occupancies.filter(
                    (assignment) => assignment.space_id !== changedSpace.id,
                  ),
                  room_viewpoints: current.room_viewpoints.filter(
                    (viewpoint) => viewpoint.space_id !== changedSpace.id,
                  ),
                };
              return {
                ...current,
                spaces: current.spaces.map((candidate) =>
                  candidate.id === changedSpace.id
                    ? {
                        ...candidate,
                        archived_at:
                          result.action === "archived"
                            ? new Date().toISOString()
                            : null,
                        archived_by:
                          result.action === "archived" ? session.user.id : null,
                      }
                    : candidate,
                ),
              };
            });
            if (selectedSpaceId === changedSpace.id) setSelectedSpaceId("");
            if (space?.id === changedSpace.id) {
              setSpace(null);
              setPosition(null);
            }
            if (viewpointSpaceId === changedSpace.id) setViewpointSpaceId("");
            clearRoomFocus();
            setSpaceLifecycle(null);
            setBlueprintRevision((revision) => revision + 1);
            setViewNotice(
              result.action === "deleted"
                ? `${changedSpace.office_number || "Space"} was deleted.`
                : result.action === "archived"
                  ? `${changedSpace.office_number || "Space"} was archived.`
                  : `${changedSpace.office_number || "Space"} was restored.`,
            );
            void refresh().catch(() => {});
          }}
        />
      )}
      {showSpaceAssistant && scan && (
        <Suspense fallback={null}>
          <SpaceAssistant
            mode="admin"
            scanId={scan.id}
            buildingId={String(scan.building_id || "")}
            floorId={String(floors[0] || "")}
            onViewRoom={(roomId) => {
              if (!spaces.some((candidate) => candidate.id === roomId)) return;
              setSpace(null);
              setPosition(null);
              setView("3d");
              setSelectedSpaceId(roomId);
              setFocusEquipmentTagId("");
              focusRoom(roomId);
            }}
          />
        </Suspense>
      )}
    </main>
  );
}
