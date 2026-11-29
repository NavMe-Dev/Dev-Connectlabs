import { t, useTranslation } from "../i18n";
import { useState, type FormEvent } from "react";
import { client, message } from "../lib/client";
import {
  save,
  remove,
  uploadImage,
  ensureSpaceCategoryAvailable,
  type Data,
} from "../lib/data";
import { saveScan } from "../lib/scan-management";
import { floorDisplayName } from "../lib/floor-label";
import { occupancyStatusLabel } from "../lib/occupancy";
import {
  SPACE_CATEGORIES,
  requireSpaceCategory,
  spaceCategory,
} from "../lib/space-categories";
import { statuses, type Row, type Entity } from "../lib/types";
import { Modal } from "./Dialog";
import { AmenityFields, parseAmenityForm } from "./AmenityFields";
import { SpaceOptionFields } from "./SpaceOptionFields";
type Field = {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
};
const text = (
  key: string,
  label: string,
  required = false,
  type = "text",
): Field => ({ key, label, required, type });
export function EntityForm({
  entity,
  row,
  defaults = {},
  data,
  userId,
  buildingId,
  floorId,
  onClose,
  onSaved,
  onOptionsChanged,
}: {
  entity: Entity;
  row?: Row;
  defaults?: Partial<Row>;
  data: Data;
  userId: string;
  buildingId: string;
  floorId?: string;
  onClose: () => void;
  onSaved: (row: Row) => void;
  onOptionsChanged?: () => void;
}) {
  useTranslation();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [bid, setBid] = useState(
    row?.building_id ||
      defaults.building_id ||
      buildingId ||
      data.buildings[0]?.id ||
      "",
  );
  const [floorIds, setFloorIds] = useState<string[]>(
    row
      ? data.scan_floors
          .filter((s) => s.scan_id === row.id)
          .map((s) => String(s.floor_id))
      : floorId
        ? [floorId]
        : [],
  );
  const [file, setFile] = useState<File | null>(null);
  const [categoryValue, setCategoryValue] = useState(
    () => spaceCategory(row || { id: "", ...defaults }) || "",
  );
  const [typeValue, setTypeValue] = useState(
    String(row?.id ? row.type || "" : ""),
  );
  const options = (rows: Row[], floors = false) =>
    rows.map((r) => ({
      value: r.id,
      label: floors ? floorDisplayName(r) : r.name || r.id,
    }));
  const select = (
    key: string,
    label: string,
    choices: { value: string; label: string }[],
    required = true,
  ): Field => ({ key, label, type: "select", options: choices, required });
  const fixed = (
    values: readonly string[],
    display: (value: string) => string = (value) => value,
  ) => values.map((value) => ({ value, label: display(value) }));
  const fields: Field[] =
    entity === "buildings"
      ? [
          text("name", "Building name", true),
          text("description", "Description", false, "textarea"),
          text("address", "Street address"),
          text("city", "City"),
          text("state", "State"),
          text("country", "Country"),
          text("postal_code", "Postal code"),
          text("total_floors", "Total floors", true, "number"),
        ]
      : entity === "floors"
        ? [
            text("name", "Floor name", true),
            text("floor_number", "Floor number", true, "number"),
            text("display_order", "Display order", true, "number"),
            text("description", "Description", false, "textarea"),
            select(
              "status",
              "Availability",
              fixed(["Available", "Maintenance", "Inactive"]),
            ),
          ]
        : entity === "scans"
          ? [
              text("name", "3D Space name"),
              text("original_url", "3D Tour URL", true, "url"),
              text("description", "Notes", false, "textarea"),
            ]
          : entity === "spaces"
            ? [
                text("name", "Space name"),
                text("office_number", "Office number", true),
                select(
                  "floor_id",
                  "Floor",
                  options(
                    data.floors.filter((f) => f.building_id === bid),
                    true,
                  ),
                  false,
                ),
                select("category", "Category", fixed(SPACE_CATEGORIES)),
                text("type", "Space type", true),
                select(
                  "status",
                  "Status",
                  statuses.map((status) => ({
                    value: status,
                    label: occupancyStatusLabel(status),
                  })),
                ),
                text("area", "Area (m²)", true, "number"),
                text("capacity", "Capacity", true, "number"),
                text(
                  "monthly_rent",
                  "Monthly rent (optional)",
                  false,
                  "number",
                ),
                text("description", "Description", false, "textarea"),
                text("amenities", "Amenities (comma separated)"),
              ]
            : entity === "markers"
              ? [
                  text("title", "Marker title", true),
                  select("type", "Marker type", fixed(["Office", "Coworking"])),
                  select("visible", "Visibility", [
                    { value: "true", label: "Visible" },
                    { value: "false", label: "Hidden" },
                  ]),
                ]
              : entity === "companies"
                ? [
                    text("name", "Company name", true),
                    text("description", "Description", false, "textarea"),
                    text("contact_name", "Contact name"),
                    text("contact_email", "Contact email", false, "email"),
                    text("contact_phone", "Contact phone", false, "tel"),
                    select("status", "Status", fixed(["Active", "Inactive"])),
                  ]
                : [
                    select(
                      "space_id",
                      "Space",
                      options(data.spaces.filter((s) => s.building_id === bid)),
                    ),
                    select(
                      "company_id",
                      "Company",
                      options(
                        data.companies.filter((c) => c.building_id === bid),
                      ),
                    ),
                    text("starts_on", "Occupancy starts", true, "date"),
                    text(
                      "ends_on",
                      "Occupancy ends (exclusive)",
                      false,
                      "date",
                    ),
                  ];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    let uploadedPath: string | undefined;
    let provisionalBuildingId: string | undefined;
    try {
      const values: Record<string, unknown> = {};
      const form = new FormData(event.currentTarget);
      for (const f of fields) {
        const v = String(form.get(f.key) || "").trim();
        values[f.key] =
          f.type === "number"
            ? v === "" && f.key === "monthly_rent"
              ? null
              : Number(v)
            : v;
      }
      if (entity === "markers") values.visible = values.visible === "true";
      if (entity === "spaces") {
        values.category = requireSpaceCategory(values.category);
        if (typeof values.type !== "string" || !values.type.trim())
          throw new Error("Choose a Space Type for this space.");
        await ensureSpaceCategoryAvailable();
      }
      if (entity === "spaces") values.floor_id = values.floor_id || null;
      if (entity === "spaces") values.amenities = parseAmenityForm(form);
      if (entity === "occupancies" && !values.ends_on) values.ends_on = null;
      let result: Row;
      if (entity === "scans") {
        result = await saveScan({
          id: row?.id,
          buildingId: bid,
          name: String(values.name || ""),
          url: String(values.original_url),
          notes: String(values.description || ""),
          floorIds,
        });
      } else {
        if (entity === "buildings") {
          if (!row) values.owner_id = userId;
        } else values.building_id = bid;
        if (file && entity !== "buildings") {
          const path = await uploadImage(file, bid);
          uploadedPath = path;
          values[
            entity === "companies"
              ? "logo"
              : entity === "spaces"
                ? "photos"
                : "image"
          ] =
            entity === "spaces"
              ? [...((row?.photos as string[]) || []), path]
              : path;
        }
        if (file && entity === "buildings" && row) {
          uploadedPath = await uploadImage(file, row.id);
          values.image = uploadedPath;
        }
        result = await save(entity, values, row?.id);
        if (file && entity === "buildings" && !row) {
          provisionalBuildingId = result.id;
          uploadedPath = await uploadImage(file, result.id);
          result = await save(entity, { image: uploadedPath }, result.id);
          provisionalBuildingId = undefined;
        }
      }
      onSaved(result);
    } catch (e) {
      // Compensate a failed multi-step image save; never delete a pre-existing building.
      if (uploadedPath)
        await client().storage.from("spatial-images").remove([uploadedPath]);
      if (provisionalBuildingId) {
        try {
          await remove("buildings", provisionalBuildingId);
        } catch {
          setError(
            "The building was created, but its image failed. Close this form and edit the saved building to retry.",
          );
          return;
        }
      }
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const title = t(row ? "Edit {{value0}}" : "Add {{value0}}", {
    value0: t(
      {
        buildings: "building",
        floors: "floor",
        scans: "3D Space",
        spaces: "space",
        companies: "company",
        equipment: "equipment",
        occupancies: "company assignment",
        markers: "marker",
        space_categories: "space category",
        space_types: "space type",
      }[entity],
    ),
  });
  return (
    <Modal
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
      drawer={["spaces", "markers"].includes(entity)}
    >
      <form onSubmit={submit} className="entity-form">
        {entity !== "buildings" && (
          <label>
            {t("Building")}
            <select
              value={bid}
              disabled={Boolean(row)}
              required
              onChange={(e) => {
                setBid(e.target.value);
                setFloorIds([]);
              }}
            >
              <option value="">{t("Select building")}</option>
              {data.buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {fields.map((f) => {
          if (
            entity === "spaces" &&
            f.key === "amenities" &&
            data._master_data_ready
          )
            return (
              <AmenityFields
                key="amenities"
                options={(data.amenities || []).filter(
                  (a) => a.building_id === bid,
                )}
                initial={(row?.amenities as string[]) || []}
              />
            );
          if (entity === "spaces" && f.key === "category")
            return (
              <SpaceOptionFields
                managed={data._master_data_ready}
                categories={data.space_categories.filter(
                  (item) => item.building_id === bid,
                )}
                types={data.space_types.filter(
                  (item) => item.building_id === bid,
                )}
                key="space-option-fields"
                category={categoryValue}
                type={typeValue}
                onCategoryChange={setCategoryValue}
                onTypeChange={setTypeValue}
              />
            );
          if (entity === "spaces" && f.key === "type") return null;
          return (
            <label key={f.key}>
              {t(f.label)}
              {f.required && <span className="required"> *</span>}
              {f.type === "select" ? (
                <select
                  key={`${f.key}-${bid}`}
                  name={f.key}
                  defaultValue={String(
                    (entity === "spaces" && f.key === "category"
                      ? spaceCategory(row || { id: "", ...defaults }) || ""
                      : entity === "spaces" && f.key === "status" && row
                        ? statuses.includes(String(row.status))
                          ? row.status
                          : ""
                        : row?.[f.key]) ??
                      defaults[f.key] ??
                      (f.key === "floor_id"
                        ? floorId
                        : ["status", "type"].includes(f.key)
                          ? f.options?.[0]?.value
                          : "") ??
                      "",
                  )}
                  required={f.required}
                >
                  <option value="">
                    {t("Select")} {t(f.label)}
                  </option>
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {f.key.endsWith("_id") ? o.label : t(o.label)}
                    </option>
                  ))}
                </select>
              ) : f.type === "textarea" ? (
                <textarea
                  name={f.key}
                  defaultValue={String(row?.[f.key] || "")}
                  rows={3}
                />
              ) : (
                <input
                  name={f.key}
                  type={f.type}
                  required={f.required}
                  maxLength={f.type === "number" ? undefined : 2000}
                  min={
                    f.type === "number" &&
                    f.key !== "floor_number" &&
                    f.key !== "display_order"
                      ? 0
                      : undefined
                  }
                  step={
                    ["area", "monthly_rent"].includes(f.key)
                      ? "0.01"
                      : undefined
                  }
                  defaultValue={
                    Array.isArray(row?.[f.key])
                      ? (row?.[f.key] as string[]).join(", ")
                      : String(
                          row?.[f.key] ??
                            defaults[f.key] ??
                            (f.type === "number" && f.key !== "monthly_rent"
                              ? f.key === "capacity"
                                ? 1
                                : 0
                              : f.key === "starts_on"
                                ? new Date().toISOString().slice(0, 10)
                                : ""),
                        )
                  }
                />
              )}
            </label>
          );
        })}
        {entity === "scans" && (
          <fieldset>
            <legend>{t("Associated floors")}</legend>
            <p className="muted">
              {t(
                "Select only the floors this 3D Space covers. Removing an association also removes its custom markers.",
              )}
            </p>
            {data.floors
              .filter((f) => f.building_id === bid)
              .map((f) => (
                <label className="check" key={f.id}>
                  <input
                    type="checkbox"
                    checked={floorIds.includes(f.id)}
                    onChange={(e) =>
                      setFloorIds((prev) =>
                        e.target.checked
                          ? [...prev, f.id]
                          : prev.filter((id) => id !== f.id),
                      )
                    }
                  />
                  {floorDisplayName(f)}
                </label>
              ))}
            {!data.floors.some((f) => f.building_id === bid) && (
              <p>
                {t(
                  "No floors yet. You can save the 3D Space and link floors later.",
                )}
              </p>
            )}
          </fieldset>
        )}
        {["buildings", "floors", "spaces", "companies"].includes(entity) && (
          <label>
            {entity === "companies" ? t("Logo") : t("Photo")}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
            <small>{t("JPEG, PNG or WebP · up to 5 MB")}</small>
          </label>
        )}
        {error && (
          <p role="alert" className="error">
            {t(error)}
          </p>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
            disabled={busy}
          >
            {t("Cancel")}
          </button>
          <button className="button primary" disabled={busy}>
            {busy
              ? t("Saving…")
              : t(entity === "scans" ? "Save & open 3D Space" : "Save changes")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
