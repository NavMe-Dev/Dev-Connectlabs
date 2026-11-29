import { useEffect, useRef, useState, type FormEvent } from "react";
import { ImagePlus, Wrench } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { client, message } from "../lib/client";
import { uploadImage, type Data } from "../lib/data";
import type { Position } from "../lib/matterport";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";
import "./EquipmentEditor.css";

type EquipmentAppMetadata = {
  manufacturer?: string;
  modelNumber?: string;
  markerColor?: string;
  photo?: string;
  attachmentLinks?: string[];
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function equipmentAppMetadata(equipment?: Row): EquipmentAppMetadata {
  return object(object(equipment?.media).connectlabs) as EquipmentAppMetadata;
}

function originalMarkerColor(equipment?: Row) {
  const color = object(object(equipment?.source_metadata).color);
  const channels = [color.r, color.g, color.b];
  return channels.every(
    (channel) =>
      typeof channel === "number" &&
      Number.isFinite(channel) &&
      channel >= 0 &&
      channel <= 1,
  )
    ? `#${channels
        .map((channel) =>
          Math.round(Number(channel) * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`
    : "#2196D2";
}

function coordinate(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : "";
}

function positionText(equipment?: Row, selected?: Position | null) {
  return {
    x: coordinate(selected?.x ?? equipment?.position_x),
    y: coordinate(selected?.y ?? equipment?.position_y),
    z: coordinate(selected?.z ?? equipment?.position_z),
  };
}

function httpsLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function EquipmentEditor({
  equipment,
  scan,
  data,
  position,
  onSaved,
  onCancel,
  placementActive = false,
}: {
  equipment?: Row;
  scan: Row;
  data: Data;
  position?: Position | null;
  onSaved: (equipment: Row) => Promise<void>;
  onCancel: () => void;
  onPlace?: () => void;
  placementActive?: boolean;
}) {
  useTranslation();
  const app = equipmentAppMetadata(equipment);
  const [name, setName] = useState(String(equipment?.name || ""));
  const [description, setDescription] = useState(
    String(equipment?.description || ""),
  );
  const [coordinates, setCoordinates] = useState(() =>
    positionText(equipment, position),
  );
  const [roomId, setRoomId] = useState(String(equipment?.space_id || ""));
  const [roomSearch, setRoomSearch] = useState("");
  const [floorId, setFloorId] = useState(String(equipment?.floor_id || ""));
  const [keywords, setKeywords] = useState(
    ((equipment?.keywords as string[]) || []).join(", "),
  );
  const [manufacturer, setManufacturer] = useState(app.manufacturer || "");
  const [modelNumber, setModelNumber] = useState(app.modelNumber || "");
  const [color, setColor] = useState(
    app.markerColor || originalMarkerColor(equipment),
  );
  const [colorChanged, setColorChanged] = useState(false);
  const visible = equipment?.visible !== false;
  const [review, setReview] = useState(
    String(equipment?.review_status || (equipment ? "Pending" : "Approved")),
  );
  const [published, setPublished] = useState(
    equipment ? equipment.public_published === true : true,
  );
  const [links, setLinks] = useState((app.attachmentLinks || []).join("\n"));
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const identity = useRef({
    id: equipment?.id || crypto.randomUUID(),
    tagId: String(
      equipment?.matterport_tag_id || `connectlabs:${crypto.randomUUID()}`,
    ),
    photoPath: app.photo || "",
    savedSignature: "",
    saved: undefined as Row | undefined,
  });
  const linkedFloorIds = new Set(
    data.scan_floors
      .filter((link) => link.scan_id === scan.id)
      .map((link) => link.floor_id),
  );
  const floors = data.floors.filter(
    (floor) =>
      floor.building_id === scan.building_id && linkedFloorIds.has(floor.id),
  );
  const rooms = data.spaces.filter(
    (room) =>
      room.building_id === scan.building_id &&
      linkedFloorIds.has(room.floor_id) &&
      (!room.archived_at || room.id === roomId),
  );
  const labRooms = rooms
    .filter(
      (candidate) =>
        String(candidate.category || "")
          .trim()
          .toLowerCase() === "lab" || candidate.id === roomId,
    )
    .sort((a, b) =>
      String(a.office_number || a.name || "").localeCompare(
        String(b.office_number || b.name || ""),
        undefined,
        { numeric: true, sensitivity: "base" },
      ),
    );
  const roomQuery = roomSearch.trim().toLocaleLowerCase();
  const filteredLabRooms = roomQuery
    ? labRooms.filter(
        (candidate) =>
          candidate.id === roomId ||
          [candidate.office_number, candidate.name]
            .filter(Boolean)
            .some((value) =>
              `${String(value)} ${t(String(value))}`
                .toLocaleLowerCase()
                .includes(roomQuery),
            ),
      )
    : labRooms;
  const room = rooms.find((candidate) => candidate.id === roomId);
  const effectiveFloorId = room ? String(room.floor_id || "") : floorId;
  const floor = floors.find((candidate) => candidate.id === effectiveFloorId);
  const building = data.buildings.find(
    (candidate) => candidate.id === scan.building_id,
  );
  const publiclyEligible =
    floor?.public_published === true &&
    building?.public_published === true &&
    (!roomId ||
      (!!room && !room.archived_at && room.public_published === true));

  useEffect(() => {
    if (position) setCoordinates(positionText(undefined, position));
  }, [position?.x, position?.y, position?.z]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    let refreshing = false;
    try {
      if (!name.trim()) throw Error("Add an equipment name.");
      if (!equipment && !description.trim())
        throw Error("Add an equipment description.");
      const xyz = Object.values(coordinates);
      if (xyz.some((value) => !value.trim() || !Number.isFinite(Number(value))))
        throw Error("Choose a valid equipment position in the 3D Viewer.");
      if (
        !scan.model_id ||
        (equipment?.model_id && equipment.model_id !== scan.model_id)
      )
        throw Error("This equipment belongs to a different 3D model.");
      if (roomId && !room)
        throw Error("Choose an available room from this scan.");
      if (effectiveFloorId && !floor)
        throw Error("Choose a floor linked to this scan.");
      const attachmentLinks = links
        .split("\n")
        .map((link) => link.trim())
        .filter(Boolean);
      if (attachmentLinks.some((link) => !httpsLink(link)))
        throw Error("Use HTTPS links for equipment attachments.");
      if (published && (review !== "Approved" || !publiclyEligible))
        throw Error(
          "Public equipment requires approval and a published floor and building. If a room is assigned, that room must also be published.",
        );

      // Validate before any upload. Reuse a completed upload on retries, and
      // never discard original imported metadata or edit native Matterport tags.
      if (photo && !identity.current.photoPath)
        identity.current.photoPath = await uploadImage(
          photo,
          String(scan.building_id),
        );
      const originalMedia = equipment?.media || {};
      const media = Array.isArray(originalMedia)
        ? { source: originalMedia }
        : object(originalMedia);
      const values: Record<string, unknown> = {
        id: identity.current.id,
        building_id: scan.building_id,
        scan_id: scan.id,
        model_id: scan.model_id,
        matterport_tag_id: identity.current.tagId,
        space_id: roomId || null,
        floor_id: effectiveFloorId || null,
        name,
        description,
        keywords:
          keywords === ((equipment?.keywords as string[]) || []).join(", ")
            ? equipment?.keywords || []
            : keywords
                .split(",")
                .map((value) => value.trim())
                .filter(Boolean),
        position_x: Number(coordinates.x),
        position_y: Number(coordinates.y),
        position_z: Number(coordinates.z),
        visible,
        review_status: review,
        public_published: published,
        media: {
          ...media,
          connectlabs: {
            ...object(media.connectlabs),
            manufacturer,
            modelNumber,
            ...(colorChanged || !equipment ? { markerColor: color } : {}),
            photo: identity.current.photoPath,
            attachmentLinks,
          },
        },
        // Immutable provenance; UI changes live in normal fields/media only.
        source_metadata: equipment?.source_metadata || {},
        attachments: equipment?.attachments || [],
      };
      const signature = JSON.stringify(values);
      let saved = identity.current.saved;
      if (!saved || signature !== identity.current.savedSignature) {
        // Stable application UUID makes retries idempotent even if the first
        // successful HTTP response is lost. Existing imported source IDs stay.
        const result = await client()
          .from("spatial_equipment")
          .upsert(values, { onConflict: "id" })
          .select()
          .single();
        if (result.error) throw result.error;
        saved = result.data as Row;
        identity.current.saved = saved;
        identity.current.savedSignature = signature;
      }
      refreshing = true;
      await onSaved(saved);
    } catch (failure) {
      setError(
        refreshing && identity.current.saved
          ? "Equipment was saved, but the list could not refresh. Try again to refresh."
          : message(failure),
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (placementActive) return null;
  return (
    <Modal
      title={equipment ? "Edit Equipment" : "Add Equipment"}
      drawer
      interactive
      onClose={onCancel}
      className="equipment-editor-drawer"
    >
      <form className="equipment-editor-form" onSubmit={submit}>
        <div className="equipment-editor-intro">
          <Wrench size={19} aria-hidden="true" />
          <p>
            {t("Equipment is managed separately from rooms and occupancy.")}
          </p>
        </div>
        <label>
          {t("Equipment name")}
          <input
            name="equipment_name"
            required
            maxLength={240}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          {t("Description")}
          <textarea
            name="equipment_description"
            required={!equipment}
            rows={4}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <section className="equipment-editor-section">
          <h3>{t("Optional details")}</h3>
          <div className="equipment-editor-grid">
            <label>
              {t("Manufacturer")}
              <input
                name="equipment_manufacturer"
                value={manufacturer}
                onChange={(event) => setManufacturer(event.target.value)}
              />
            </label>
            <label>
              {t("Model Number")}
              <input
                name="equipment_model_number"
                value={modelNumber}
                onChange={(event) => setModelNumber(event.target.value)}
              />
            </label>
          </div>
          <div className="equipment-room-picker">
            <label htmlFor="equipment_room_search">
              {t("Search room number")}
              <input
                id="equipment_room_search"
                type="search"
                value={roomSearch}
                onChange={(event) => setRoomSearch(event.target.value)}
              />
            </label>
            <label htmlFor="equipment_room">
              {t("Associated room (verified)")}
              <select
                id="equipment_room"
                name="equipment_room"
                value={roomId}
                onChange={(event) => {
                  setRoomId(event.target.value);
                  const next = rooms.find(
                    (candidate) => candidate.id === event.target.value,
                  );
                  if (next) setFloorId(String(next.floor_id || ""));
                }}
              >
                <option value="">{t("No room assigned")}</option>
                {filteredLabRooms.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {String(candidate.office_number || candidate.name)}
                  </option>
                ))}
                {roomQuery && filteredLabRooms.length === 0 && (
                  <option value="" disabled>
                    {t("No matching lab rooms")}
                  </option>
                )}
              </select>
            </label>
          </div>
          <label>
            {t("Floor (optional)")}
            <select
              name="equipment_floor"
              disabled={!!roomId}
              value={effectiveFloorId}
              onChange={(event) => setFloorId(event.target.value)}
            >
              <option value="">{t("No floor assigned")}</option>
              {floors.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {String(candidate.name)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Search keywords")}
            <input
              name="equipment_keywords"
              value={keywords}
              onChange={(event) => setKeywords(event.target.value)}
            />
          </label>
          <label className="equipment-editor-color">
            {t("Marker color")}
            <input
              name="equipment_color"
              type="color"
              value={color}
              onChange={(event) => {
                setColor(event.target.value);
                setColorChanged(true);
              }}
            />
          </label>
          <label>
            {t("Equipment photo")}
            <span className="equipment-editor-upload">
              <ImagePlus size={17} aria-hidden="true" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (selected) {
                    setPhoto(selected);
                    identity.current.photoPath = "";
                  }
                }}
              />
            </span>
            <small>{t("Photos remain private owner media.")}</small>
          </label>
          <label>
            {t("Attachment links")}
            <textarea
              name="equipment_attachment_links"
              rows={3}
              value={links}
              onChange={(event) => setLinks(event.target.value)}
              placeholder="https://"
            />
            <small>
              {t(
                "One HTTPS link per line. Original source attachments are preserved.",
              )}
            </small>
          </label>
        </section>
        <details className="equipment-editor-publication">
          <summary>{t("Review and public visibility")}</summary>
          <label>
            {t("Review status")}
            <select
              value={review}
              onChange={(event) => {
                setReview(event.target.value);
                if (event.target.value !== "Approved") setPublished(false);
              }}
            >
              {["Pending", "Approved", "Rejected"].map((value) => (
                <option key={value} value={value}>
                  {t(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={published}
              disabled={review !== "Approved"}
              onChange={(event) => setPublished(event.target.checked)}
            />
            {t("Show in Public Experience")}
          </label>
          <p className="muted">
            {t(
              "Public equipment requires approval and a published floor and building. If a room is assigned, that room must also be published.",
            )}
          </p>
        </details>
        <details className="equipment-editor-source">
          <summary>{t("Original 3D tag reference")}</summary>
          <dl>
            <dt>{t("3D Model ID")}</dt>
            <dd>
              <bdi>{String(scan.model_id || "")}</bdi>
            </dd>
            <dt>{t("Tag reference")}</dt>
            <dd>
              <bdi>{identity.current.tagId}</bdi>
            </dd>
          </dl>
          <p className="muted">
            {t(
              "Saving changes ConnectLabs equipment only. Original Matterport tags are not modified.",
            )}
          </p>
        </details>
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="equipment-editor-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {t("Cancel")}
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? t("Saving…") : t("Save Equipment")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
