import { t, useTranslation } from "../i18n";
import { useRef, useState, type FormEvent } from "react";
import { client, message } from "../lib/client";
import { save, type Data } from "../lib/data";
import { parseScan } from "../lib/matterport";
import { pearlPark, saveScan } from "../lib/scan-management";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";
export function ScanSetup({
  data,
  userId,
  onClose,
  onSaved,
}: {
  data: Data;
  userId: string;
  onClose: () => void;
  onSaved: (row: Row) => Promise<void>;
}) {
  useTranslation();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [buildingId, setBuildingId] = useState(data.buildings[0]?.id || "new");
  const [property, setProperty] = useState(pearlPark.name);
  const [url, setUrl] = useState(pearlPark.url);
  const [name, setName] = useState(pearlPark.name);
  const created = useRef<{ property: string; id: string } | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const parsed = parseScan(url);
      const { data: auth, error: authError } = await client().auth.getUser();
      if (authError) throw authError;
      if (auth.user?.id !== userId)
        throw new Error(
          "Your account changed. Reload and sign in again before saving.",
        );
      const { data: ownedScans, error: scanLookupError } = await client()
        .from("spatial_scans")
        .select("*")
        .eq("model_id", parsed.model_id)
        .limit(1);
      if (scanLookupError) throw scanLookupError;
      if (ownedScans.length) {
        await onSaved(ownedScans[0] as Row);
        return;
      }
      let bid = buildingId;
      if (bid === "new") {
        const label = property.trim();
        if (!label) throw new Error("Enter the property name.");
        const { data: existing, error: lookupError } = await client()
          .from("spatial_buildings")
          .select("id,name")
          .eq("owner_id", userId)
          .eq("name", label)
          .limit(1);
        if (lookupError) throw lookupError;
        bid =
          existing[0]?.id ||
          (created.current?.property === label ? created.current.id : "");
        if (!bid) {
          const building = await save("buildings", {
            owner_id: userId,
            name: label,
          });
          bid = building.id;
          created.current = { property: label, id: bid };
        }
      }
      const row = await saveScan({
        buildingId: bid,
        name: name.trim(),
        url,
        floorIds: [],
      });
      await onSaved(row);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t("Save 3D Space")}
      drawer
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form className="entity-form" onSubmit={submit}>
        <p>
          {t(
            "Save this 3D Space to your account. No floor name or floor number is required.",
          )}
        </p>
        <label>
          {t("3D Tour URL")}
          <input
            required
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <label>
          {t("3D Space name")}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={160}
          />
        </label>
        {!!data.buildings.length && (
          <label>
            {t("Property")}
            <select
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
            >
              {data.buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              <option value="new">{t("Add property")}</option>
            </select>
          </label>
        )}
        {buildingId === "new" && (
          <label>
            {t("Property name")}
            <input
              required
              value={property}
              maxLength={160}
              onChange={(e) => setProperty(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="error">
            {t(error)}{" "}
            {t("Any property already saved will be reused when you retry.")}
          </p>
        )}
        <div className="form-actions">
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button autoFocus className="button primary" disabled={busy}>
            {busy ? t("Saving…") : t("Save & open 3D Space")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
