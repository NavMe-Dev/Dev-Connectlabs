import { t, useTranslation } from "../i18n";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { client, message } from "../lib/client";
import type { Row } from "../lib/types";
import { buildingExteriorUrl } from "../lib/pearl-model";
import { floorDisplayName } from "../lib/floor-label";
import Building3DViewer from "./Building3DViewer";

const defaults = {
  representation_type: "illustrative",
  building_width: 8,
  building_depth: 4,
  floor_count: 10,
  floor_height: 0.75,
  floor_offset: 0,
  model_scale: 1,
  rotation_y: 0,
  camera_distance: 13,
  camera_height: 6,
  google_maps_enabled: false,
  map_coordinates_verified: false,
  map_latitude: null,
  map_longitude: null,
  map_altitude: 30,
  map_initial_range: 650,
  map_initial_tilt: 67,
  map_initial_heading: 25,
  map_fly_range: 220,
  map_fly_tilt: 70,
  map_fly_heading: 10,
  map_marker_altitude: 0,
};

export default function BuildingExperienceSettings({
  building,
  floors,
  scans,
  links,
  value,
  onSaved,
  onManageScan,
}: {
  building: Row;
  floors: Row[];
  scans: Row[];
  links: Row[];
  value?: Row;
  onSaved: () => Promise<void>;
  onManageScan: () => void;
}) {
  useTranslation();
  const [form, setForm] = useState<Record<string, unknown>>({
    ...defaults,
    ...value,
  });
  const [file, setFile] = useState<File | null>(null);
  const [verified, setVerified] = useState(Boolean(value?.model_verified));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [localPreviewUrl, setLocalPreviewUrl] = useState("");
  const [previewFloorId, setPreviewFloorId] = useState("");
  const buildingFloors = useMemo(
    () => floors.filter((floor) => floor.building_id === building.id),
    [building.id, floors],
  );
  const buildingScans = scans.filter(
    (scan) => scan.building_id === building.id,
  );
  useEffect(() => {
    if (!file) {
      setLocalPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setLocalPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function field(
    name: string,
    label: string,
    min: number,
    max: number,
    step = 1,
  ) {
    return (
      <label>
        {t(label)}
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={
            form[name] === null || form[name] === undefined
              ? ""
              : Number(form[name])
          }
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              [name]:
                event.target.value === "" ? null : Number(event.target.value),
            }))
          }
        />
      </label>
    );
  }
  async function save() {
    setBusy(true);
    setNotice("");
    try {
      let modelPath =
        typeof form.model_path === "string" ? form.model_path : null;
      let filename = String(form.model_filename || "");
      let mime = String(form.model_mime || "");
      if (file) {
        if (file.size > 25 * 1024 * 1024)
          throw new Error("The building model must be 25 MB or smaller.");
        const extension = file.name.split(".").pop()?.toLowerCase();
        if (!extension || !["glb", "gltf"].includes(extension))
          throw new Error("Choose a GLB or self-contained glTF file.");
        modelPath = `${building.id}/${crypto.randomUUID()}.${extension}`;
        const uploaded = await client()
          .storage.from("spatial-models")
          .upload(modelPath, file, {
            contentType:
              file.type ||
              (extension === "glb" ? "model/gltf-binary" : "model/gltf+json"),
            upsert: false,
          });
        if (uploaded.error) throw uploaded.error;
        filename = file.name;
        mime = file.type;
      }
      const payload: Record<string, unknown> = {
        ...defaults,
        ...form,
        building_id: building.id,
        model_path: modelPath,
        model_filename: filename,
        model_mime: mime,
        model_verified: Boolean(modelPath && verified),
        representation_type:
          modelPath && verified && form.representation_type === "model"
            ? "model"
            : "illustrative",
      };
      delete payload.id;
      delete payload.created_at;
      delete payload.updated_at;
      const { error } = await client()
        .from("spatial_building_experiences")
        .upsert(payload, { onConflict: "building_id" });
      if (error) throw error;
      setNotice("Building Experience settings saved.");
      setFile(null);
      await onSaved();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="detail-content building-experience-settings">
      <p>
        {t("Configure the visitor-facing exterior for")}{" "}
        <strong>{building.name}</strong>
        {t(
          ". These values affect presentation only and do not alter floors, scans, or rooms.",
        )}
      </p>
      <h3>{t("Google Photorealistic 3D Maps")}</h3>
      <p className="muted">
        {t(
          "Enter the owner-verified building pin. Google exterior imagery does not define ConnectLabs floor geometry or align with the 3D interior.",
        )}
      </p>
      <div className="experience-config-grid">
        {field("map_latitude", "Verified latitude", -90, 90, 0.000001)}
        {field("map_longitude", "Verified longitude", -180, 180, 0.000001)}
        {field("map_altitude", "Map center altitude (m)", -500, 10000, 1)}
        {field("map_marker_altitude", "Marker altitude (m)", -500, 2000, 1)}
        {field("map_initial_range", "Initial camera range (m)", 25, 20000, 5)}
        {field("map_initial_tilt", "Initial tilt", 0, 90, 1)}
        {field("map_initial_heading", "Initial heading", -360, 360, 1)}
        {field("map_fly_range", "Fly-to range (m)", 10, 5000, 5)}
        {field("map_fly_tilt", "Fly-to tilt", 0, 90, 1)}
        {field("map_fly_heading", "Fly-to heading", -360, 360, 1)}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(form.map_coordinates_verified)}
          disabled={
            form.map_latitude === null ||
            form.map_longitude === null ||
            !Number.isFinite(Number(form.map_latitude)) ||
            !Number.isFinite(Number(form.map_longitude))
          }
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              map_coordinates_verified: event.target.checked,
              google_maps_enabled: event.target.checked
                ? current.google_maps_enabled
                : false,
            }))
          }
        />
        {t(
          "I verified that this pin identifies the intended ConnectLabs building",
        )}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(form.google_maps_enabled)}
          disabled={!form.map_coordinates_verified}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              google_maps_enabled: event.target.checked,
            }))
          }
        />
        {t(
          "Use Google Photorealistic 3D Maps for the public building experience",
        )}
      </label>
      <p className="muted">
        {t("Requires a browser-restricted")}
        <code>{t("VITE_GOOGLE_MAPS_API_KEY")}</code>
        {t(
          "with Maps JavaScript API, 3D Maps and billing enabled. The illustrative viewer remains the automatic fallback.",
        )}
      </p>
      <h3>{t("Illustrative representation")}</h3>
      <p className="muted">
        {t(
          "Dimensions are approximate until an owner-verified model is selected.",
        )}
      </p>
      <div className="experience-config-grid">
        {field("building_width", "Width", 2, 30, 0.1)}
        {field("building_depth", "Depth", 2, 30, 0.1)}
        {field("floor_count", "Visible floor bands", 1, 40)}
        {field("floor_height", "Floor height", 0.2, 3, 0.05)}
        {field("floor_offset", "Vertical offset", -20, 20, 0.1)}
        {field("camera_distance", "Camera distance", 3, 80, 0.5)}
        {field("camera_height", "Camera height", -10, 50, 0.5)}
        {field("rotation_y", "Rotation (degrees)", -360, 360, 1)}
      </div>
      <h3>{t("Future verified model")}</h3>
      <label className="model-upload">
        <Upload size={17} />
        {t("Upload GLB or self-contained glTF (maximum 25 MB)")}
        <input
          type="file"
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          onChange={(event) => {
            setFile(event.target.files?.[0] || null);
            setVerified(false);
          }}
        />
      </label>
      {Boolean(file || form.model_filename) && (
        <p className="muted">
          {t("Selected:")}
          {file?.name || String(form.model_filename)}
        </p>
      )}
      <div className="building-model-admin-preview">
        <Building3DViewer
          building={building}
          floors={buildingFloors}
          config={{ id: String(value?.id || "model-preview"), ...form }}
          modelUrl={localPreviewUrl || buildingExteriorUrl}
          modelSource={localPreviewUrl ? "preview" : "bundled"}
          selectedFloorId={previewFloorId}
          onSelectFloor={setPreviewFloorId}
          onEnterFloor={setPreviewFloorId}
        />
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={verified}
          disabled={!file && !form.model_path}
          onChange={(event) => setVerified(event.target.checked)}
        />
        {t("I reviewed this model and approve it for the public experience")}
      </label>
      <label>
        {t("Public exterior type")}
        <select
          value={String(form.representation_type)}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              representation_type: event.target.value,
            }))
          }
        >
          <option value="illustrative">{t("Illustrative building")}</option>
          <option value="model" disabled={!verified}>
            {t("Owner-verified uploaded model")}
          </option>
        </select>
      </label>
      {field("model_scale", "Uploaded model scale", 0.01, 100, 0.01)}
      <h3>{t("Floor and 3D Space associations")}</h3>
      <ul>
        {buildingFloors.map((floor) => {
          const scanNames = links
            .filter((link) => link.floor_id === floor.id)
            .map(
              (link) =>
                buildingScans.find((scan) => scan.id === link.scan_id)?.name,
            )
            .filter(Boolean);
          return (
            <li key={floor.id}>
              {floorDisplayName(floor)}:{" "}
              {scanNames.join(", ") || t("No 3D Space linked")}
            </li>
          );
        })}
      </ul>
      <div className="actions">
        <button
          className="button primary"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? t("Saving…") : t("Save Building Experience")}
        </button>
        <a
          className="button secondary"
          href="/experience?preview=1"
          target="_blank"
          rel="noreferrer"
        >
          {t("Preview Experience")}
          <ExternalLink size={15} />
        </a>
        <Link className="button secondary" to="/publishing">
          {t("Publish building, floors & rooms")}
        </Link>
        <button className="button secondary" onClick={onManageScan}>
          {t("Manage floor–scan association")}
        </button>
      </div>
      {notice && <p role="status">{t(notice)}</p>}
      <p className="muted">
        {t(
          "Publishing remains separate. Saving these settings does not publish a building, floor, room, company, or note.",
        )}
      </p>
    </div>
  );
}
