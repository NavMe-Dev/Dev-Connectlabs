import { spaceCompany } from "../lib/data";
import { t, useTranslation } from "../i18n";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  MapPin,
  MoreVertical,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import {
  roomLabel,
  spaceAssignment,
  spaceStatus,
  type Data,
} from "../lib/data";
import {
  occupancyColors,
  occupancyStatusLabel,
  type OccupancyStatus,
} from "../lib/occupancy";
import { roomViewpoint } from "../lib/room-navigation";
import {
  ALL_CATEGORIES,
  filterDiscoverableSpaces,
  searchMatchesText,
  type SpaceCategoryFilter,
} from "../lib/space-categories";
import { AMENITIES_FILTER } from "../lib/space-discovery";
import {
  adminSpaceCategory,
  adminSpaceCategoryLabel,
  adminSpaceCategoryOptions,
  adminSpaceStatusLabel,
  adminSpaceStatusOptions,
} from "../lib/admin-space-filters";
import type { Row } from "../lib/types";
import { spaceAreaLabel, spaceAreaSquareFeet } from "../lib/space-area";
import { equipmentForAdminSpace, equipmentSearchText } from "../lib/equipment";
import { SpaceEquipmentAccordion } from "./SpaceEquipmentAccordion";
import { CompactSpaceRow } from "./CompactSpaceRow";
import { NativeEquipmentList } from "./NativeEquipmentList";
import "./VisitorSpaceSearch.css";
import "./RoomNavigatorSearch.css";

export function filterAdminNavigatorSpaces(
  spaces: Row[],
  data: Data,
  {
    category,
    status,
    query,
  }: { category: SpaceCategoryFilter; status: string; query: string },
) {
  return filterDiscoverableSpaces(spaces, {
    query,
    category: ALL_CATEGORIES,
    status: category === AMENITIES_FILTER ? "All" : status,
    getStatus: (space) => spaceStatus(data, space),
    getCompany: (space) => {
      const assignment = spaceAssignment(data, space);
      const company = data.companies.find(
        (candidate) => candidate.id === assignment?.company_id,
      );
      return [
        company?.name,
        company?.description,
        company?.contact_name,
        company?.contact_email,
        company?.contact_phone,
        company?.website,
      ]
        .filter(Boolean)
        .join(" ");
    },
    getEquipment: (space) =>
      equipmentSearchText(equipmentForAdminSpace(data, space.id)),
  }).filter(
    (space) =>
      category === ALL_CATEGORIES || adminSpaceCategory(space) === category,
  );
}
const roomNumberCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function naturalRoomSort(a: Row, b: Row) {
  return roomNumberCollator.compare(
    String(a.office_number || ""),
    String(b.office_number || ""),
  );
}

export function RoomNavigator({
  open,
  tab,
  onTab,
  equipmentTabRef,
  data,
  scan,
  spaces,
  matchingSpaces,
  archivedSpaces,
  category,
  filter,
  query,
  selectedSpaceId,
  editable,
  onToggle,
  onCategory,
  onFilter,
  onQuery,
  onSelect,
  onDetails,
  onSetViewpoint,
  onLifecycle,
  onEquipmentSelect,
  nativeEquipment = [],
  showToggle = true,
  onNativeEquipmentSelect,
  onEditEquipment,
  selectedEquipmentId,
  globalSearch,
  globalSearchActive = false,
}: {
  open: boolean;
  tab: "spaces" | "equipment";
  onTab: (tab: "spaces" | "equipment") => void;
  equipmentTabRef: Ref<HTMLButtonElement>;
  data: Data;
  scan: Row;
  spaces: Row[];
  matchingSpaces: Row[];
  archivedSpaces: Row[];
  category: SpaceCategoryFilter;
  filter: string;
  query: string;
  selectedSpaceId: string;
  editable: boolean;
  onToggle: () => void;
  onCategory: (category: SpaceCategoryFilter) => void;
  onFilter: (filter: string) => void;
  onQuery: (query: string) => void;
  onSelect: (space: Row) => void;
  onDetails: (space: Row) => void;
  onSetViewpoint: (space: Row) => void;
  onLifecycle: (space: Row, mode: "delete" | "restore") => void;
  onEquipmentSelect?: (space: Row, equipment: Row) => void;
  nativeEquipment?: Row[];
  showToggle?: boolean;
  onNativeEquipmentSelect?: (equipment: Row) => void;
  onEditEquipment?: (equipment: Row) => void;
  selectedEquipmentId?: string;
  globalSearch?: ReactNode;
  globalSearchActive?: boolean;
}) {
  useTranslation();
  const selectedRef = useRef<HTMLLIElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const actionTriggerRef = useRef<HTMLButtonElement>(null);
  const menuAnchorTopRef = useRef(0);
  const [actionMenuId, setActionMenuId] = useState<string | null>(null);
  const [menuTop, setMenuTop] = useState(0);
  const typeLabelId = useId();
  const statusLabelId = useId();
  const visible = useMemo(
    () => [...matchingSpaces].sort(naturalRoomSort),
    [matchingSpaces],
  );
  const categories = adminSpaceCategoryOptions(spaces, data, scan.building_id);
  const categoryLabel = (value: string) => t(adminSpaceCategoryLabel(value));
  const statusLabel = (value: string) => t(adminSpaceStatusLabel(value));
  const companyRooms = new Map<string, Row[]>();
  for (const space of spaces) {
    const companyId = spaceAssignment(data, space)?.company_id;
    if (!companyId) continue;
    const rooms = companyRooms.get(String(companyId)) || [];
    rooms.push(space);
    companyRooms.set(String(companyId), rooms);
  }
  const matchedCompanies = query.trim()
    ? data.companies.filter(
        (company) =>
          (company.building_id === scan.building_id ||
            companyRooms.has(String(company.id))) &&
          searchMatchesText(
            [
              company.name,
              company.description,
              company.public_display_name,
              company.contact_name,
              company.contact_email,
              company.contact_phone,
              company.website,
            ]
              .filter(Boolean)
              .map(String)
              .join(" "),
            query,
          ),
      )
    : [];
  useLayoutEffect(() => {
    if (open && contentRef.current) contentRef.current.scrollTop = 0;
  }, [open, tab, category, filter, query, scan.id]);

  const previousSelectedSpaceId = useRef(selectedSpaceId);
  useLayoutEffect(() => {
    const selectionChanged =
      previousSelectedSpaceId.current !== selectedSpaceId;
    previousSelectedSpaceId.current = selectedSpaceId;
    if (open && selectionChanged && selectedSpaceId)
      selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [open, selectedSpaceId]);

  const menuSpace = open
    ? visible.find((space) => space.id === actionMenuId)
    : undefined;

  useEffect(() => {
    setActionMenuId(null);
  }, [open, filter, query, category, tab, scan.id]);

  useLayoutEffect(() => {
    if (!actionMenuId) return;
    const panelElement = panelRef.current;
    const panel = panelElement?.getBoundingClientRect();
    const trigger = actionTriggerRef.current?.getBoundingClientRect();
    const menu = menuRef.current;
    const list = listRef.current?.getBoundingClientRect();
    if (!panelElement || !panel || !trigger || !menu || !list) return;
    const panelScroll = panelElement.scrollTop;
    menuAnchorTopRef.current = trigger.top;
    // Anchor to the action button, flipping upward near the panel's bottom.
    // The menu sits outside the scrolling list so it never enlarges a card.
    const minTop = panelScroll + Math.max(12, list.top - panel.top + 4);
    // Compact sheets expand for actions. On especially short viewports, keep
    // the remaining menu scrollable instead of covering the search controls.
    menu.style.maxHeight = `${Math.max(0, panel.height - (minTop - panelScroll) - 12)}px`;
    const maxTop = panelScroll + panel.height - menu.offsetHeight - 12;
    const below = panelScroll + trigger.bottom - panel.top + 6;
    const above = panelScroll + trigger.top - panel.top - menu.offsetHeight - 6;
    setMenuTop(
      Math.min(maxTop, Math.max(minTop, below <= maxTop ? below : above)),
    );
    menu
      .querySelector<HTMLButtonElement>("button")
      ?.focus({ preventScroll: true });
  }, [actionMenuId]);

  useEffect(() => {
    if (!actionMenuId) return;
    const dismissOutside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !menuRef.current?.contains(event.target) &&
        !actionTriggerRef.current?.contains(event.target)
      )
        setActionMenuId(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      actionTriggerRef.current?.focus({ preventScroll: true });
      setActionMenuId(null);
    };
    const dismiss = () => setActionMenuId(null);
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [actionMenuId]);

  return (
    <>
      {showToggle && (
        <button
          className="spaces-navigator-toggle"
          aria-label={t("Search spaces")}
          aria-expanded={open}
          aria-controls="spaces-navigator"
          onClick={() => {
            if (!open) onToggle();
          }}
        >
          {open ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
          <span>{t("Spaces")}</span>
        </button>
      )}
      <aside
        ref={panelRef}
        id="spaces-navigator"
        className="spaces-navigator experience-spaces experience-discovery admin-experience-discovery"
        aria-label={t("Spaces")}
        aria-hidden={!open}
        data-open={open}
        data-actions-open={Boolean(menuSpace)}
        data-global-search-active={globalSearchActive}
        onScroll={(event) => {
          if (event.target === event.currentTarget && actionMenuId)
            setActionMenuId(null);
        }}
      >
        <header>
          <div>
            <span className="eyebrow">{t("Room Navigator")}</span>
            <h2>{t("Spaces")}</h2>
          </div>
          <button
            className="icon-button experience-spaces-close"
            aria-label={t("Close Spaces")}
            onClick={onToggle}
          >
            <X size={17} />
          </button>
        </header>
        {globalSearch && (
          <div className="admin-global-search">{globalSearch}</div>
        )}
        <div
          className="spaces-navigator-filters admin-space-search-tabs discovery-views"
          role="group"
          aria-label={t("Browse spaces or equipment")}
        >
          <button
            type="button"
            data-content-filter="spaces"
            aria-label={t("Spaces")}
            aria-pressed={tab === "spaces"}
            onClick={() => onTab("spaces")}
          >
            {t("Spaces")}
            <span>{spaces.length}</span>
          </button>
          <button
            ref={equipmentTabRef}
            type="button"
            data-content-filter="equipment"
            aria-label={t("Equipment")}
            aria-pressed={tab === "equipment"}
            onClick={() => onTab("equipment")}
          >
            {t("Equipment")}
            <span>{nativeEquipment.length}</span>
          </button>
        </div>
        {tab === "spaces" && (
          <>
            <div
              className="visitor-space-search"
              role="group"
              aria-label={t("Space and equipment filters")}
            >
              <div className="visitor-space-search-bar">
                <label className="visitor-space-search-field">
                  <span id={typeLabelId}>{t("Space type")}</span>
                  <strong aria-hidden="true">{categoryLabel(category)}</strong>
                  <ChevronDown size={14} aria-hidden="true" />
                  <select
                    aria-labelledby={typeLabelId}
                    value={category}
                    onChange={(event) => onCategory(event.target.value)}
                  >
                    {categories.map((item) => (
                      <option key={item} value={item}>
                        {categoryLabel(item)}
                      </option>
                    ))}
                  </select>
                </label>
                {category !== AMENITIES_FILTER && (
                  <label className="visitor-space-search-field">
                    <span id={statusLabelId}>{t("Occupancy status")}</span>
                    <strong aria-hidden="true">{statusLabel(filter)}</strong>
                    <ChevronDown size={14} aria-hidden="true" />
                    <select
                      aria-labelledby={statusLabelId}
                      value={filter}
                      onChange={(event) => onFilter(event.target.value)}
                    >
                      {adminSpaceStatusOptions.map((item) => (
                        <option key={item} value={item}>
                          {statusLabel(item)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </div>
            <div className="spaces-navigator-count admin-space-results-toolbar discovery-results-toolbar">
              <span role="status">
                {t("spaceMatches", {
                  count: visible.length,
                  total: spaces.length,
                })}
              </span>
              <button
                type="button"
                className="visitor-space-search-clear"
                onClick={() => {
                  onQuery("");
                  onFilter("All");
                  onCategory(ALL_CATEGORIES);
                }}
              >
                {t("Clear")}
              </button>
            </div>
          </>
        )}
        {matchedCompanies.length > 0 && (
          <div
            className="spaces-global-results"
            aria-label={t("Search results")}
          >
            <section
              className="spaces-global-result-group"
              aria-label={t("Companies")}
            >
              <h3>{t("Companies")}</h3>
              {matchedCompanies.map((company) => {
                const rooms = companyRooms.get(String(company.id)) || [];
                return (
                  <article key={company.id} className="spaces-global-company">
                    <strong>{String(company.name || "")}</strong>
                    {company.description && (
                      <small>{t(String(company.description))}</small>
                    )}
                    {rooms.length > 0 && (
                      <div>
                        {rooms.map((room) => (
                          <button
                            type="button"
                            key={room.id}
                            onClick={() => onSelect(room)}
                          >
                            {roomLabel(room)}
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          </div>
        )}
        <div
          ref={contentRef}
          className="spaces-navigator-content search-results-scroll"
          onScroll={() => {
            const trigger = actionTriggerRef.current;
            if (
              actionMenuId &&
              trigger &&
              Math.abs(
                trigger.getBoundingClientRect().top - menuAnchorTopRef.current,
              ) > 1
            )
              setActionMenuId(null);
          }}
        >
          {nativeEquipment.length > 0 && (
            <section
              className="spaces-navigator-equipment-results"
              hidden={tab !== "equipment"}
              aria-label={t("Equipment")}
            >
              <h3>
                {t("Equipment assets")} <span>{nativeEquipment.length}</span>
              </h3>
              <NativeEquipmentList
                items={nativeEquipment}
                query={query}
                admin={editable}
                selectedId={selectedEquipmentId}
                onEdit={onEditEquipment}
                onSelect={(item) => onNativeEquipmentSelect?.(item)}
              />
            </section>
          )}
          <h3
            className="spaces-navigator-list-heading"
            hidden={tab !== "spaces"}
          >
            {t("Spaces")}
          </h3>
          <ul
            ref={listRef}
            className="spaces-navigator-list experience-spaces-list"
            hidden={tab !== "spaces"}
          >
            {visible.map((space) => {
              const status = spaceStatus(data, space);
              const assignment = spaceAssignment(data, space);
              const company = spaceCompany(data, space);
              const selected = selectedSpaceId === space.id;
              const hasViewpoint = !!roomViewpoint(data, scan, space.id);
              const equipment = equipmentForAdminSpace(data, space.id);
              return (
                <li
                  key={space.id}
                  ref={selected ? selectedRef : undefined}
                  className={`space-card${selected ? " selected is-selected" : ""}`}
                  data-space-id={space.id}
                  style={
                    {
                      "--room-status-color": occupancyColors[status],
                    } as CSSProperties
                  }
                >
                  <div className="space-card-header">
                    <button
                      className="spaces-navigator-room"
                      aria-pressed={selected}
                      aria-label={t("Go to room {{value0}} · {{value1}}", {
                        value0: space.office_number,
                        value1: occupancyStatusLabel(status),
                      })}
                      onClick={() => onSelect(space)}
                    >
                      <CompactSpaceRow
                        status={occupancyStatusLabel(status)}
                        room={roomLabel(space)}
                        company={company?.name}
                        area={
                          spaceAreaSquareFeet(space) === null
                            ? ""
                            : spaceAreaLabel(space)
                        }
                        color={occupancyColors[status]}
                        trailing={
                          <MapPin
                            size={15}
                            aria-label={
                              hasViewpoint
                                ? t("Viewpoint saved")
                                : t("Viewpoint not set")
                            }
                          />
                        }
                      />
                    </button>
                    <div className="spaces-navigator-actions">
                      <button
                        className="icon-button spaces-card-menu-trigger"
                        aria-label={t("Space actions for {{value0}}", {
                          value0: roomLabel(space),
                        })}
                        aria-haspopup="menu"
                        aria-expanded={actionMenuId === space.id}
                        aria-controls={
                          actionMenuId === space.id
                            ? "space-actions-menu"
                            : undefined
                        }
                        onClick={(event) => {
                          actionTriggerRef.current = event.currentTarget;
                          setActionMenuId((current) =>
                            current === space.id ? null : space.id,
                          );
                        }}
                      >
                        <MoreVertical size={16} />
                      </button>
                    </div>
                  </div>
                  <SpaceEquipmentAccordion
                    items={equipment}
                    room={roomLabel(space)}
                    className="spaces-navigator-equipment"
                    onSelect={(item) => onEquipmentSelect?.(space, item)}
                  />
                  {selected && !hasViewpoint && (
                    <div className="spaces-navigator-secondary">
                      {editable ? (
                        <button
                          className="text-button"
                          onClick={() => onSetViewpoint(space)}
                        >
                          <MapPin size={13} />
                          {t("Set Room Viewpoint")}
                        </button>
                      ) : (
                        <small>{t("Navigation is not configured.")}</small>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        {menuSpace && (
          <div
            ref={menuRef}
            id="space-actions-menu"
            className="spaces-card-menu"
            role="menu"
            aria-label={t("Actions for {{value0}}", {
              value0: roomLabel(menuSpace),
            })}
            style={{ top: menuTop }}
            onKeyDown={(event) => {
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "button",
                ),
              );
              const index = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                event.key === "ArrowDown"
                  ? (index + 1) % items.length
                  : event.key === "ArrowUp"
                    ? (index - 1 + items.length) % items.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? items.length - 1
                        : -1;
              if (next < 0) return;
              event.preventDefault();
              items[next]?.focus();
            }}
          >
            <button
              role="menuitem"
              aria-label={t("View details")}
              onClick={() => {
                setActionMenuId(null);
                onDetails(menuSpace);
              }}
            >
              <Eye size={15} />
              {t("View Details")}
            </button>
            <button
              role="menuitem"
              aria-label={t("Edit space")}
              onClick={() => {
                setActionMenuId(null);
                onDetails(menuSpace);
              }}
            >
              <Pencil size={15} />
              {t("Edit Space")}
            </button>
            {editable && (
              <button
                role="menuitem"
                aria-label={t("Delete space")}
                className="danger-text"
                onClick={() => {
                  setActionMenuId(null);
                  onLifecycle(menuSpace, "delete");
                }}
              >
                <Trash2 size={15} />
                {t("Delete Space")}
              </button>
            )}
          </div>
        )}
        {tab === "spaces" && !visible.length && !query.trim() && (
          <p className="spaces-navigator-empty">
            {t("No matching registered spaces.")}
          </p>
        )}
        {tab === "spaces" && editable && archivedSpaces.length > 0 && (
          <details className="archived-spaces">
            <summary>
              {t("Archived Spaces (")}
              {archivedSpaces.length})
            </summary>
            <ul>
              {[...archivedSpaces].sort(naturalRoomSort).map((space) => (
                <li key={space.id}>
                  <span>
                    <strong>{roomLabel(space)}</strong>
                    <small>
                      {spaceAreaLabel(space)}
                      {t("· Archived")}
                    </small>
                  </span>
                  <button
                    className="button secondary small"
                    onClick={() => onLifecycle(space, "restore")}
                  >
                    <RotateCcw size={14} />
                    {t("Restore")}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </aside>
    </>
  );
}
