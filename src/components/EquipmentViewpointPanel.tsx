import { useState, useRef } from "react";
import { t, useTranslation } from "../i18n";
import { client, message } from "../lib/client";
import { equipmentViewpoint } from "../lib/equipment-viewpoint";
import type { Row } from "../lib/types";

export function EquipmentViewpointPanel({
  item,
  ready,
  capture,
  preview,
  onSaved,
  onClose,
}: {
  item: Row;
  ready: boolean;
  capture: () => Record<string, unknown>;
  preview: (item: Row) => Promise<void>;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  useTranslation();
  const [draft, setDraft] = useState<Record<string, unknown>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  async function save(reset = false) {
    if (saving.current || (!reset && !draft)) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const values = reset
        ? {
            viewpoint_sweep_id: null,
            viewpoint_model_id: null,
            viewpoint_rotation_x: null,
            viewpoint_rotation_y: null,
          }
        : draft!;
      const result = await client()
        .from("spatial_equipment")
        .update(values)
        .eq("id", item.id)
        .eq("scan_id", item.scan_id)
        .eq("model_id", item.model_id)
        .select("id")
        .single();
      if (result.error) throw result.error;
      await onSaved();
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="room-viewpoint-capture equipment-viewpoint-capture"
      role="region"
      aria-label={t("Adjust equipment viewpoint")}
      aria-busy={busy}
    >
      <strong>
        {t("Adjust equipment viewpoint")} · {String(item.name || "")}
      </strong>
      <span>
        {t(
          "Walk to a clear view, face the equipment, then capture and preview your framing.",
        )}
      </span>
      <div className="actions">
        <button
          className="button secondary small"
          disabled={!ready || busy}
          onClick={() => {
            try {
              setDraft(capture());
              setError("");
            } catch (e) {
              setError(message(e));
            }
          }}
        >
          {t("Capture equipment view")}
        </button>
        <button
          className="button secondary small"
          disabled={!draft || !ready || busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await preview({ ...item, ...draft });
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("Preview equipment view")}
        </button>
        <button
          className="button primary small"
          disabled={!draft || !ready || busy}
          onClick={() => void save()}
        >
          {t(busy ? "Saving…" : "Save equipment view")}
        </button>
        {equipmentViewpoint(item) && (
          <button
            className="button secondary small"
            disabled={busy}
            onClick={() => void save(true)}
          >
            {t("Use automatic viewpoint")}
          </button>
        )}
        <button className="text-button" disabled={busy} onClick={onClose}>
          {t("Cancel")}
        </button>
      </div>
      {draft && (
        <small role="status">
          {t("Equipment view captured. Preview it before saving.")}
        </small>
      )}
      {!ready && (
        <p role="status">
          {t("Wait for the 3D viewer to connect before capturing a viewpoint.")}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {t(error)}
        </p>
      )}
    </section>
  );
}
