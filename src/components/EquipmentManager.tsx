import { t, useTranslation } from "../i18n";
import { useMemo, useRef, useState } from "react";
import { Crosshair, Pencil, Plus, Trash2, Wrench } from "lucide-react";
import { message } from "../lib/client";
import { remove, save, type Data } from "../lib/data";
import {
  equipmentForAdminSpace,
  equipmentLabel,
  hasEquipmentPosition,
  type EquipmentReviewStatus,
} from "../lib/equipment";
import type { Row } from "../lib/types";

function missingMigration(error: unknown) {
  const value = error as { code?: string };
  return ["42P01", "PGRST205"].includes(String(value?.code || ""));
}

export function EquipmentManager({
  room,
  scan,
  data,
  candidates,
  onRefresh,
  onFocus,
}: {
  room: Row;
  scan: Row;
  data: Data;
  candidates: Row[];
  onRefresh: () => Promise<void>;
  onFocus?: (equipment: Row) => void;
}) {
  useTranslation();
  const equipment = equipmentForAdminSpace(data, room.id);
  const [editing, setEditing] = useState<Row | null>(null);
  const [candidateId, setCandidateId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [keywords, setKeywords] = useState("");
  const [review, setReview] = useState<EquipmentReviewStatus>("Approved");
  const [publicVisible, setPublicVisible] = useState(true);
  const [verified, setVerified] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const savedId = useRef("");
  const saving = useRef(false);

  const candidate = useMemo(
    () => candidates.find((item) => item.matterport_tag_id === candidateId),
    [candidates, candidateId],
  );
  const availableCandidates = candidates.filter(
    (item) =>
      item.matterport_tag_id === editing?.matterport_tag_id ||
      !data.equipment.some(
        (saved) =>
          saved.scan_id === scan.id &&
          saved.matterport_tag_id === item.matterport_tag_id,
      ),
  );

  function reset() {
    savedId.current = "";
    setEditing(null);
    setCandidateId("");
    setName("");
    setDescription("");
    setKeywords("");
    setReview("Approved");
    setPublicVisible(true);
    setVerified(false);
    setNotes("");
    setError("");
  }

  function beginEdit(item: Row) {
    savedId.current = item.id;
    setEditing(item);
    setCandidateId(String(item.matterport_tag_id || ""));
    setName(String(item.name || ""));
    setDescription(String(item.description || ""));
    setKeywords(((item.keywords as string[]) || []).join(", "));
    setReview(
      (["Pending", "Approved", "Rejected"].includes(String(item.review_status))
        ? item.review_status
        : "Pending") as EquipmentReviewStatus,
    );
    setPublicVisible(item.public_published === true);
    setVerified(item.review_status === "Approved");
    setNotes(String(item.private_notes || ""));
    setError("");
  }

  async function submit() {
    if (saving.current) return;
    const source = candidate || editing;
    if (!source || !candidateId) {
      setError("Choose a 3D tag before saving equipment.");
      return;
    }
    if (!name.trim()) {
      setError("Add an equipment name.");
      return;
    }
    if (review === "Approved" && !verified) {
      setError("Confirm that this tag represents equipment in this room.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await save(
        "equipment",
        {
          building_id: scan.building_id,
          floor_id: room.floor_id || null,
          scan_id: scan.id,
          model_id: scan.model_id,
          space_id: room.id,
          matterport_tag_id: candidateId,
          matterport_room_id: source.matterport_room_id || null,
          name: name.trim(),
          description: description.trim(),
          keywords: keywords
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
          position_x: source.position_x ?? null,
          position_y: source.position_y ?? null,
          position_z: source.position_z ?? null,
          stem_vector_x: source.stem_vector_x ?? null,
          stem_vector_y: source.stem_vector_y ?? null,
          stem_vector_z: source.stem_vector_z ?? null,
          visible: source.visible !== false,
          media: source.media || {},
          attachments: source.attachments || [],
          source_metadata: source.source_metadata || {},
          review_status: review,
          public_published: review === "Approved" && publicVisible,
          private_notes: notes.trim(),
        },
        savedId.current || undefined,
      );
      savedId.current = saved.id;
      await onRefresh();
      reset();
    } catch (failure) {
      setError(
        missingMigration(failure)
          ? "Apply the reviewed equipment migration before saving equipment."
          : message(failure),
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function removeItem(item: Row) {
    if (!window.confirm(t(`Remove ${equipmentLabel(item)} from this room?`)))
      return;
    setBusy(true);
    try {
      await remove("equipment", item.id);
      await onRefresh();
      if (editing?.id === item.id) reset();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  if (!room.id) return null;
  return (
    <section className="equipment-manager">
      <div className="equipment-manager-heading">
        <div>
          <span className="eyebrow">{t("Owner review")}</span>
          <h3>{t("Equipment")}</h3>
        </div>
        {!editing && (
          <button
            type="button"
            className="button secondary small"
            onClick={reset}
          >
            <Plus size={14} />
            {t("Add Equipment")}
          </button>
        )}
      </div>
      <p className="muted">
        {t(
          "Native 3D tags are candidates only. Approve a tag only after confirming that it represents equipment in this room.",
        )}
      </p>
      {equipment.length > 0 && (
        <ul className="equipment-manager-list">
          {equipment.map((item) => (
            <li key={item.id}>
              <Wrench size={15} />
              <span>
                <strong>{equipmentLabel(item)}</strong>
                <small>
                  {t(String(item.review_status))}
                  {item.public_published ? t(" · Public") : t(" · Private")}
                </small>
              </span>
              {hasEquipmentPosition(item) && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t("Focus {{value0}} in 3D", {
                    value0: equipmentLabel(item),
                  })}
                  onClick={() => onFocus?.(item)}
                >
                  <Crosshair size={15} />
                </button>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label={t("Edit {{value0}}", {
                  value0: equipmentLabel(item),
                })}
                onClick={() => beginEdit(item)}
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                className="icon-button danger-text"
                aria-label={t("Remove {{value0}}", {
                  value0: equipmentLabel(item),
                })}
                disabled={busy}
                onClick={() => void removeItem(item)}
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        className="equipment-manager-form"
        role="group"
        aria-label={t("Equipment")}
        onKeyDown={(event) => {
          // This editor lives inside the space form. Enter saves equipment only;
          // the equipment draft must never validate or submit the parent form.
          if (
            event.key === "Enter" &&
            !event.nativeEvent.isComposing &&
            (event.target instanceof HTMLInputElement ||
              event.target instanceof HTMLSelectElement)
          ) {
            event.preventDefault();
            event.stopPropagation();
            void submit();
          }
        }}
      >
        <label>
          {t("3D tag")}
          <select
            aria-required="true"
            value={candidateId}
            onChange={(event) => {
              setEditing(null);
              const nextId = event.target.value;
              const next = candidates.find(
                (item) => item.matterport_tag_id === nextId,
              );
              setCandidateId(nextId);
              setName(String(next?.name || ""));
              setDescription(String(next?.description || ""));
              setKeywords(((next?.keywords as string[]) || []).join(", "));
              setReview("Approved");
              setPublicVisible(true);
              setVerified(false);
            }}
          >
            <option value="">{t("Choose a reviewed tag candidate")}</option>
            {availableCandidates.map((item) => (
              <option
                key={String(item.matterport_tag_id)}
                value={String(item.matterport_tag_id)}
              >
                {t(String(item.name || item.description || "Unnamed tag"))} ·{" "}
                {String(item.matterport_tag_id)}
              </option>
            ))}
          </select>
        </label>
        {!candidates.length && !editing && (
          <p className="muted">
            {t("Open the 3D Space and wait for its tags to load.")}
          </p>
        )}
        <div className="form-grid">
          <label>
            {t("Equipment name")}
            <input
              aria-required="true"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            {t("Review state")}
            <select
              value={review}
              onChange={(e) =>
                setReview(e.target.value as EquipmentReviewStatus)
              }
            >
              <option value="Pending">{t("Pending")}</option>
              <option value="Approved">{t("Approved")}</option>
              <option value="Rejected">{t("Rejected")}</option>
            </select>
          </label>
        </div>
        <label>
          {t("Description")}
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label>
          {t("Search keywords")}
          <input
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            placeholder={t("microscope, freezer, centrifuge")}
          />
        </label>
        <label>
          {t("Private owner notes")}
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={verified}
            onChange={(e) => setVerified(e.target.checked)}
          />
          {t("I verified that this tag represents equipment in this room.")}
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={publicVisible}
            disabled={review !== "Approved"}
            onChange={(e) => setPublicVisible(e.target.checked)}
          />
          {t("Show this approved equipment in the Public Experience.")}
        </label>
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="actions">
          <button
            className="button primary"
            disabled={busy}
            type="button"
            onClick={() => void submit()}
          >
            {busy
              ? t("Saving…")
              : editing
                ? t("Save Equipment")
                : t("Add Equipment")}
          </button>
          {(editing || candidateId) && (
            <button className="button secondary" type="button" onClick={reset}>
              {t("Cancel")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
