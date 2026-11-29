import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Crosshair,
  Pencil,
  Plus,
  Search,
  Wrench,
} from "lucide-react";
import { t, useTranslation } from "../i18n";
import { client, message } from "../lib/client";
import type { Data } from "../lib/data";
import type { Row } from "../lib/types";
import {
  equipmentDescriptionFields,
  equipmentLabel,
  hasEquipmentPosition,
} from "../lib/equipment";
import {
  equipmentIsPublic,
  equipmentPublicationBlocker,
} from "../lib/equipment-publication";
import { equipmentAppMetadata } from "./EquipmentEditor";
import { equipmentViewpoint } from "../lib/equipment-viewpoint";
import { Modal } from "./Dialog";
import "./EquipmentManagement.css";

export function EquipmentManagement({
  data,
  scan,
  suspended,
  onClose,
  onAdd,
  onEdit,
  onFocus,
  onViewpoint,
  onUpdated,
}: {
  data: Data;
  scan: Row;
  suspended: boolean;
  onClose: () => void;
  onAdd: () => void;
  onEdit: (item: Row) => void;
  onFocus: (item: Row) => void;
  onViewpoint: (item: Row) => void;
  onUpdated: (item: Row) => void;
}) {
  useTranslation();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const previousSelection = useRef("");
  useEffect(() => {
    if (suspended) return;
    if (selectedId) detailsHeading.current?.focus();
    else if (previousSelection.current) searchInput.current?.focus();
    previousSelection.current = selectedId;
  }, [selectedId, suspended]);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const items = data.equipment
    .filter((item) => item.building_id === scan.building_id)
    .sort((a, b) => equipmentLabel(a).localeCompare(equipmentLabel(b)));
  const published = items.filter((item) =>
    equipmentIsPublic(data, item),
  ).length;
  const selected = items.find((item) => item.id === selectedId);
  const roomFor = (item: Row) =>
    data.spaces.find(
      (room) =>
        room.id === item.space_id && room.building_id === item.building_id,
    );
  const roomLabel = (item: Row) => {
    const room = roomFor(item);
    return room
      ? [room.office_number, room.name].filter(Boolean).join(" · ")
      : t("Unassigned");
  };
  const filtered = items.filter((item) => {
    const isPublic = equipmentIsPublic(data, item);
    const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const text =
      `${t(equipmentLabel(item))} ${roomLabel(item)}`.toLocaleLowerCase();
    return (
      (filter === "all" || (filter === "published" ? isPublic : !isPublic)) &&
      words.every((word) => text.includes(word))
    );
  });
  const navigationBlocker = (item: Row) =>
    !hasEquipmentPosition(item) && !equipmentViewpoint(item)
      ? "No valid saved 3D position is available."
      : item.scan_id !== scan.id || item.model_id !== scan.model_id
        ? "Open the associated 3D Space to view this equipment."
        : !item.matterport_tag_id
          ? "No saved equipment marker is available."
          : "";
  const canEdit = (item: Row) =>
    data.scans.some(
      (row) =>
        row.id === item.scan_id &&
        row.building_id === scan.building_id &&
        row.model_id === item.model_id,
    );

  async function setPublication(item: Row) {
    if (saving.current) return;
    const next = item.public_published !== true;
    const blocker = equipmentPublicationBlocker(data, item);
    if (next && blocker) {
      setError(blocker);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      // Set an explicit value, never invert on the server. Retrying is safe.
      // Only the publication flag is written; approval/coordinates stay intact.
      const result = await client()
        .from("spatial_equipment")
        .update({ public_published: next })
        .eq("id", item.id)
        .eq("building_id", scan.building_id)
        .select()
        .single();
      if (result.error) throw result.error;
      onUpdated(result.data as Row);
      setNotice("Equipment publication updated.");
    } catch (failure) {
      setError(message(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function actions(item: Row) {
    const blocker = navigationBlocker(item);
    return (
      <>
        <div className="equipment-management-actions">
          <button
            className="button secondary"
            disabled={busy || !canEdit(item)}
            onClick={() => onEdit(item)}
          >
            <Pencil size={16} />
            {t("Edit Equipment")}
          </button>
          <button
            className="button secondary"
            disabled={busy || !!blocker}
            onClick={() => onFocus(item)}
          >
            <Crosshair size={16} />
            {t("View in 3D")}
          </button>
          <button
            className="button secondary"
            disabled={
              busy ||
              !canEdit(item) ||
              item.scan_id !== scan.id ||
              item.model_id !== scan.model_id
            }
            onClick={() => onViewpoint(item)}
          >
            <Crosshair size={16} />
            {t("Adjust equipment viewpoint")}
          </button>
        </div>
        {blocker && <p className="muted">{t(blocker)}</p>}
        {!canEdit(item) && (
          <p className="muted">
            {t(
              "The equipment model and floor association must match a saved scan.",
            )}
          </p>
        )}
      </>
    );
  }
  if (suspended) return null;
  const app = selected ? equipmentAppMetadata(selected) : {};
  const sourceFields = equipmentDescriptionFields(
    String(selected?.description || ""),
  );
  return (
    <Modal
      title={t("Equipment Management")}
      drawer
      className="equipment-management-drawer"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="equipment-management" aria-busy={busy}>
        <div className="equipment-management-heading">
          <p className="muted">
            {t("Manage equipment, publishing and details.")}
          </p>
          <button className="button primary" onClick={onAdd} disabled={busy}>
            <Plus size={16} />
            {t("Add Equipment")}
          </button>
        </div>
        <div className="equipment-management-summary">
          {[
            ["Total Equipment", items.length],
            ["Published Equipment", published],
            ["Unpublished Equipment", items.length - published],
          ].map(([label, count]) => (
            <div key={label}>
              <span>{t(String(label))}</span>
              <strong>{count}</strong>
            </div>
          ))}
        </div>
        {error && (
          <p role="alert" className="error">
            {t(error)}
          </p>
        )}
        {notice && <p role="status">{t(notice)}</p>}
        {selected ? (
          <section
            className="equipment-management-details"
            aria-label={t("Equipment details")}
          >
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                setSelectedId("");
                setError("");
              }}
            >
              <ArrowLeft size={16} />
              {t("All Equipment")}
            </button>
            <h3 ref={detailsHeading} tabIndex={-1}>
              {t(equipmentLabel(selected))}
            </h3>
            <span className="equipment-management-status">
              {t(
                equipmentIsPublic(data, selected) ? "Published" : "Unpublished",
              )}
            </span>
            <p className="equipment-management-description">
              {t(String(selected.description || "No description available."))}
            </p>
            <dl>
              {[
                ["Associated space", roomLabel(selected)],
                ["Room number", roomFor(selected)?.office_number],
                [
                  "Manufacturer",
                  selected.manufacturer ||
                    app.manufacturer ||
                    sourceFields.manufacturer,
                ],
                [
                  "Model number",
                  selected.equipment_model ||
                    app.modelNumber ||
                    sourceFields.model,
                ],
                ["Review status", selected.review_status],
                ["Matterport model", selected.model_id],
                ["Marker ID", selected.matterport_tag_id],
                ["3D room ID", selected.matterport_room_id],
                [
                  "Saved coordinates",
                  hasEquipmentPosition(selected)
                    ? `X: ${selected.position_x}, Y: ${selected.position_y}, Z: ${selected.position_z}`
                    : t("No valid saved 3D position is available."),
                ],
                [
                  "Keywords",
                  Array.isArray(selected.keywords)
                    ? selected.keywords.join(", ")
                    : "",
                ],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt>{t(String(label))}</dt>
                  <dd>
                    {label === "Review status"
                      ? t(String(value || "—"))
                      : String(value || "—")}
                  </dd>
                </div>
              ))}
            </dl>
            {actions(selected)}
            <div className="equipment-management-publication">
              <button
                className="button primary"
                disabled={
                  busy ||
                  (selected.public_published !== true &&
                    !!equipmentPublicationBlocker(data, selected))
                }
                onClick={() => void setPublication(selected)}
              >
                {t(
                  selected.public_published === true ? "Unpublish" : "Publish",
                )}
              </button>
              {equipmentPublicationBlocker(data, selected) && (
                <p className="muted">
                  {t(equipmentPublicationBlocker(data, selected))}
                </p>
              )}
            </div>
          </section>
        ) : (
          <>
            <label className="equipment-management-search">
              <Search size={18} />
              <span className="sr-only">{t("Search equipment")}</span>
              <input
                type="search"
                ref={searchInput}
                placeholder={t("Search equipment, room or space")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label className="equipment-management-filter">
              {t("Publication status")}
              <select
                aria-label={t("Publication status")}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">{t("All Equipment")}</option>
                <option value="published">{t("Published")}</option>
                <option value="unpublished">{t("Unpublished")}</option>
              </select>
            </label>
            <p className="muted" role="status">
              {filtered.length} {t("Equipment")}
            </p>
            <div className="equipment-management-list">
              {filtered.map((item) => (
                <article key={item.id} className="equipment-management-item">
                  <button
                    className="equipment-management-card"
                    onClick={() => {
                      setSelectedId(item.id);
                      setNotice("");
                      setError("");
                    }}
                    aria-label={`${t("Equipment details")}: ${t(equipmentLabel(item))}`}
                  >
                    <span className="equipment-management-card-title">
                      <Wrench size={18} />
                      <strong>{t(equipmentLabel(item))}</strong>
                    </span>
                    <span>{roomLabel(item)}</span>
                    <span className="equipment-management-description">
                      {t(
                        String(item.description || "No description available."),
                      )}
                    </span>
                    <span className="equipment-management-status">
                      {t(
                        equipmentIsPublic(data, item)
                          ? "Published"
                          : "Unpublished",
                      )}
                    </span>
                    <span>
                      {t(
                        hasEquipmentPosition(item)
                          ? "Saved 3D position"
                          : "No valid saved 3D position is available.",
                      )}
                    </span>
                  </button>
                  {actions(item)}
                </article>
              ))}
              {!filtered.length && (
                <p className="muted">
                  {t("No equipment matches your search.")}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
