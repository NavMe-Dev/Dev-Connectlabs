import { useRef, useState } from "react";
import { t, useTranslation } from "../i18n";
import { client } from "../lib/client";
import {
  parseEquipmentExport,
  planEquipmentImport,
  type EquipmentExport,
} from "../lib/equipment-import";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";

export function EquipmentImport({
  scan,
  onSaved,
  onCancel,
}: {
  scan: Row;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  useTranslation();
  const [source, setSource] = useState<EquipmentExport | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    count: number;
    skipped: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  async function importItems() {
    if (!source || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const existing = await client()
        .from("spatial_equipment")
        .select("id,building_id,scan_id,model_id,matterport_tag_id")
        .eq("building_id", scan.building_id)
        .eq("model_id", scan.model_id);
      if (existing.error) throw existing.error;
      const plan = planEquipmentImport(source, scan, existing.data as Row[]);
      // One atomic request. A unique external identity also protects simultaneous
      // imports and retries after a lost response; reviewed edits are never overwritten.
      let inserted = 0;
      if (plan.create.length) {
        const saved = await client()
          .from("spatial_equipment")
          .upsert(plan.create, {
            onConflict: "scan_id,matterport_tag_id",
            ignoreDuplicates: true,
          })
          .select("id");
        if (saved.error) throw saved.error;
        inserted = saved.data.length;
      }
      await onSaved();
      setResult({ count: inserted, skipped: source.tags.length - inserted });
    } catch (failure) {
      console.error("equipment_import_failed", failure);
      setError(
        "Equipment could not be imported. Check your connection and owner access, then try again.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal title={t("Import Equipment")} onClose={onCancel}>
      <div className="detail-content equipment-import">
        <p>
          {t(
            "Import original equipment tags for this 3D Space. Existing equipment and native tags will not be changed.",
          )}
        </p>
        <label>
          {t("Equipment export")}
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setSource(null);
              setResult(null);
              setError("");
              try {
                if (file.size > 5 * 1024 * 1024) {
                  setError("Choose an equipment export smaller than 5 MB.");
                  return;
                }
                setSource(
                  parseEquipmentExport(await file.text(), {
                    modelId: String(scan.model_id || ""),
                    requireCompleteInventory: true,
                  }),
                );
              } catch (failure) {
                console.error("equipment_export_invalid", failure);
                setError(
                  "The equipment export could not be read. Choose the complete original CSV or JSON export for this 3D Space.",
                );
              }
            }}
          />
        </label>
        {source && (
          <>
            <p>
              <strong>{source.tags.length}</strong> {t("Equipment")} ·{" "}
              <bdi>{source.modelId}</bdi>
            </p>
            <ul className="equipment-import-preview">
              {source.tags.map((tag) => (
                <li key={tag.id}>{t(tag.label)}</li>
              ))}
            </ul>
            <p className="muted">
              {t(
                "Imported equipment stays private until reviewed and explicitly published. Room associations remain unset.",
              )}
            </p>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        {result && <p role="status">{t("equipmentImportResult", result)}</p>}
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            onClick={onCancel}
            disabled={busy}
          >
            {t("Close")}
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void importItems()}
            disabled={!source || busy}
          >
            {t(busy ? "Saving…" : "Import Equipment")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
