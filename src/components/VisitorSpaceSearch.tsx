import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "lucide-react";
import { t, useTranslation } from "../i18n";
import {
  visitorSearchStatuses,
  visitorSpaceTypes,
  selectedVisitorStatuses,
  selectedVisitorTypes,
  type VisitorSearchSelection,
  type VisitorSearchStatus,
  type VisitorSpaceType,
} from "../lib/visitor-search";
import "./VisitorSpaceSearch.css";

const spaceTypes = {
  all: "All spaces",
  labs: "Labs",
  equipment: "Equipment spaces",
  offices: "Offices",
  shared: "Shared spaces",
  amenities: "Amenities",
  support: "Support / circulation",
} satisfies Record<VisitorSpaceType, string>;

const statuses = {
  all: "All statuses",
  Available: "Available",
  Occupied: "Occupied",
  Reserved: "Reserved",
  Common: "Common",
  Unknown: "Not specified",
} satisfies Record<VisitorSearchStatus, string>;

const resultSummaries = {
  all: {
    all: "All spaces",
    Available: "Available spaces",
    Occupied: "Occupied spaces",
    Reserved: "Reserved spaces",
  },
  labs: {
    all: "All labs",
    Available: "Available labs",
    Occupied: "Occupied labs",
    Reserved: "Reserved labs",
  },
  equipment: {
    all: "All equipment spaces",
    Available: "Available equipment spaces",
    Occupied: "Occupied equipment spaces",
    Reserved: "Reserved equipment spaces",
  },
  offices: {
    all: "All offices",
    Available: "Available offices",
    Occupied: "Occupied offices",
    Reserved: "Reserved offices",
  },
  shared: {
    all: "All shared spaces",
    Available: "Available shared spaces",
    Occupied: "Occupied shared spaces",
    Reserved: "Reserved shared spaces",
  },
} satisfies Record<
  Exclude<VisitorSpaceType, "amenities" | "support">,
  Record<Exclude<VisitorSearchStatus, "Common" | "Unknown">, string>
>;

export function visitorSearchSummary(selection: VisitorSearchSelection) {
  const { type, status } = selection;
  const types = selectedVisitorTypes(selection);
  const statusesSelected = selectedVisitorStatuses(selection);
  if (types.length === 1 && types[0] === "amenities") return t("Amenities");
  if (types.length > 1 || statusesSelected.length > 1)
    return `${types.length ? types.map((item) => t(spaceTypes[item])).join(" + ") : t("All spaces")}${statusesSelected.length ? ` · ${statusesSelected.map((item) => t(statuses[item])).join(" + ")}` : ""}`;
  if (type === "support" || status === "Common" || status === "Unknown")
    return `${t(spaceTypes[type])}${status === "all" ? "" : ` · ${t(statuses[status])}`}`;
  return t(type === "amenities" ? "Amenities" : resultSummaries[type][status]);
}

export function VisitorSpaceSearch({
  selection,
  onTypesChange,
  onStatusesChange,
}: {
  selection: VisitorSearchSelection;
  onTypesChange: (types: readonly VisitorSpaceType[]) => void;
  onStatusesChange: (statuses: readonly VisitorSearchStatus[]) => void;
}) {
  useTranslation();
  const [open, setOpen] = useState<"type" | "status" | null>(null);
  const typeTrigger = useRef<HTMLButtonElement>(null);
  const statusTrigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 320 });
  const selectedTypes = selectedVisitorTypes(selection);
  const selectedStatuses = selectedVisitorStatuses(selection);
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = (open === "type" ? typeTrigger : statusTrigger).current;
    const updatePosition = () => {
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(296, window.innerWidth - 24);
      const height = dialog.current?.offsetHeight || 0;
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      setPosition({
        top:
          below >= height || below >= above
            ? Math.max(
                12,
                Math.min(rect.bottom + 4, window.innerHeight - height - 12),
              )
            : Math.max(12, rect.top - height - 4),
        left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
        width,
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    dialog.current?.querySelector<HTMLInputElement>("input")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
      if (event.key === "Tab" && dialog.current) {
        const focusable = [
          ...dialog.current.querySelectorAll<HTMLElement>("button, input"),
        ];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      (open === "type" ? typeTrigger : statusTrigger).current?.focus();
    };
  }, [open]);
  const toggleType = (type: VisitorSpaceType) =>
    onTypesChange(
      selectedTypes.includes(type)
        ? selectedTypes.filter((item) => item !== type)
        : [...selectedTypes, type],
    );
  const toggleStatus = (status: VisitorSearchStatus) =>
    onStatusesChange(
      selectedStatuses.includes(status)
        ? selectedStatuses.filter((item) => item !== status)
        : [...selectedStatuses, status],
    );
  return (
    <>
      <div
        className="visitor-space-search"
        role="group"
        aria-label={t("Search spaces")}
      >
        <span className="sr-only" aria-live="polite">
          {visitorSearchSummary(selection)}
        </span>
        <div className="visitor-space-search-bar">
          <div className="visitor-space-search-control">
            <button
              ref={typeTrigger}
              type="button"
              className="visitor-space-search-field"
              aria-expanded={open === "type"}
              aria-haspopup="dialog"
              onClick={() => setOpen(open === "type" ? null : "type")}
            >
              <span>{t("Space type")}</span>
              <strong>
                {selectedTypes.length > 1
                  ? selectedTypes.map((item) => t(spaceTypes[item])).join(" + ")
                  : t(spaceTypes[selection.type])}
              </strong>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </div>
          {!(
            selectedTypes.length === 1 && selectedTypes[0] === "amenities"
          ) && (
            <div className="visitor-space-search-control">
              <button
                ref={statusTrigger}
                type="button"
                className="visitor-space-search-field"
                aria-expanded={open === "status"}
                aria-haspopup="dialog"
                onClick={() => setOpen(open === "status" ? null : "status")}
              >
                <span>{t("Occupancy status")}</span>
                <strong>
                  {selectedStatuses.length > 1
                    ? selectedStatuses
                        .map((item) => t(statuses[item]))
                        .join(" + ")
                    : t(statuses[selection.status])}
                </strong>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
      {open &&
        createPortal(
          <div
            className="visitor-space-multi-backdrop"
            onClick={(event) => {
              if (event.target === event.currentTarget) setOpen(null);
            }}
          >
            <div
              ref={dialog}
              className="visitor-space-multi-dialog"
              style={position}
              role="dialog"
              aria-modal="true"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setOpen(null);
                }
              }}
              aria-label={t(
                open === "type" ? "Space type" : "Occupancy status",
              )}
            >
              <header>
                <strong>
                  {t(open === "type" ? "Space type" : "Occupancy status")}
                </strong>
                <button
                  type="button"
                  aria-label={t("Close")}
                  onClick={() => setOpen(null)}
                >
                  <X size={20} />
                </button>
              </header>
              <div className="visitor-space-multi-options">
                <label>
                  <input
                    type="checkbox"
                    checked={
                      open === "type"
                        ? !selectedTypes.length
                        : !selectedStatuses.length
                    }
                    onChange={() =>
                      open === "type" ? onTypesChange([]) : onStatusesChange([])
                    }
                  />
                  {t(open === "type" ? "All spaces" : "All statuses")}
                </label>
                {(open === "type"
                  ? visitorSpaceTypes.filter((item) => item !== "all")
                  : visitorSearchStatuses.filter((item) => item !== "all")
                ).map((value) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      checked={
                        open === "type"
                          ? selectedTypes.includes(value as VisitorSpaceType)
                          : selectedStatuses.includes(
                              value as VisitorSearchStatus,
                            )
                      }
                      onChange={() =>
                        open === "type"
                          ? toggleType(value as VisitorSpaceType)
                          : toggleStatus(value as VisitorSearchStatus)
                      }
                    />
                    {t(
                      open === "type"
                        ? spaceTypes[value as VisitorSpaceType]
                        : statuses[value as VisitorSearchStatus],
                    )}
                  </label>
                ))}
              </div>
            </div>
          </div>,
          document.fullscreenElement || document.body,
        )}
    </>
  );
}
