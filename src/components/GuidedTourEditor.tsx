import { useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { client } from "../lib/client";
import { roomLabel, type Data } from "../lib/data";
import {
  guidedAmenityCandidates,
  guidedEquipmentCandidates,
  guidedTourConfigColumn,
  guidedTourItemIds,
  type GuidedTourKind,
} from "../lib/guided-tour-stops";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";
import "./GuidedTourEditor.css";

function amenityName(room: Row) {
  const name = roomLabel(room);
  const code = String(room.office_number || "").trim();
  return code && code !== name ? `${code} · ${name}` : t(name);
}

export function GuidedTourEditor({
  data,
  scan,
  kind,
  onClose,
  onSaved,
  onSetViewpoint,
}: {
  data: Data;
  scan: Row;
  kind: GuidedTourKind;
  onClose: () => void;
  onSaved: (itemIds: string[] | null) => void;
  onSetViewpoint: (room: Row) => void;
}) {
  useTranslation();
  const [original] = useState(() => guidedTourItemIds(scan, kind));
  const [draft, setDraft] = useState(original);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const amenities = kind === "amenities";
  const column = guidedTourConfigColumn(kind);
  const candidates = amenities ? guidedAmenityCandidates(data, scan) : [];
  const candidateById = new Map(
    candidates.map((entry) => [entry.room.id, entry]),
  );
  const ready = amenities
    ? candidates
        .filter(({ readiness }) => readiness === "ready")
        .map(({ room }) => room)
    : guidedEquipmentCandidates(data, scan);
  const pending = candidates.filter(
    ({ readiness }) => readiness === "missing-viewpoint",
  );
  const unpublished = candidates.filter(
    ({ readiness }) => readiness === "unpublished",
  );
  const order = draft ?? ready.map(({ id }) => id);
  const readyIds = new Set(ready.map(({ id }) => id));
  const available = ready.filter(({ id }) => !order.includes(id));
  const availableLabel = amenities
    ? "Available amenities"
    : "Available equipment";
  const unavailableLabel = amenities ? "Room unavailable." : "Not available";
  const inventory = amenities ? data.spaces : data.equipment;
  const stopName = (row: Row) =>
    amenities ? amenityName(row) : t(row.name || "Equipment");
  const dirty =
    original?.length !== draft?.length ||
    Boolean(original?.some((id, index) => id !== draft?.[index]));

  function move(index: number, offset: -1 | 1) {
    const next = [...order];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    setDraft(next);
  }

  async function save() {
    if (saving || conflict || !dirty || !scan.building_id || !scan.model_id)
      return;
    setSaving(true);
    setError("");
    try {
      const update = client()
        .from("spatial_scans")
        .update({ [column]: draft })
        .eq("id", scan.id)
        .eq("building_id", scan.building_id)
        .eq("model_id", scan.model_id);
      const guarded =
        original === null
          ? update.is(column, null)
          : update.eq(column, `{${original.join(",")}}`);
      const { data: saved, error: failure } = await guarded
        .select("id")
        .maybeSingle();
      if (failure) {
        if (["42703", "PGRST204"].includes(failure.code)) {
          setError(
            "Guided tour editing is unavailable until the database update is applied.",
          );
          return;
        }
        throw failure;
      }
      if (!saved) {
        setConflict(true);
        setError(
          "This tour changed in another session. Refresh the page before editing again.",
        );
        return;
      }
      onSaved(draft);
    } catch {
      setError("Could not save the guided tour. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Edit guided tour"
      drawer
      className="guided-tour-editor"
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <div className="guided-tour-editor-content" aria-busy={saving}>
        <div className="guided-tour-editor-summary">
          <h3>{t(amenities ? "Amenities Tour" : "Equipment Tour")}</h3>
          {draft === null ? (
            <span>{t("Automatic")}</span>
          ) : (
            <button
              type="button"
              className="button secondary"
              disabled={saving}
              onClick={() => setDraft(null)}
            >
              {t(
                amenities
                  ? "Use all eligible amenities"
                  : "Use all eligible equipment",
              )}
            </button>
          )}
        </div>
        {!amenities && (
          <p className="muted">
            {t(
              "Equipment chapters use approved instruments with a saved camera, marker position or verified room overview.",
            )}
          </p>
        )}

        <section aria-label={t("Tour stop order")}>
          <h4>{t("Tour stop order")}</h4>
          {order.length === 0 ? (
            <p>{t("No tour stops selected.")}</p>
          ) : (
            <ol className="guided-tour-editor-order">
              {order.map((id, index) => {
                const candidate = candidateById.get(id);
                const row =
                  candidate?.room ?? inventory.find((item) => item.id === id);
                const name = row ? stopName(row) : t(unavailableLabel);
                return (
                  <li key={id}>
                    <span className="guided-tour-editor-stop-name">
                      <strong>{name}</strong>
                      {candidate?.readiness === "unpublished" && (
                        <small>{t("Unpublished")}</small>
                      )}
                      {candidate?.readiness === "missing-viewpoint" && (
                        <small>{t("Set Room Viewpoint")}</small>
                      )}
                      {!candidate && row && !readyIds.has(id) && (
                        <small>{t(unavailableLabel)}</small>
                      )}
                    </span>
                    <div className="guided-tour-editor-stop-actions">
                      <button
                        type="button"
                        className="icon-button"
                        disabled={saving || index === 0}
                        aria-label={t("Move up: {{value0}}", { value0: name })}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp size={16} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={saving || index === order.length - 1}
                        aria-label={t("Move down: {{value0}}", {
                          value0: name,
                        })}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown size={16} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={saving}
                        aria-label={t("Remove {{value0}}", { value0: name })}
                        onClick={() =>
                          setDraft(order.filter((stop) => stop !== id))
                        }
                      >
                        <X size={16} aria-hidden />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {available.length > 0 && (
          <section aria-label={t(availableLabel)}>
            <h4>{t(availableLabel)}</h4>
            <ul>
              {available.map((row) => {
                const name = stopName(row);
                return (
                  <li key={row.id}>
                    <strong>{name}</strong>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={saving}
                      aria-label={t("Add {{value0}}", { value0: name })}
                      onClick={() => setDraft([...order, row.id])}
                    >
                      {t("Add stop")}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {pending.length > 0 && (
          <section aria-label={t("Amenities that need a viewpoint")}>
            <h4>{t("Amenities that need a viewpoint")}</h4>
            {dirty && (
              <p>
                {t(
                  "Save or cancel your tour changes before setting a viewpoint.",
                )}
              </p>
            )}
            <ul>
              {pending.map(({ room }) => (
                <li key={room.id}>
                  <strong>{stopName(room)}</strong>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={saving || dirty}
                    aria-label={`${t("Set Room Viewpoint ·")} ${stopName(room)}`}
                    onClick={() => onSetViewpoint(room)}
                  >
                    {t("Set Room Viewpoint")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {unpublished.length > 0 && (
          <section aria-label={t("Unpublished")}>
            <h4>{t("Unpublished")}</h4>
            <ul>
              {unpublished.map(({ room }) => (
                <li key={room.id}>{stopName(room)}</li>
              ))}
            </ul>
          </section>
        )}

        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
      </div>
      <div className="guided-tour-editor-footer">
        <button
          type="button"
          className="button secondary"
          disabled={saving}
          onClick={onClose}
        >
          {t("Cancel")}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!dirty || saving || conflict}
          onClick={() => void save()}
        >
          {t(saving ? "Saving…" : "Save Changes")}
        </button>
      </div>
    </Modal>
  );
}
