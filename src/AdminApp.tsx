import { t, useTranslation } from "./i18n";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  DoorOpen,
  Layers3,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
  ScanLine,
  PanelLeftClose,
} from "lucide-react";
import BrandLogo from "./components/BrandLogo";
import { ThemeSwitcher } from "./theme";
import { Auth } from "./components/Auth";
import { EntityForm } from "./components/EntityForm";
import { Modal } from "./components/Dialog";
import { client, db, configured, message } from "./lib/client";
import {
  canManageBuilding,
  emptyData,
  loadData,
  occupancy,
  remove,
  spaceTypeLabel,
  spaceStatus,
  type Data,
} from "./lib/data";
import { WORKSPACE_ROLE, type Entity, type Row } from "./lib/types";
import { floorDisplayName } from "./lib/floor-label";
import { fieldLabel } from "./lib/master-data";
import { occupancyStatusLabel } from "./lib/occupancy";
import {
  WorkspaceAccessGate,
  useWorkspaceAccess,
} from "./components/WorkspaceAccessGate";
const MatterportViewer = lazy(() => import("./components/MatterportViewer"));
const UnifiedWorkspace = lazy(() => import("./components/UnifiedWorkspace"));
const nav = [
  { path: "/overview", label: "Overview", icon: LayoutDashboard },
  { path: "/analytics", label: "Analytics", icon: LayoutDashboard },
  { path: "/user-management", label: "User Management", icon: Users },
  { path: "/buildings", label: "My Buildings", icon: Building2 },
  { path: "/floors", label: "Floor Manager", icon: Layers3 },
  { path: "/scans", label: "3D Spaces", icon: ScanLine },
  { path: "/editor", label: "Space Explorer", icon: Box },
  { path: "/spaces", label: "Coworking Spaces", icon: DoorOpen },
  { path: "/companies", label: "Companies", icon: Users },
  { path: "/settings", label: "Settings", icon: Settings },
  { path: "/master-data", label: "Master Data", icon: SlidersHorizontal },
];
const names: Record<string, string> = {
  buildings: "building",
  floors: "floor",
  scans: "3D Space",
  spaces: "space",
  companies: "company",
};
const Publishing = lazy(() => import("./components/Publishing"));
const MasterData = lazy(() => import("./components/MasterData"));
const ClientAnalytics = lazy(() => import("./components/ClientAnalytics"));
const AnalyticsAccessPage = lazy(
  () => import("./components/AnalyticsAccessPage"),
);
const UserManagement = lazy(() => import("./components/UserManagement"));
const ManagedWorkspace = lazy(() => import("./components/ManagedWorkspace"));
export default function AdminApp() {
  useTranslation();
  const navigate = useNavigate();
  const [authError, setAuthError] = useState("");
  const [session, setSession] = useState<Session | null>(null),
    [authLoading, setAuthLoading] = useState(configured),
    [recovery, setRecovery] = useState(location.pathname === "/auth/recovery");
  useEffect(() => {
    if (!db) return;
    db.auth
      .getSession()
      .then(({ data, error }) => {
        if (error)
          setAuthError(
            "Your sign-in could not be restored. Retry or sign in again.",
          );
        setSession(data.session);
        setAuthLoading(false);
      })
      .catch(() => {
        setAuthError(
          "The authentication service could not be reached. Retry when connected.",
        );
        setAuthLoading(false);
      });
    const { data } = db.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (next) setAuthError("");
      setAuthLoading(false);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") navigate("/experience", { replace: true });
    });
    return () => data.subscription.unsubscribe();
  }, [navigate]);
  if (authLoading)
    return (
      <div className="fatal" role="status">
        {t("Connecting to your workspace…")}
      </div>
    );
  if (authError)
    return (
      <div className="fatal" role="alert">
        <h1>{t("Authentication unavailable")}</h1>
        <p>{t(authError)}</p>
        <button className="button primary" onClick={() => location.reload()}>
          {t("Retry authentication")}
        </button>
        <button
          className="button secondary"
          onClick={async () => {
            await db?.auth.signOut({ scope: "local" });
            setSession(null);
            setAuthError("");
          }}
        >
          {t("Return to sign in")}
        </button>
      </div>
    );
  if (!session || recovery)
    return (
      <Auth
        recovery={recovery}
        onRecovered={() => {
          setRecovery(false);
          navigate("/editor", { replace: true });
        }}
      />
    );
  return (
    <WorkspaceAccessGate session={session}>
      <AuthorizedWorkspace session={session} />
    </WorkspaceAccessGate>
  );
}
function AuthorizedWorkspace({ session }: { session: Session }) {
  const access = useWorkspaceAccess();
  if (location.pathname === "/sections")
    return (
      <Suspense fallback={<div className="fatal">{t("Loading…")}</div>}>
        <ManagedWorkspace session={session} access={access} />
      </Suspense>
    );
  if (location.pathname === "/user-management")
    return (
      <Suspense fallback={<div className="fatal">{t("Loading…")}</div>}>
        <UserManagement session={session} />
      </Suspense>
    );
  if (location.pathname === "/analytics")
    return (
      <Suspense fallback={<div className="fatal">{t("Loading…")}</div>}>
        <ClientAnalytics session={session} />
      </Suspense>
    );
  if (location.pathname === "/client-access")
    return (
      <Suspense fallback={<div className="fatal">{t("Loading…")}</div>}>
        <AnalyticsAccessPage session={session} />
      </Suspense>
    );
  if (location.pathname === "/master-data")
    return (
      <Suspense
        fallback={
          <div className="fatal" role="status">
            {t("Loading…")}
          </div>
        }
      >
        <MasterData userId={session.user.id} />
      </Suspense>
    );
  if (location.pathname === "/publishing")
    return (
      <Suspense
        fallback={<div className="fatal">{t("Loading publishing…")}</div>}
      >
        <Publishing userId={session.user.id} />
      </Suspense>
    );
  return ["/", "/editor", "/admin", "/admin/guided-tours"].includes(
    location.pathname,
  ) ? (
    <Suspense
      fallback={
        <div className="fatal" role="status">
          {t("Connecting to your workspace…")}
        </div>
      }
    >
      <UnifiedWorkspace key={session.user.id} session={session} />
    </Suspense>
  ) : (
    <Workspace key={session.user.id} session={session} />
  );
}
function Workspace({ session }: { session: Session }) {
  useTranslation();
  const navigate = useNavigate(),
    location = useLocation();
  const [data, setData] = useState<Data>(emptyData),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [toast, setToast] = useState("");
  const [sidebar, setSidebar] = useState(false),
    [collapsed, setCollapsed] = useState(false),
    [building, setBuilding] = useState("all"),
    [floor, setFloor] = useState("all");
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState("all"),
    [page, setPage] = useState(0);
  const [form, setForm] = useState<{
      entity: Entity;
      row?: Row;
      defaults?: Partial<Row>;
    } | null>(null),
    [deletion, setDeletion] = useState<{ entity: Entity; row: Row } | null>(
      null,
    ),
    [deleting, setDeleting] = useState(false);
  const [scan, setScan] = useState<Row | null>(null),
    [detail, setDetail] = useState<Row | null>(null);
  const [profile, setProfile] = useState(""),
    [profileBusy, setProfileBusy] = useState(false);
  const userId = session.user.id;
  const refresh = useCallback(async () => {
    try {
      const result = await loadData();
      setData(result);
      setError("");
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    client()
      .from("spatial_profiles")
      .select("name")
      .eq("id", userId)
      .maybeSingle()
      .then(({ data }) => setProfile(data?.name || ""));
  }, [refresh, userId]);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => {
    setPage(0);
    setQuery("");
    setStatus("all");
    setSidebar(false);
  }, [location.pathname, building, floor]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  const path = location.pathname.slice(1) || "overview",
    current = nav.find((n) => n.path === location.pathname) || nav[0];
  const entity: Entity =
    path === "editor"
      ? "scans"
      : ((["buildings", "floors", "scans", "spaces", "companies"].includes(path)
          ? path
          : "buildings") as Entity);
  const filteredBuildings = data.buildings.filter(
    (b) => building === "all" || b.id === building,
  );
  const matches = (r: Row) => building === "all" || r.building_id === building;
  const spaces = data.spaces.filter(matches),
    occupied = spaces.filter((s) => spaceStatus(data, s) === "Occupied").length;
  const stats = [
    {
      label: "Total buildings",
      value: filteredBuildings.length,
      icon: Building2,
      sub: `${data.floors.filter(matches).length} managed floors`,
      path: "/buildings",
    },
    {
      label: "Total spaces",
      value: spaces.length,
      icon: DoorOpen,
      sub: `${spaces.filter((s) => spaceStatus(data, s) === "Available").length} available spaces`,
      path: "/spaces",
    },
    {
      label: "Occupancy rate",
      value: `${spaces.length ? Math.round((occupied / spaces.length) * 100) : 0}%`,
      icon: Compass,
      sub: `${occupied} occupied spaces`,
      path: "/spaces",
    },
    {
      label: "Saved 3D Spaces",
      value: data.scans.filter(matches).length,
      icon: ScanLine,
      sub: `${data.companies.filter(matches).length} tenant companies`,
      path: "/scans",
    },
  ];
  const editable = (r: Row) =>
    data.buildings.some((b) => b.id === r.id)
      ? r.owner_id === userId
      : canManageBuilding(data, r.building_id, userId);
  const canAdd =
    entity === "buildings" ||
    data.buildings.some((b) => canManageBuilding(data, b.id, userId));
  const formData = {
    ...data,
    buildings: data.buildings.filter((b) =>
      canManageBuilding(data, b.id, userId),
    ),
  };
  function openCreate(e: Entity) {
    setForm({ entity: e });
  }
  function openScan(row: Row) {
    setScan(row);
    navigate("/editor");
  }
  async function saved(row: Row) {
    const type = form?.entity;
    setForm(null);
    await refresh();
    setToast("Changes saved to your workspace.");
    if (type === "scans") openScan(row);
  }
  async function confirmDelete() {
    if (!deletion) return;
    setDeleting(true);
    try {
      await remove(deletion.entity, deletion.row.id);
      setDeletion(null);
      setDetail(null);
      await refresh();
      setToast("Record deleted.");
    } catch (e) {
      setError(message(e));
    } finally {
      setDeleting(false);
    }
  }
  const list = (
    entity === "buildings" ? filteredBuildings : data[entity].filter(matches)
  )
    .filter(
      (r) =>
        (floor === "all" || entity === "floors"
          ? floor === "all" || r.id === floor
          : entity === "scans"
            ? data.scan_floors.some(
                (a) => a.scan_id === r.id && a.floor_id === floor,
              )
            : r.floor_id === floor || entity === "companies") &&
        (status === "all" ||
          (entity === "spaces" ? spaceStatus(data, r) : r.status) === status) &&
        `${r.name || ""} ${t(String(r.name || ""))} ${r.description || ""} ${t(String(r.description || ""))} ${r.model_id || ""} ${r.office_number || ""} ${r.city || ""}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      entity === "floors"
        ? Number(a.display_order) - Number(b.display_order)
        : String(b.updated_at).localeCompare(String(a.updated_at)),
    );
  const activeScan =
    scan && matches(scan)
      ? data.scans.find((s) => s.id === scan.id)
      : data.scans.find(matches);
  return (
    <div className={`app ${collapsed ? "collapsed" : ""}`}>
      <a className="skip-link" href="#main">
        {t("Skip to content")}
      </a>
      {sidebar && (
        <button
          className="nav-scrim"
          aria-label={t("Close navigation")}
          onClick={() => setSidebar(false)}
        />
      )}
      <aside className={`sidebar ${sidebar ? "open" : ""}`}>
        <NavLink className="brand" to="/">
          <BrandLogo eager />
        </NavLink>
        <div className="workspace-switch">
          <div className="workspace-avatar">{t("S")}</div>
          <div>
            <strong>{t("My workspace")}</strong>
            <small>{WORKSPACE_ROLE}</small>
          </div>
          <ChevronDown size={14} />
        </div>
        <div className="nav-label">{t("WORKSPACE")}</div>
        <nav>
          {nav.map((n, i) => (
            <NavLink
              key={n.path}
              to={n.path}
              end={n.path === "/"}
              className={i === 7 ? "settings-link" : ""}
            >
              <n.icon size={19} />
              <span>{t(n.label)}</span>
              {n.path === "/scans" && data.scans.length > 0 && (
                <small>{data.scans.length}</small>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="spatial-note">
            <span className="mini-box">
              <Sparkles size={17} />
            </span>
            <strong>{t("See your spaces differently.")}</strong>
            <p>
              {t("Bring your portfolio to life with connected 3D experiences.")}
            </p>
            <button onClick={() => navigate("/scans")}>
              {t("Explore your scans")}
              <ArrowUpRight size={15} />
            </button>
          </div>
          <button className="profile" onClick={() => navigate("/settings")}>
            <span className="avatar">
              {(profile || session.user.email || "S")[0].toUpperCase()}
            </span>
            <span>
              <strong>{profile || t("My account")}</strong>
              <small>{session.user.email}</small>
            </span>
            <MoreHorizontal size={18} />
          </button>
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <div className="actions">
            <button
              className="icon-button desktop-collapse"
              aria-label={t("Collapse navigation")}
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeftClose size={19} />
            </button>
            <button
              className="icon-button mobile-menu"
              aria-label={t("Open navigation")}
              onClick={() => setSidebar(true)}
            >
              <Menu size={22} />
            </button>
            <span className="breadcrumb">
              {t("Workspace")}
              <ChevronRight size={13} /> <strong>{t(current.label)}</strong>
            </span>
          </div>
          <div className="actions">
            <ThemeSwitcher />
            <span className="private-label">
              <span className="live-dot" />
              {t("Private workspace")}
            </span>
            <button
              className="avatar small-avatar"
              onClick={() => navigate("/settings")}
              aria-label={t("Account settings")}
            >
              {(profile || session.user.email || "S")[0].toUpperCase()}
            </button>
          </div>
        </header>
        <main id="main">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {path === "overview"
                  ? t("YOUR PORTFOLIO, AT A GLANCE")
                  : t("YOUR CONNECTED WORKSPACE")}
              </div>
              <h1>
                {path === "overview"
                  ? t("A little perspective. A lot of possibility.")
                  : t(current.label)}
              </h1>
              <p>
                {path === "overview"
                  ? t("Every building, floor, and space. All in one place.")
                  : path === "editor"
                    ? t("Explore your real spaces. Make room for what’s next.")
                    : t("A clearer view of the {{value0}} in your portfolio.", {
                        value0: t(
                          entity === "scans" ? "3D experiences" : entity,
                        ),
                      })}
              </p>
            </div>
            {path !== "settings" && (
              <div className="heading-actions">
                {path === "overview" && (
                  <button
                    className="button secondary"
                    disabled={
                      !data.buildings.some((b) =>
                        canManageBuilding(data, b.id, userId),
                      )
                    }
                    onClick={() => openCreate("scans")}
                  >
                    <ScanLine size={16} />
                    {t("Add 3D Space")}
                  </button>
                )}
                {path !== "editor" && canAdd && (
                  <button
                    className="button primary"
                    onClick={() =>
                      openCreate(path === "overview" ? "buildings" : entity)
                    }
                  >
                    <Plus size={17} />
                    {t("Add")}{" "}
                    {t(path === "overview" ? "building" : names[entity])}
                  </button>
                )}
              </div>
            )}
          </div>
          {error && (
            <div className="error banner" role="alert">
              {t(error)}
              <button
                className="text-button"
                onClick={() => {
                  setLoading(true);
                  void refresh();
                }}
              >
                {t("Retry")}
              </button>
            </div>
          )}
          {path !== "settings" && (
            <div className="context-filters">
              <label>
                <Building2 size={15} />
                <select
                  aria-label={t("Filter by building")}
                  value={building}
                  onChange={(e) => {
                    setBuilding(e.target.value);
                    setFloor("all");
                  }}
                >
                  <option value="all">{t("All buildings")}</option>
                  {data.buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              {path !== "overview" && path !== "buildings" && (
                <label>
                  <Layers3 size={15} />
                  <select
                    aria-label={t("Filter by floor")}
                    value={floor}
                    onChange={(e) => setFloor(e.target.value)}
                  >
                    <option value="all">{t("All floors")}</option>
                    {data.floors.filter(matches).map((f) => (
                      <option key={f.id} value={f.id}>
                        {floorDisplayName(f)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <span className="context-note">
                {loading
                  ? t("Syncing workspace…")
                  : t("Connected to your portfolio")}
              </span>
            </div>
          )}
          {loading ? (
            <div
              className="skeleton-grid"
              aria-label={t("Loading portfolio")}
              role="status"
            >
              {[1, 2, 3, 4].map((i) => (
                <div className="skeleton" key={i} />
              ))}
            </div>
          ) : path === "overview" ? (
            <>
              <div className="stats-grid">
                {stats.map((s) => (
                  <button
                    className="stat-card"
                    key={s.label}
                    onClick={() => navigate(s.path)}
                  >
                    <span className="stat-label">
                      {t(s.label)}
                      <s.icon size={17} />
                    </span>
                    <strong>{s.value}</strong>
                    <span className="stat-sub">
                      {t(s.sub)}
                      <ArrowUpRight size={15} />
                    </span>
                  </button>
                ))}
              </div>
              <section className="portfolio-hero">
                <div>
                  <span className="eyebrow">
                    {t("YOUR SPACES. A NEW DIMENSION.")}
                  </span>
                  <h2>
                    {t("A real-world view.")}
                    <br />
                    {t("Without being there.")}
                  </h2>
                  <p>
                    {t("Connect your 3D Spaces to your buildings.")}
                    <br />
                    {t("Explore, organize, and manage every corner.")}
                  </p>
                  <button
                    className="button dark"
                    onClick={() => navigate("/scans")}
                  >
                    {t("Open 3D Space library")}
                    <ArrowRight size={16} />
                  </button>
                </div>
                <div className="building-art" aria-hidden="true">
                  <div className="art-grid" />
                  <div className="tower tower-one">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="tower tower-two">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="tower tower-three">
                    <i />
                    <i />
                    <i />
                  </div>
                  <span className="art-badge">
                    <Box size={16} />
                    {t("A connected perspective")}
                  </span>
                </div>
              </section>
              <div className="overview-columns">
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>{t("Your buildings")}</h2>
                      <p>{t("The places that make up your portfolio.")}</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => navigate("/buildings")}
                    >
                      {t("View all")}
                      <ArrowUpRight size={15} />
                    </button>
                  </div>
                  {filteredBuildings.length ? (
                    <div className="recent-buildings">
                      {filteredBuildings.slice(0, 3).map((b) => (
                        <button
                          key={b.id}
                          className="recent-building"
                          onClick={() => {
                            setBuilding(b.id);
                            navigate("/buildings");
                          }}
                        >
                          <span className="building-thumb">
                            <Building2 size={27} />
                          </span>
                          <span>
                            <strong>{b.name}</strong>
                            <small>
                              {[b.city, b.country].filter(Boolean).join(", ") ||
                                t("Address not added")}
                            </small>
                            <small>
                              {
                                data.floors.filter(
                                  (f) => f.building_id === b.id,
                                ).length
                              }{" "}
                              {t("floors ·")}{" "}
                              {
                                data.spaces.filter(
                                  (s) => s.building_id === b.id,
                                ).length
                              }{" "}
                              {t("spaces")}
                            </small>
                          </span>
                          <ChevronRight size={17} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <Empty
                      icon={Building2}
                      title={t("Your portfolio starts here")}
                      description="Add your first building, then organize the floors you manage."
                      action={
                        canAdd ? () => openCreate("buildings") : undefined
                      }
                      actionLabel="Add your first building"
                    />
                  )}
                </section>
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>{t("Space availability")}</h2>
                      <p>{t("Room for what’s next.")}</p>
                    </div>
                    <Compass size={19} />
                  </div>
                  <div className="occupancy-chart">
                    <div
                      className="donut"
                      style={{
                        background: `conic-gradient(#7863d9 0 ${spaces.length ? (occupied / spaces.length) * 100 : 0}%, #eeebf6 0 100%)`,
                      }}
                    >
                      <div>
                        <strong>
                          {spaces.length
                            ? Math.round((occupied / spaces.length) * 100)
                            : 0}
                          %
                        </strong>
                        <small>{t("occupied")}</small>
                      </div>
                    </div>
                    <div className="chart-legend">
                      <span>
                        <i className="dot purple" />
                        {t("Occupied")}
                        <strong>{occupied}</strong>
                      </span>
                      <span>
                        <i className="dot pale" />
                        {t("Available")}
                        <strong>
                          {
                            spaces.filter(
                              (s) => spaceStatus(data, s) === "Available",
                            ).length
                          }
                        </strong>
                      </span>
                      <span>
                        <i
                          className="dot"
                          style={{ background: "var(--occupancy-reserved)" }}
                        />
                        {t("Reserved")}
                        <strong>
                          {
                            spaces.filter(
                              (s) => spaceStatus(data, s) === "Reserved",
                            ).length
                          }
                        </strong>
                      </span>
                    </div>
                  </div>
                  <button
                    className="panel-footer"
                    onClick={() => navigate("/spaces")}
                  >
                    {t("Manage your spaces")}
                    <ArrowRight size={15} />
                  </button>
                </section>
              </div>
              <section className="panel activity-panel">
                <div className="section-heading">
                  <div>
                    <h2>{t("Recently updated spaces")}</h2>
                    <p>{t("The latest across your workspace.")}</p>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => navigate("/spaces")}
                  >
                    {t("All Spaces")}
                    <ArrowUpRight size={15} />
                  </button>
                </div>
                {spaces.length ? (
                  <div className="activity-list">
                    {[...spaces]
                      .sort((a, b) =>
                        String(b.updated_at).localeCompare(
                          String(a.updated_at),
                        ),
                      )
                      .slice(0, 4)
                      .map((s) => (
                        <button key={s.id} onClick={() => setDetail(s)}>
                          <span className="mini-box">
                            <DoorOpen size={17} />
                          </span>
                          <strong>{s.name}</strong>
                          <span>
                            {
                              data.buildings.find((b) => b.id === s.building_id)
                                ?.name
                            }
                          </span>
                          <span
                            className={`badge ${spaceStatus(data, s).toLowerCase()}`}
                          >
                            {t(occupancyStatusLabel(spaceStatus(data, s)))}
                          </span>
                          <ArrowUpRight size={16} />
                        </button>
                      ))}
                  </div>
                ) : (
                  <div className="empty-compact">
                    {t("Your spaces will appear here as your portfolio grows.")}
                  </div>
                )}
              </section>
              {data.scans.filter(matches).length > 0 && (
                <section className="panel">
                  <div className="section-heading">
                    <h2>{t("Quick access to saved 3D Spaces")}</h2>
                  </div>
                  <div className="scan-quick">
                    {data.scans
                      .filter(matches)
                      .slice(0, 4)
                      .map((s) => (
                        <button
                          className="button secondary"
                          key={s.id}
                          onClick={() => openScan(s)}
                        >
                          <ScanLine size={17} />
                          {s.name}
                          <ArrowUpRight size={15} />
                        </button>
                      ))}
                  </div>
                </section>
              )}
            </>
          ) : path === "settings" ? (
            <section className="panel settings-panel">
              <div className="appearance-setting">
                <div>
                  <h2>{t("Theme")}</h2>
                  <p className="muted">{t("Choose Light or Dark.")}</p>
                </div>
                <ThemeSwitcher />
              </div>
              <h2>{t("Superadmin profile")}</h2>
              <p className="muted">
                {t(
                  "Full control of your buildings, floors, scans, spaces, and companies.",
                )}
              </p>
              <div className="account-access">
                <span className="badge">{WORKSPACE_ROLE}</span>
                <span>{t("Your workspace uses one account type.")}</span>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setProfileBusy(true);
                  const { error } = await client()
                    .from("spatial_profiles")
                    .upsert({ id: userId, name: profile });
                  if (error) setError(message(error));
                  else setToast("Profile updated.");
                  setProfileBusy(false);
                }}
              >
                <label>
                  {t("Display name")}
                  <input
                    value={profile}
                    onChange={(e) => setProfile(e.target.value)}
                    maxLength={160}
                  />
                </label>
                <label>
                  {t("Email address")}
                  <input value={session.user.email} disabled />
                </label>
                <button className="button primary" disabled={profileBusy}>
                  {profileBusy ? t("Saving…") : t("Save profile")}
                </button>
              </form>
              <div className="connection">
                <span className="live-dot" />
                <div>
                  <strong>{t("Supabase connected")}</strong>
                  <p>{t("Connected to your private workspace")}</p>
                </div>
                <Check size={18} />
              </div>
              <div className="connection">
                <Box size={20} />
                <div>
                  <strong>{t("3D Viewer SDK")}</strong>
                  <p>
                    {import.meta.env.VITE_MATTERPORT_SDK_KEY
                      ? t(
                          "Application key configured. Test with an authorized model.",
                        )
                      : t(
                          "Awaiting your application key and authorized test model.",
                        )}
                  </p>
                </div>
              </div>
              <button
                className="button secondary"
                onClick={async () => {
                  const { error } = await client().auth.signOut();
                  if (error) setError(message(error));
                }}
              >
                {t("Sign out")}
                <LogOut size={16} />
              </button>
            </section>
          ) : path === "editor" ? (
            <>
              {data.scans.filter(matches).length ? (
                <>
                  <div className="scan-picker">
                    <label>
                      {t("Saved scan")}
                      <select
                        value={activeScan?.id || ""}
                        onChange={(e) =>
                          setScan(
                            data.scans.find((s) => s.id === e.target.value) ||
                              null,
                          )
                        }
                      >
                        {data.scans.filter(matches).map((s) => (
                          <option value={s.id} key={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {activeScan && editable(activeScan) && (
                      <button
                        className="button secondary small"
                        onClick={() =>
                          setForm({
                            entity: "spaces",
                            defaults: {
                              building_id: activeScan.building_id,
                              floor_id: data.scan_floors.find(
                                (s) => s.scan_id === activeScan.id,
                              )?.floor_id,
                            },
                          })
                        }
                      >
                        <Plus size={15} />
                        {t("Create space")}
                      </button>
                    )}
                  </div>
                  {activeScan && (
                    <Suspense
                      fallback={<div className="skeleton viewer-skeleton" />}
                    >
                      <MatterportViewer
                        key={activeScan.id}
                        scan={activeScan}
                        data={data}
                        editable={editable(activeScan)}
                        onRefresh={refresh}
                        onDetails={setDetail}
                      />
                    </Suspense>
                  )}
                </>
              ) : (
                <section className="panel">
                  <Empty
                    icon={Box}
                    title={t("Your next perspective is one 3D Space away")}
                    description="Save a 3D Tour URL to explore the original interactive 3D model and link your spaces."
                    action={canAdd ? () => openCreate("scans") : undefined}
                    actionLabel="Add 3D Space"
                  />
                </section>
              )}
            </>
          ) : (
            <>
              <section className="panel collection-panel">
                <div className="list-toolbar">
                  <div className="search-input">
                    <Search size={17} />
                    <input
                      placeholder={t("Search {{value0}}…", {
                        value0: t(entity),
                      })}
                      aria-label={t("Search {{value0}}", { value0: t(entity) })}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {query && (
                      <button
                        aria-label={t("Clear search")}
                        className="icon-button"
                        onClick={() => setQuery("")}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  <div className="actions">
                    {["spaces", "floors", "companies"].includes(entity) && (
                      <label className="status-select">
                        <SlidersHorizontal size={15} />
                        <select
                          aria-label={t("Filter status")}
                          value={status}
                          onChange={(e) => {
                            setStatus(e.target.value);
                            setPage(0);
                          }}
                        >
                          <option value="all">{t("All statuses")}</option>
                          {[
                            ...new Set(
                              data[entity].map((s) =>
                                entity === "spaces"
                                  ? spaceStatus(data, s)
                                  : String(s.status),
                              ),
                            ),
                          ].map((s) => (
                            <option key={s} value={s}>
                              {t(occupancyStatusLabel(s))}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <span className="muted count-label">
                      {list.length} {t(entity)}
                    </span>
                  </div>
                </div>
                {!list.length ? (
                  <Empty
                    icon={
                      entity === "buildings"
                        ? Building2
                        : entity === "scans"
                          ? ScanLine
                          : entity === "companies"
                            ? Users
                            : entity === "floors"
                              ? Layers3
                              : DoorOpen
                    }
                    title={
                      search || status !== "all"
                        ? t("No matching results")
                        : t("A fresh start for your {{value0}}", {
                            value0: entity,
                          })
                    }
                    description={
                      search
                        ? "Try another search or clear your filters."
                        : entity === "floors"
                          ? "Add just the floors you manage. No need to configure the whole building."
                          : entity === "scans"
                            ? "Save a 3D Tour URL once. Find your 3D Space here whenever you return."
                            : entity === "spaces"
                              ? "Create an office, desk zone, or meeting room. You can position a 3D marker later."
                              : `Add your first ${names[entity]} to get started.`
                    }
                    action={
                      canAdd && !search ? () => openCreate(entity) : undefined
                    }
                    actionLabel={`Add ${names[entity]}`}
                  />
                ) : (
                  <>
                    <div
                      className={
                        entity === "buildings" || entity === "scans"
                          ? "card-grid"
                          : "record-list"
                      }
                    >
                      {list.slice(page * 9, page * 9 + 9).map((row) => (
                        <article
                          className={`record-card ${entity}`}
                          key={row.id}
                        >
                          {(entity === "buildings" || entity === "scans") && (
                            <div
                              className={`card-visual ${entity === "scans" ? "scan-visual" : ""}`}
                            >
                              <PrivateImage
                                path={row.image as string}
                                alt={row.name || ""}
                              />
                              {entity === "scans" ? (
                                <>
                                  <ScanLine size={43} />
                                  <span>{t("3D SPACE")}</span>
                                </>
                              ) : (
                                <Building2 size={48} />
                              )}
                              <span className="visual-badge">
                                {entity === "buildings"
                                  ? t("PROPERTY")
                                  : t("3D SPACE")}
                              </span>
                            </div>
                          )}
                          <div className="record-main">
                            <div className="record-heading">
                              <button
                                className="record-title"
                                onClick={() =>
                                  entity === "scans"
                                    ? openScan(row)
                                    : setDetail(row)
                                }
                              >
                                {entity === "floors"
                                  ? floorDisplayName(row)
                                  : row.name}
                              </button>
                              {row.status && (
                                <span
                                  className={`badge ${(entity === "spaces" ? spaceStatus(data, row) : String(row.status)).toLowerCase()}`}
                                >
                                  {t(
                                    occupancyStatusLabel(
                                      entity === "spaces"
                                        ? spaceStatus(data, row)
                                        : String(row.status),
                                    ),
                                  )}
                                </span>
                              )}
                            </div>
                            <p>
                              {entity === "buildings" ? (
                                <>
                                  <MapPin size={13} />
                                  {[row.city, row.country]
                                    .filter(Boolean)
                                    .join(", ") || t("Address not added")}
                                </>
                              ) : entity === "scans" ? (
                                row.model_id
                              ) : entity === "spaces" ? (
                                t(
                                  "{{value0}} · {{value1}} people · {{value2}} m²",
                                  {
                                    value0: t(spaceTypeLabel(row.type)),
                                    value1: row.capacity,
                                    value2: row.area,
                                  },
                                )
                              ) : entity === "floors" ? (
                                t("Floor {{value0}} · order {{value1}}", {
                                  value0: row.floor_number,
                                  value1: row.display_order,
                                })
                              ) : row.contact_email ? (
                                String(row.contact_email)
                              ) : (
                                t("No contact email")
                              )}
                            </p>
                            {entity === "buildings" ? (
                              <div className="record-meta">
                                <span>
                                  <Layers3 size={14} />
                                  {
                                    data.floors.filter(
                                      (f) => f.building_id === row.id,
                                    ).length
                                  }{" "}
                                  {t("floors")}
                                </span>
                                <span>
                                  <DoorOpen size={14} />
                                  {
                                    data.spaces.filter(
                                      (s) => s.building_id === row.id,
                                    ).length
                                  }{" "}
                                  {t("spaces")}
                                </span>
                              </div>
                            ) : (
                              <small className="muted">
                                {
                                  data.buildings.find(
                                    (b) => b.id === row.building_id,
                                  )?.name
                                }
                                {entity === "scans"
                                  ? t(" · {{value0}} linked floors", {
                                      value0: data.scan_floors.filter(
                                        (f) => f.scan_id === row.id,
                                      ).length,
                                    })
                                  : ""}
                              </small>
                            )}
                            <div className="record-actions">
                              {entity === "buildings" ? (
                                <button
                                  className="text-button"
                                  onClick={() => {
                                    setBuilding(row.id);
                                    navigate("/floors");
                                  }}
                                >
                                  {t("Open floors")}
                                  <ArrowRight size={14} />
                                </button>
                              ) : entity === "scans" ? (
                                <button
                                  className="text-button"
                                  onClick={() => openScan(row)}
                                >
                                  {t("Open 3D Space")}
                                  <ArrowUpRight size={14} />
                                </button>
                              ) : (
                                <button
                                  className="text-button"
                                  onClick={() => setDetail(row)}
                                >
                                  {t("View Details")}
                                  <ArrowUpRight size={14} />
                                </button>
                              )}
                              {editable(row) && (
                                <div className="actions">
                                  <button
                                    className="text-button"
                                    onClick={() => setForm({ entity, row })}
                                  >
                                    {t("Edit")}
                                  </button>
                                  <button
                                    className="text-button danger"
                                    onClick={() => setDeletion({ entity, row })}
                                  >
                                    {t("Delete")}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                    <div className="pagination">
                      <span>
                        {t("Showing")}
                        {page * 9 + 1}–{Math.min(page * 9 + 9, list.length)}
                        {t("of")}
                        {list.length}
                      </span>
                      <div className="actions">
                        <button
                          className="icon-button"
                          disabled={!page}
                          aria-label={t("Previous page")}
                          onClick={() => setPage(page - 1)}
                        >
                          <ChevronLeft size={18} />
                        </button>
                        <span>
                          {page + 1} / {Math.max(1, Math.ceil(list.length / 9))}
                        </span>
                        <button
                          className="icon-button"
                          disabled={(page + 1) * 9 >= list.length}
                          aria-label={t("Next page")}
                          onClick={() => setPage(page + 1)}
                        >
                          <ChevronRight size={18} />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </section>
            </>
          )}
          <footer className="page-footer">
            <span>
              <BrandLogo className="footer-logo" />
            </span>
            <span>{t("A little more connected.")}</span>
          </footer>
        </main>
      </div>
      {form && (
        <EntityForm
          entity={form.entity}
          row={form.row}
          defaults={form.defaults}
          data={formData}
          userId={userId}
          buildingId={
            building === "all" ? formData.buildings[0]?.id || "" : building
          }
          floorId={floor === "all" ? undefined : floor}
          onClose={() => setForm(null)}
          onOptionsChanged={() => void refresh()}
          onSaved={saved}
        />
      )}
      {deletion && (
        <Modal
          title={t("Delete {{value0}}?", {
            value0: t(names[deletion.entity] || deletion.entity.slice(0, -1)),
          })}
          onClose={() => {
            if (!deleting) setDeletion(null);
          }}
        >
          <p className="delete-copy">
            {t("Delete “")}
            {deletion.entity === "floors"
              ? floorDisplayName(deletion.row)
              : String(
                  deletion.row.name || deletion.row.title || "this record",
                )}
            {t(
              "”? Related floors, associations, spaces, markers, and assignments may also be removed. This cannot be undone.",
            )}
          </p>
          <div className="form-actions">
            <button
              className="button secondary"
              onClick={() => setDeletion(null)}
              disabled={deleting}
            >
              {t("Cancel")}
            </button>
            <button
              className="button destructive"
              disabled={deleting}
              onClick={confirmDelete}
            >
              {deleting ? t("Deleting…") : t("Delete permanently")}
            </button>
          </div>
        </Modal>
      )}
      {detail && (
        <Details
          row={detail}
          data={data}
          editable={editable(detail)}
          onClose={() => setDetail(null)}
          onEdit={(entity, row) => {
            setDetail(null);
            setForm({ entity, row });
          }}
          onDelete={(entity, row) => setDeletion({ entity, row })}
          onNavigate={(target, bid, fid) => {
            setDetail(null);
            setBuilding(bid);
            setFloor(fid || "all");
            navigate(target);
          }}
          onAssign={() => {
            if (detail.building_id) setBuilding(detail.building_id);
            setDetail(null);
            setForm({
              entity: "occupancies",
              defaults: {
                building_id: detail.building_id,
                ...(data.spaces.some((s) => s.id === detail.id)
                  ? { space_id: detail.id }
                  : { company_id: detail.id }),
              },
            });
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {t(toast)}
        </div>
      )}
    </div>
  );
}
function Empty({
  icon: Icon,
  title,
  description,
  action,
  actionLabel,
}: {
  icon: typeof Building2;
  title: string;
  description: string;
  action?: () => void;
  actionLabel?: string;
}) {
  useTranslation();
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={27} />
      </span>
      <h3>{t(title)}</h3>
      <p>{t(description)}</p>
      {action && (
        <button className="button secondary" onClick={action}>
          <Plus size={16} />
          {actionLabel && t(actionLabel)}
        </button>
      )}
    </div>
  );
}
function PrivateImage({ path, alt }: { path?: string; alt: string }) {
  useTranslation();
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    setUrl("");
    if (path)
      client()
        .storage.from("spatial-images")
        .createSignedUrl(path, 300)
        .then(({ data }) => {
          if (active) setUrl(data?.signedUrl || "");
        });
    return () => {
      active = false;
    };
  }, [path]);
  return url ? <img src={url} alt={alt} loading="lazy" /> : null;
}
function Details({
  row,
  data,
  editable,
  onClose,
  onEdit,
  onDelete,
  onNavigate,
  onAssign,
}: {
  row: Row;
  data: Data;
  editable: boolean;
  onClose: () => void;
  onEdit: (entity: Entity, row: Row) => void;
  onDelete: (entity: Entity, row: Row) => void;
  onNavigate: (path: string, bid: string, fid?: string) => void;
  onAssign: () => void;
}) {
  useTranslation();
  const entity: Entity = data.buildings.some((b) => b.id === row.id)
    ? "buildings"
    : data.floors.some((f) => f.id === row.id)
      ? "floors"
      : data.companies.some((c) => c.id === row.id)
        ? "companies"
        : "spaces";
  const assignments = data.occupancies.filter((o) =>
    entity === "companies" ? o.company_id === row.id : o.space_id === row.id,
  );
  return (
    <Modal
      title={
        entity === "floors"
          ? floorDisplayName(row)
          : row.name || t("Space details")
      }
      onClose={onClose}
      drawer
    >
      <div className="detail-content">
        <span className="eyebrow">
          {entity === "spaces"
            ? t(spaceTypeLabel(row.type))
            : t(entity.slice(0, -1))}
        </span>
        <p>{t(String(row.description || "No description added."))}</p>
        <div className="detail-facts">
          {Object.entries(row)
            .filter(
              ([k, v]) =>
                ![
                  "id",
                  "building_id",
                  "owner_id",
                  "created_at",
                  "updated_at",
                  "name",
                  "description",
                  "photos",
                  "image",
                  "logo",
                  "amenities",
                ].includes(k) && v !== null,
            )
            .map(([k, v]) => (
              <div key={k}>
                <span>{t(fieldLabel(k))}</span>
                <strong>
                  {k === "floor_id"
                    ? floorDisplayName(data.floors.find((f) => f.id === v))
                    : k === "type" && entity === "spaces"
                      ? t(spaceTypeLabel(v))
                      : ["status", "category", "review_status"].includes(k)
                        ? t(String(v))
                        : typeof v === "boolean"
                          ? t(v ? "Yes" : "No")
                          : String(v)}
                </strong>
              </div>
            ))}
        </div>
        {Array.isArray(row.amenities) && (
          <div className="amenities">
            {(row.amenities as string[]).map((a) => (
              <span className="badge" key={a}>
                {t(a)}
              </span>
            ))}
          </div>
        )}
        {((row.photos as string[]) || [row.image || row.logo])
          .filter(Boolean)
          .map((p) => (
            <div className="detail-photo" key={p as string}>
              <PrivateImage path={p as string} alt={row.name || ""} />
            </div>
          ))}
        {entity === "buildings" && (
          <div className="detail-links">
            <button
              className="button secondary"
              onClick={() => onNavigate("/floors", row.id)}
            >
              {t("Manage floors")}
              <ArrowRight size={16} />
            </button>
            <button
              className="button secondary"
              onClick={() => onNavigate("/scans", row.id)}
            >
              {t("View saved 3D Spaces")}
              <ScanLine size={16} />
            </button>
          </div>
        )}
        {entity === "floors" && (
          <div className="detail-links">
            <button
              className="button secondary"
              onClick={() =>
                onNavigate("/scans", String(row.building_id), row.id)
              }
            >
              {t("View floor scans")}
            </button>
            <button
              className="button secondary"
              onClick={() =>
                onNavigate("/spaces", String(row.building_id), row.id)
              }
            >
              {t("View floor spaces")}
            </button>
          </div>
        )}
        {["spaces", "companies"].includes(entity) && (
          <section>
            <h3>{t("Company assignments")}</h3>
            {assignments.length ? (
              assignments.map((o) => (
                <div className="assignment" key={o.id}>
                  <strong>
                    {entity === "companies"
                      ? data.spaces.find((s) => s.id === o.space_id)?.name
                      : data.companies.find((c) => c.id === o.company_id)?.name}
                  </strong>
                  <p>
                    {String(o.starts_on)} → {String(o.ends_on || "Ongoing")}
                  </p>
                  {editable && (
                    <div className="actions">
                      <button
                        className="text-button"
                        onClick={() => onEdit("occupancies", o)}
                      >
                        {t("Edit dates")}
                      </button>
                      <button
                        className="text-button danger"
                        onClick={() => onDelete("occupancies", o)}
                      >
                        {t("Remove assignment")}
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="muted">{t("No company assignments yet.")}</p>
            )}
            {editable && (
              <button className="button secondary" onClick={onAssign}>
                <Plus size={15} />
                {t("Assign company")}
              </button>
            )}
          </section>
        )}
        {entity === "spaces" && (
          <section>
            <h3>{t("3D markers")}</h3>
            {data.markers
              .filter((m) => m.space_id === row.id)
              .map((m) => (
                <div className="assignment" key={m.id}>
                  <strong>{m.title as string}</strong>
                  <p>
                    {m.visible ? t("Visible") : t("Hidden")} ·{" "}
                    {data.scans.find((s) => s.id === m.scan_id)?.name}
                  </p>
                  {editable && (
                    <div className="actions">
                      <button
                        className="text-button"
                        onClick={() => onEdit("markers", m)}
                      >
                        {t("Edit marker")}
                      </button>
                      <button
                        className="text-button danger"
                        onClick={() => onDelete("markers", m)}
                      >
                        {t("Delete marker")}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            {!data.markers.some((m) => m.space_id === row.id) && (
              <p className="muted">
                {t(
                  "No marker placed. Open an associated 3D Space in Space Explorer to position this space.",
                )}
              </p>
            )}
          </section>
        )}
        {editable && (
          <div className="form-actions">
            <button
              className="button secondary"
              onClick={() => onDelete(entity, row)}
            >
              {t("Delete")}
            </button>
            <button
              className="button primary"
              onClick={() => onEdit(entity, row)}
            >
              {t("Edit")}
              {t(names[entity])}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
