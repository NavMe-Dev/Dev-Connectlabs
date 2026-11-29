import { t, useTranslation } from "../i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { client, message } from "../lib/client";
import {
  spaceAssignment,
  roomLabel,
  occupancyText,
  remove,
  save,
  spaceTypeLabel,
  spaceStatus,
  uploadImage,
  ensureSpaceCategoryAvailable,
  SpaceCategorySchemaError,
  SpaceTypeSchemaError,
  type Data,
} from "../lib/data";
import { pearlPlan } from "../lib/blueprint";
import {
  businessDate,
  draftAssignmentStatus,
  normalizeOccupancyStatus,
  occupancyStatusLabel,
} from "../lib/occupancy";
import { floorDisplayName } from "../lib/floor-label";
import { requireSpaceCategory, spaceCategory } from "../lib/space-categories";
import { statuses, type Row } from "../lib/types";
import type { Position } from "../lib/matterport";
import { Modal } from "./Dialog";
import { CompanyProfileForm } from "./CompanyManagement";
import { EquipmentManager } from "./EquipmentManager";
import { AmenityFields, parseAmenityForm } from "./AmenityFields";
import { SpaceOptionFields } from "./SpaceOptionFields";

export function SpacePanel({
  row,
  scan,
  data,
  position,
  editable,
  onRefresh,
  onClose,
  onMove,
  onView3D,
  onSetViewpoint,
  hasViewpoint,
  nativeTagCandidates = [],
  onFocusEquipment,
}: {
  row: Row;
  scan: Row;
  data: Data;
  position: Position | null;
  editable: boolean;
  onRefresh: () => Promise<void>;
  onClose: () => void;
  onMove: () => void;
  onView3D?: () => void;
  onSetViewpoint?: () => void;
  hasViewpoint?: boolean;
  nativeTagCandidates?: Row[];
  onFocusEquipment?: (equipment: Row) => void;
}) {
  useTranslation();
  const active = spaceAssignment(data, row);
  const sourceRoom = data.blueprints.some(
    (blueprint) =>
      blueprint.scan_id === scan.id && blueprint.source_key === "pearl-l7",
  )
    ? pearlPlan.rooms.find(
        (r) =>
          r.room_number.toLowerCase() ===
          String(row.office_number).trim().toLowerCase(),
      )
    : undefined;
  const isL30 =
    String(row.office_number || "")
      .trim()
      .toUpperCase() === "L-30";
  const [suggestion, setSuggestion] = useState(isL30 ? "TractBio" : "");
  const [creatingCompany, setCreatingCompany] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState("");
  const [dirty, setDirty] = useState(false);
  const [confirmation, setConfirmation] = useState<
    { type: "remove"; marker: Row } | { type: "move" } | null
  >(null);
  const [visibility, setVisibility] = useState<Record<string, boolean>>({});
  const [ending, setEnding] = useState(false);
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [companyId, setCompanyId] = useState(String(active?.company_id || ""));
  const [companySearch, setCompanySearch] = useState("");
  const [categoryValue, setCategoryValue] = useState(
    () => spaceCategory(row) || "",
  );
  const [typeValue, setTypeValue] = useState(
    String(row.id ? row.type || "" : ""),
  );
  const company = data.companies.find((c) => c.id === companyId);
  const [confirmedStatus, setStatus] = useState<string>(
    row.id && !statuses.includes(String(row.status))
      ? ""
      : normalizeOccupancyStatus(spaceStatus(data, row)),
  );
  const [startsOn, setStartsOn] = useState(
    String(active?.starts_on || businessDate()),
  );
  const [endsOn, setEndsOn] = useState(String(active?.ends_on || ""));
  const [leaseStart, setLeaseStart] = useState(
    String(active?.lease_starts_on || ""),
  );
  const [leaseEnd, setLeaseEnd] = useState(String(active?.lease_ends_on || ""));
  const status =
    companyId && !ending
      ? draftAssignmentStatus(startsOn, endsOn)
      : confirmedStatus;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const progress = useRef({
    spaceId: row.id,
    companyId: "",
    assignmentId: active?.id || "",
    markerId: "",
    photoPath: "",
  });
  const markers = data.markers.filter(
    (m) => m.space_id === row.id && m.scan_id === scan.id,
  );
  const linkedFloors = data.scan_floors
    .filter((f) => f.scan_id === scan.id)
    .map((f) => f.floor_id);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !editable) return;
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    const get = (key: string) => String(values.get(key) || "").trim();
    const p = progress.current;
    let changesSaved = false;
    try {
      if (!get("office_number")) throw new Error("Enter the room number.");
      const category = requireSpaceCategory(get("category"));
      if (!get("type")) throw new Error("Choose a Space Type for this space.");
      await ensureSpaceCategoryAvailable();
      if (!statuses.includes(status))
        throw new Error(
          "Choose Occupied, Available, Reserved or Common before saving this space.",
        );
      if (active && !companyId && !ending)
        throw new Error(
          "Use End assignment to retain the occupancy history before confirming Available.",
        );
      const cid = companyId;
      const bid = String(scan.building_id);
      const starts = get("starts_on"),
        ends = get("ends_on");
      if (companyId && (!starts || (ends && ends <= starts)))
        throw new Error("Occupancy end must be after its start date.");
      if (active && cid !== active.company_id && !ending)
        throw new Error(
          "End and save the current assignment before assigning another company. Its history will be retained.",
        );
      if (leaseStart && leaseEnd && leaseEnd < leaseStart)
        throw new Error("Lease end cannot be before lease start.");
      if (get("expected_move_out_on") && get("expected_move_out_on") < starts)
        throw new Error("Expected move-out cannot be before move-in.");
      if (
        companyId &&
        data.occupancies.some(
          (o) =>
            !o.ended_at &&
            o.space_id === p.spaceId &&
            o.id !== p.assignmentId &&
            String(o.starts_on) < (ends || "9999-12-31") &&
            String(o.ends_on || "9999-12-31") > starts,
        )
      )
        throw new Error(
          "This space already has a company assignment during those dates. Choose a non-overlapping period.",
        );
      const assignmentMetadata = {
        move_in_on: get("move_in_on") || null,
        lease_starts_on: leaseStart || null,
        lease_ends_on: leaseEnd || null,
        expected_move_out_on: get("expected_move_out_on") || null,
        private_notes: get("private_notes"),
      };
      let metadataAvailable =
        "private_notes" in (active || data.occupancies[0] || {});
      if (
        cid &&
        !metadataAvailable &&
        Object.values(assignmentMetadata).some(Boolean)
      ) {
        const probe = await client()
          .from("spatial_occupancies")
          .select("private_notes")
          .limit(0);
        metadataAvailable = !probe.error;
        if (!metadataAvailable)
          throw new Error(
            "Assignment dates and private notes need the pending database migration before they can be saved.",
          );
      }
      if (photo && !p.photoPath) p.photoPath = await uploadImage(photo, bid);
      const savedSpace = await save(
        "spaces",
        {
          building_id: bid,
          floor_id: get("floor_id") || null,
          name: get("name"),
          office_number: get("office_number"),
          category,
          type: get("type"),
          status: normalizeOccupancyStatus(status),
          area: Number(get("area")),
          capacity: Number(get("capacity")),
          description: get("description"),
          amenities: parseAmenityForm(values),
          ...(p.photoPath
            ? {
                photos: [
                  ...new Set([
                    ...((row.photos as string[]) || []),
                    p.photoPath,
                  ]),
                ],
              }
            : {}),
        },
        p.spaceId || undefined,
      );
      changesSaved = true;
      p.spaceId = savedSpace.id;
      if (cid) {
        const assignment = await save(
          "occupancies",
          {
            building_id: bid,
            space_id: p.spaceId,
            company_id: cid,
            starts_on: starts,
            ends_on: ends || null,
            ...(metadataAvailable ? assignmentMetadata : {}),
          },
          p.assignmentId || undefined,
        );
        p.assignmentId = assignment.id;
      } else if (ending && p.assignmentId) {
        const { error: endError } = await client().rpc(
          "spatial_end_assignment",
          { assignment_id: p.assignmentId, end_date: endDate },
        );
        if (endError) throw endError;
        p.assignmentId = "";
      }
      for (const marker of markers) {
        const changes: Record<string, unknown> = {};
        if (marker.title !== roomLabel(savedSpace))
          changes.title = roomLabel(savedSpace);
        if (marker.id in visibility && visibility[marker.id] !== marker.visible)
          changes.visible = visibility[marker.id];
        if (Object.keys(changes).length)
          await save("markers", changes, marker.id);
      }
      if (position) {
        const marker = await save(
          "markers",
          {
            building_id: bid,
            scan_id: scan.id,
            space_id: p.spaceId,
            floor_id: savedSpace.floor_id,
            title: roomLabel(savedSpace),
            type: savedSpace.type === "Coworking area" ? "Coworking" : "Office",
            visible: true,
            position_x: position.x,
            position_y: position.y,
            position_z: position.z,
          },
          p.markerId || undefined,
        );
        p.markerId = marker.id;
      }
      await onRefresh();
      onClose();
    } catch (e) {
      setError(
        !changesSaved ||
          e instanceof SpaceCategorySchemaError ||
          e instanceof SpaceTypeSchemaError
          ? message(e)
          : `${message(e)} Some changes may already be saved. You can retry safely in this panel.`,
      );
      if (
        !(e instanceof SpaceCategorySchemaError) &&
        !(e instanceof SpaceTypeSchemaError)
      )
        await onRefresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  async function removeMarker(marker: Row) {
    if (busy || !editable) return;
    setBusy(true);
    setError("");
    try {
      await remove("markers", marker.id);
      setConfirmation(null);
      await onRefresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function moveMarker() {
    if (dirty) setConfirmation({ type: "move" });
    else onMove();
  }
  function useSuggestion() {
    const label = suggestion.trim();
    if (!label) return;
    const existing = data.companies.find(
      (c) =>
        c.building_id === scan.building_id &&
        c.name?.trim().toLowerCase().replace(/\s/g, "") ===
          label.toLowerCase().replace(/\s/g, ""),
    );
    if (existing && !existing.archived_at && existing.status === "Active")
      setCompanyId(existing.id);
    else if (existing)
      setError(
        "This company is inactive or archived. Restore its profile before assigning it.",
      );
    else {
      setNewCompanyName(label);
      setCreatingCompany(true);
    }
    setDirty(true);
  }
  if (!editable)
    return (
      <Modal
        title={t("Owner access required")}
        drawer
        interactive
        onClose={onClose}
      >
        <p role="alert">
          {t(
            "You are not authorized to edit this property or view private company contacts.",
          )}
        </p>
      </Modal>
    );
  return (
    <Modal
      title={
        row.id
          ? t("{{value0}}{{value1}}", {
              value0: row.office_number || "Room",
              value1: row.name ? ` · ${row.name}` : "",
            })
          : position
            ? t("Create space at selected position")
            : t("Register blueprint room")
      }
      drawer
      interactive
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="entity-form owner-space-form"
        style={creatingCompany ? { display: "none" } : undefined}
        onSubmit={submit}
        onChange={() => setDirty(true)}
      >
        <div className="owner-room-summary">
          <span className="eyebrow">
            {t("ROOM")}
            {row.office_number ? String(row.office_number) : t("NOT NUMBERED")}
          </span>
          <strong>
            {row.id
              ? company?.name ||
                (companyId
                  ? t("Company profile unavailable")
                  : t("No company assigned"))
              : t("New room")}
          </strong>
          {companyId !== String(active?.company_id || "") && (
            <small className="owner-company-unsaved">
              {t("Unsaved company selection")}
            </small>
          )}
          <span className={`owner-status ${status.toLowerCase()}`}>
            {status === "Occupied" && !companyId
              ? t("Occupied — company not recorded")
              : t(occupancyStatusLabel(status))}
          </span>
          {Boolean(company?.description) && (
            <small className="owner-company-description">
              {t(String(company?.description))}
            </small>
          )}
          {Boolean(company?.contact_name) && (
            <small>
              {t("Contact:")}
              {String(company?.contact_name)}
            </small>
          )}
          {Boolean(company?.contact_email) && (
            <small>
              {t("Email:")}
              {String(company?.contact_email)}
            </small>
          )}
          {Boolean(company?.contact_phone) && (
            <small>
              {t("Phone:")}
              {String(company?.contact_phone)}
            </small>
          )}
          <small>
            {t(spaceTypeLabel(row.type, "Private Office"))}
            {t("· Capacity")} {String(row.capacity ?? 1)} ·{" "}
            {markers.length
              ? t("Marker linked")
              : position
                ? t("Position selected")
                : t("No marker in this 3D Space")}
          </small>
        </div>
        {Boolean(row.inventory_member_label) && (
          <p className="muted">
            {t("Workbook member")}: {String(row.inventory_member_label)} ·{" "}
            {t("Company assignment history is retained separately.")}
          </p>
        )}
        <div className="owner-space-shortcuts">
          {onView3D && row.id && (
            <button
              type="button"
              className="button secondary"
              onClick={onView3D}
            >
              {t("Go to Room in 3D")}
            </button>
          )}
          {row.id && editable && onSetViewpoint && (
            <button
              type="button"
              className="button secondary"
              onClick={onSetViewpoint}
            >
              {hasViewpoint
                ? t("Replace Room Viewpoint")
                : t("Set Room Viewpoint")}
            </button>
          )}
        </div>
        {row.id && !hasViewpoint && (
          <p className="muted">
            {t("No saved entrance viewpoint for this room in this 3D Space.")}
          </p>
        )}
        {sourceRoom && (
          <p className="muted">
            {t("FloorPlan source:")}
            {sourceRoom.room_type}
            {sourceRoom.area_sf
              ? t(" · {{value0}} SF", { value0: sourceRoom.area_sf })
              : t(" · Area not printed")}
            {t(". Source area is separate from the editable room area.")}
          </p>
        )}
        {row.occupancy_source === "inventory" && (
          <p className="muted">
            {t(
              "Reviewed inventory controls availability. Company assignment history is retained.",
            )}
          </p>
        )}
        <h3 className="owner-section-heading">{t("Room details")}</h3>
        <p className="muted">
          {position
            ? t("A real model surface is selected. Saving adds its marker.")
            : t("Edit this registered space without leaving the 3D Viewer.")}
        </p>
        <fieldset disabled={!editable || busy} className="space-fields">
          <label>
            {t("Room number")}
            <input
              name="office_number"
              required
              defaultValue={String(row.office_number || "")}
              maxLength={160}
            />
          </label>
          <label>
            {t("Space name (optional)")}
            <input
              name="name"
              aria-label={t("Space name")}
              maxLength={160}
              defaultValue={row.name || ""}
            />
          </label>
          <p className="muted">
            {t(
              "The space name is the room label. It does not create or confirm a company assignment.",
            )}
          </p>
          <label>
            {t("Floor (optional)")}
            <select
              name="floor_id"
              defaultValue={row.floor_id || ""}
              onChange={(e) => {
                if (
                  markers.length &&
                  (e.target.value || null) !== (row.floor_id || null)
                ) {
                  e.target.value = String(row.floor_id || "");
                  setError(
                    "Remove this space’s markers before changing its floor.",
                  );
                }
              }}
            >
              <option value="">{t("No assigned floor")}</option>
              {data.floors
                .filter((f) => linkedFloors.includes(f.id))
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {floorDisplayName(f)}
                  </option>
                ))}
            </select>
          </label>
          <SpaceOptionFields
            managed={data._master_data_ready}
            categories={data.space_categories.filter(
              (item) => item.building_id === scan.building_id,
            )}
            types={data.space_types.filter(
              (item) => item.building_id === scan.building_id,
            )}
            category={categoryValue}
            type={typeValue}
            onCategoryChange={setCategoryValue}
            onTypeChange={setTypeValue}
          />
          <label>
            {t("Confirmed occupancy")}
            <select
              aria-label={t("Confirmed occupancy")}
              disabled={ending || !!companyId}
              value={status}
              required
              onChange={(e) => setStatus(e.target.value)}
            >
              {!status && (
                <option value="" disabled>
                  {t("Choose a confirmed occupancy status")}
                </option>
              )}
              {["Available", "Occupied", "Reserved"].map((s) => (
                <option key={s} value={s}>
                  {t(occupancyStatusLabel(s))}
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            {t(
              "Company and dates automatically determine Occupied or Reserved. Without an assignment, Available requires your confirmation.",
            )}
          </p>
          <label>
            {t("Description")}
            <textarea
              name="description"
              rows={3}
              defaultValue={row.description || ""}
            />
          </label>
          <label>
            {t("Capacity")}
            <input
              name="capacity"
              type="number"
              min="0"
              step="1"
              required
              defaultValue={Number(row.capacity ?? 1)}
            />
          </label>
          <label>
            {t("Area (m²)")}
            <input
              name="area"
              type="number"
              min="0"
              step="0.01"
              required
              defaultValue={Number(row.area || 0)}
            />
          </label>
          {data._master_data_ready ? (
            <AmenityFields
              options={(data.amenities || []).filter(
                (a) => a.building_id === scan.building_id,
              )}
              initial={(row.amenities as string[]) || []}
            />
          ) : (
            <label>
              {t("Amenities (comma separated)")}
              <input
                name="amenities"
                defaultValue={((row.amenities as string[]) || []).join(", ")}
              />
            </label>
          )}
          {((row.photos as string[]) || []).map((path) => (
            <SignedImage
              key={path}
              path={path}
              alt={t("{{value0}} photo", { value0: row.name || "Space" })}
            />
          ))}
          <label>
            {t("Space photo")}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                setPhoto(e.target.files?.[0] || null);
                progress.current.photoPath = "";
              }}
            />
          </label>
          <h3 className="owner-section-heading">{t("Company assignment")}</h3>
          <p className="owner-assignment-status" role="status">
            {company?.name || t(occupancyText(status, undefined, !!companyId))}
            {dirty && <small>{t("Changes are not saved yet.")}</small>}
          </p>
          {isL30 && !active && (
            <div className="company-suggestion">
              <strong>{t("Owner review required")}</strong>
              <p>
                {t(
                  "TractBio may be the company name for L-30. Confirm it yourself before saving an assignment.",
                )}
              </p>
              <label>
                {t("Suggested company")}
                <input
                  value={suggestion}
                  onChange={(e) => setSuggestion(e.target.value)}
                  maxLength={160}
                />
              </label>
              <button
                className="button secondary small"
                type="button"
                disabled={!suggestion.trim()}
                onClick={useSuggestion}
              >
                {t("Use suggestion")}
              </button>
              <small>
                {t(
                  "Selects an existing company or prepares a new one. Nothing is assigned until Save.",
                )}
              </small>
            </div>
          )}
          <label>
            {t("Search existing companies")}
            <input
              value={companySearch}
              onChange={(e) => setCompanySearch(e.target.value)}
              placeholder={t("Search by company name")}
            />
          </label>
          {active && !ending && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setEnding(true);
                setCompanyId("");
                setStatus("Available");
                setEndDate(
                  String(active.starts_on) >
                    new Date().toISOString().slice(0, 10)
                    ? String(active.starts_on)
                    : new Date().toISOString().slice(0, 10),
                );
                setDirty(true);
              }}
            >
              {t("End assignment and confirm Available")}
            </button>
          )}
          {ending && (
            <div className="owner-confirmation">
              <strong>
                {t("End this assignment and confirm the room as Available")}
              </strong>
              <p>
                {t(
                  "The company and assignment history will be retained. Room number and marker position stay unchanged. Nothing changes until Save.",
                )}
              </p>
              <label>
                {t("Assignment end date (exclusive)")}
                <input
                  type="date"
                  required
                  value={endDate}
                  min={String(active?.starts_on || "")}
                  max={
                    String(active?.starts_on || "") >
                    new Date().toISOString().slice(0, 10)
                      ? String(active?.starts_on)
                      : new Date().toISOString().slice(0, 10)
                  }
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setEnding(false);
                  setCompanyId(String(active?.company_id || ""));
                  setStatus(spaceStatus(data, row));
                }}
              >
                {t("Keep assignment")}
              </button>
            </div>
          )}
          <label>
            {t("Assign company")}
            <select
              value={companyId}
              disabled={ending}
              onChange={(e) => {
                setCompanyId(e.target.value);
                if (e.target.value) setStatus("Occupied");
              }}
            >
              <option value="">{t("No company assigned")}</option>
              {data.companies
                .filter(
                  (c) =>
                    c.building_id === scan.building_id &&
                    ((!c.archived_at && c.status === "Active") ||
                      c.id === companyId) &&
                    (c.id === companyId ||
                      c.name
                        ?.toLowerCase()
                        .includes(companySearch.toLowerCase())),
                )
                .map((c) => (
                  <option
                    key={c.id}
                    value={c.id}
                    disabled={!!active && c.id !== active.company_id}
                  >
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setNewCompanyName("");
              setCreatingCompany(true);
            }}
          >
            {t("Add New Company")}
          </button>
          {companyId && (
            <div className="space-fields">
              <p className="muted">
                {t(
                  "Manage the company profile centrally in Manage Companies. These dates and notes belong only to this space assignment.",
                )}
              </p>
              <label>
                {t("Occupancy starts (effective date)")}
                <input
                  name="starts_on"
                  type="date"
                  required
                  value={startsOn}
                  onChange={(e) => setStartsOn(e.target.value)}
                />
              </label>
              <label>
                {t("Occupancy ends (exclusive)")}
                <input
                  name="ends_on"
                  type="date"
                  value={endsOn}
                  onChange={(e) => setEndsOn(e.target.value)}
                />
              </label>
              <label>
                {t("Move-in date")}
                <input
                  name="move_in_on"
                  type="date"
                  defaultValue={String(active?.move_in_on || "")}
                />
              </label>
              <label>
                {t("Lease start date")}
                <input
                  name="lease_starts_on"
                  type="date"
                  value={leaseStart}
                  onChange={(event) => setLeaseStart(event.target.value)}
                />
              </label>
              <label>
                {t("Lease end date")}
                <input
                  name="lease_ends_on"
                  type="date"
                  value={leaseEnd}
                  onChange={(event) => setLeaseEnd(event.target.value)}
                />
              </label>
              <label>
                {t("Expected move-out date")}
                <input
                  name="expected_move_out_on"
                  type="date"
                  defaultValue={String(active?.expected_move_out_on || "")}
                />
              </label>
              <label>
                {t("Private occupancy notes")}
                <textarea
                  name="private_notes"
                  rows={3}
                  defaultValue={String(active?.private_notes || "")}
                />
              </label>
              {!("private_notes" in (active || data.occupancies[0] || {})) && (
                <p className="muted">
                  {t(
                    "Additional assignment dates and private notes require the pending database migration. Existing occupancy dates remain available.",
                  )}
                </p>
              )}
            </div>
          )}
          {row.id &&
            data.occupancies.some(
              (assignment) =>
                assignment.space_id === row.id &&
                (assignment.ended_at ||
                  (assignment.ends_on &&
                    String(assignment.ends_on) <= businessDate())),
            ) && (
              <div className="assignment-history">
                <strong>{t("Past assignments")}</strong>
                {data.occupancies
                  .filter(
                    (assignment) =>
                      assignment.space_id === row.id &&
                      (assignment.ended_at ||
                        (assignment.ends_on &&
                          String(assignment.ends_on) <= businessDate())),
                  )
                  .map((assignment) => (
                    <p key={assignment.id}>
                      {data.companies.find(
                        (c) => c.id === assignment.company_id,
                      )?.name || t("Company")}{" "}
                      · {String(assignment.starts_on)}
                      {t("to")}{" "}
                      {String(
                        assignment.actual_move_out_on || assignment.ends_on,
                      )}
                    </p>
                  ))}
              </div>
            )}
        </fieldset>
        {editable && row.id && (
          <EquipmentManager
            room={row}
            scan={scan}
            data={data}
            candidates={nativeTagCandidates}
            onRefresh={onRefresh}
            onFocus={onFocusEquipment}
          />
        )}
        {!!markers.length && (
          <section>
            <h3>{t("3D marker")}</h3>
            {markers.map((m) => (
              <div className="assignment" key={m.id}>
                <p>
                  {(visibility[m.id] ?? m.visible) ? t("Visible") : t("Hidden")}{" "}
                  · {String(m.title)}
                </p>
                <dl className="marker-facts">
                  <div>
                    <dt>{t("3D Space")}</dt>
                    <dd>{scan.name}</dd>
                  </div>
                  <div>
                    <dt>{t("Model coordinates")}</dt>
                    <dd>
                      {[m.position_x, m.position_y, m.position_z]
                        .map((v) => Number(v).toFixed(3))
                        .join(", ")}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("Marker ID")}</dt>
                    <dd>{m.id}</dd>
                  </div>
                </dl>
                {editable && (
                  <div className="actions">
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={moveMarker}
                    >
                      {t("Edit Marker Position")}
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={() => {
                        setVisibility((v) => ({
                          ...v,
                          [m.id]: !(v[m.id] ?? m.visible),
                        }));
                        setDirty(true);
                      }}
                    >
                      {(visibility[m.id] ?? m.visible)
                        ? t("Hide marker")
                        : t("Show marker")}
                    </button>
                    <button
                      type="button"
                      className="text-button danger"
                      disabled={busy}
                      onClick={() =>
                        setConfirmation({ type: "remove", marker: m })
                      }
                    >
                      {t("Remove Marker")}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
        {!markers.length && (
          <section className="marker-empty">
            <h3>{t("3D marker")}</h3>
            <p>
              {position
                ? t("Selected model coordinates: {{value0}}", {
                    value0: [position.x, position.y, position.z]
                      .map((v) => v.toFixed(3))
                      .join(", "),
                  })
                : t(
                    "No marker is linked to this room in the current 3D Space.",
                  )}
            </p>
            {row.id && (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={moveMarker}
              >
                {t("Place Marker at Doorway")}
              </button>
            )}
          </section>
        )}
        {confirmation && (
          <section
            className="owner-confirmation"
            role="alertdialog"
            aria-label={
              confirmation.type === "remove"
                ? t("Confirm marker removal")
                : t("Confirm marker repositioning")
            }
          >
            <h3>
              {confirmation.type === "remove"
                ? t("Remove this marker?")
                : t("Discard edits and reposition?")}
            </h3>
            <p>
              {confirmation.type === "remove"
                ? t(
                    "Only this 3D Space marker will be removed. The room, company and occupancy records will remain. You can place a new marker later.",
                  )
                : t(
                    "Repositioning closes this editor. Unsaved room and company edits will be discarded; a new position is saved only after you confirm it in the viewer.",
                  )}
            </p>
            <div className="actions">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setConfirmation(null)}
              >
                {t("Keep editing")}
              </button>
              <button
                type="button"
                className="button destructive"
                disabled={busy}
                onClick={() => {
                  if (confirmation.type === "remove")
                    void removeMarker(confirmation.marker);
                  else onMove();
                }}
              >
                {confirmation.type === "remove"
                  ? t("Confirm Remove Marker")
                  : t("Discard and reposition")}
              </button>
            </div>
          </section>
        )}
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="form-actions owner-save-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          {editable && (
            <button
              className="button primary"
              disabled={busy || !!confirmation}
            >
              {busy ? t("Saving…") : t("Save space and occupancy")}
            </button>
          )}
        </div>
      </form>
      {creatingCompany && (
        <CompanyProfileForm
          buildingId={String(scan.building_id)}
          data={data}
          initialName={newCompanyName}
          cancelLabel="Back to room"
          onCancel={() => setCreatingCompany(false)}
          onSaved={async (saved) => {
            await onRefresh();
            setCompanyId(saved.id);
            setCreatingCompany(false);
            setDirty(true);
          }}
        />
      )}
    </Modal>
  );
}

function SignedImage({ path, alt }: { path: string; alt: string }) {
  useTranslation();
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    setUrl("");
    void client()
      .storage.from("spatial-images")
      .createSignedUrl(path, 300)
      .then(({ data }) => {
        if (active) setUrl(data?.signedUrl || "");
      });
    return () => {
      active = false;
    };
  }, [path]);
  return url ? (
    <img className="space-private-image" src={url} alt={alt} />
  ) : null;
}
