import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router-dom";
import {
  Database,
  Download,
  Plus,
  RefreshCw,
  Search,
  Pencil,
  Trash2,
} from "lucide-react";
import { t, useTranslation } from "../i18n";
import { client, message } from "../lib/client";
import { masterDataErrorText } from "../lib/master-data-errors";
import { emptyData, loadData, type Data } from "../lib/data";
import type { Row } from "../lib/types";
import {
  masterTables,
  catalogTables,
  fieldLabel,
  masterValues,
  saveMasterRecord,
  deleteMasterRecord,
  exportDML,
  downloadFile,
  type MasterTable,
  type MasterField,
  type MasterSchema,
} from "../lib/master-data";
import schemaDDL from "../../supabase/migrations/20261112144250_workbook_spaces_desks.sql?raw";
import seedDML from "../../supabase/seeds/master_data.sql?raw";
import { requireSpaceCategory } from "../lib/space-categories";
import { Modal } from "./Dialog";
import { EntityForm } from "./EntityForm";
import { SpaceOptionFields } from "./SpaceOptionFields";
import BrandLogo from "./BrandLogo";
import { ThemeSwitcher } from "../theme";
import "./MasterData.css";

const rowName = (row: Row) =>
  String(
    (row.desk_number ? `Desk ${row.desk_number}` : undefined) ||
      row.name ||
      row.office_number ||
      row.title ||
      row.room_number ||
      row.source_key ||
      row.id,
  );

function RecordForm({
  table,
  fields,
  row,
  data,
  buildingId,
  onClose,
  onSaved,
}: {
  table: MasterTable;
  fields: MasterField[];
  row?: Row;
  data: Data;
  buildingId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  useTranslation();
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      fields
        .filter((f) => f.editable)
        .map((f) => [
          f.name,
          row?.[f.name] ?? (f.type === "boolean" ? f.default === "true" : ""),
        ]),
    ),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const update = (name: string, value: unknown) =>
    setValues((v) => ({ ...v, [name]: value }));
  const categories = data.space_categories.filter(
    (c) => c.building_id === buildingId,
  );
  const types = data.space_types.filter((c) => c.building_id === buildingId);
  const editable = fields.filter(
    (f) => f.editable && !(table === "spaces" && f.name === "type"),
  );
  const priority =
    table === "spaces"
      ? [
          "office_number",
          "name",
          "floor_id",
          "category",
          "status",
          "area",
          "capacity",
          "monthly_rent",
          "description",
          "amenities",
        ]
      : ["name", "category_id", "is_active", "sort_order"];
  const basic = editable.filter((f) => f.required || priority.includes(f.name));
  const advanced = editable.filter((f) => !basic.includes(f));
  const control = (field: MasterField) => {
    const value = values[field.name];
    if (table === "spaces" && field.name === "category")
      return (
        <SpaceOptionFields
          key={field.name}
          category={String(value || "")}
          type={String(values.type || "")}
          managed={data._master_data_ready}
          categories={categories}
          types={types}
          onCategoryChange={(v) => update("category", v)}
          onTypeChange={(v) => update("type", v)}
        />
      );
    let options = (data[field.reference as keyof Data] || []) as Row[];
    if (!Array.isArray(options)) options = [];
    options = options.filter((r) =>
      field.reference === "buildings"
        ? r.id === buildingId
        : r.building_id === buildingId,
    );
    const label = t(fieldLabel(field.name));
    const disabled =
      busy ||
      (!!row &&
        (field.name === "category_id" ||
          (table === "desks" && field.name === "space_id")));
    if (field.type === "boolean")
      return (
        <label className="master-checkbox" key={field.name}>
          <input
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange={(e) => update(field.name, e.target.checked)}
          />
          {label}
        </label>
      );
    const display =
      value && typeof value === "object"
        ? JSON.stringify(value, null, 2)
        : String(value ?? "");
    return (
      <label key={field.name}>
        {label}
        {field.required ? " *" : ""}
        {field.reference && options.length > 0 ? (
          <select
            aria-label={label}
            required={field.required}
            value={display}
            disabled={disabled}
            onChange={(e) => {
              const next = e.target.value;
              setValues((v) => ({
                ...v,
                [field.name]: next,
                ...(field.name === "scan_id" &&
                fields.some((f) => f.name === "model_id")
                  ? {
                      model_id:
                        data.scans.find((s) => s.id === next)?.model_id || "",
                    }
                  : {}),
              }));
            }}
          >
            <option value="">{t("Select")}</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {field.reference === "companies" ||
                field.reference === "buildings"
                  ? rowName(option)
                  : t(rowName(option))}
              </option>
            ))}
          </select>
        ) : ["json", "jsonb", "ARRAY"].includes(field.type) ||
          field.name.includes("description") ||
          field.name.includes("notes") ? (
          <textarea
            aria-label={label}
            rows={4}
            required={field.required}
            value={display}
            disabled={disabled}
            onChange={(e) => update(field.name, e.target.value)}
            placeholder={field.type === "ARRAY" ? '["value"]' : undefined}
          />
        ) : (
          <input
            aria-label={label}
            required={field.required}
            disabled={disabled}
            type={
              [
                "integer",
                "numeric",
                "double precision",
                "real",
                "bigint",
              ].includes(field.type)
                ? "number"
                : field.type === "date"
                  ? "date"
                  : "text"
            }
            step="any"
            value={display}
            onChange={(e) => update(field.name, e.target.value)}
          />
        )}
        {field.reference && !options.length && (
          <small>{t("Enter the existing record ID.")}</small>
        )}
      </label>
    );
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (table === "spaces") requireSpaceCategory(values.category);
      await saveMasterRecord(
        table,
        buildingId,
        masterValues(fields, values, !!row),
        row?.id,
      );
      await onSaved();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t(row ? "Edit record" : "Add record")}
      onClose={onClose}
      className="master-record-dialog"
    >
      <form onSubmit={submit} className="master-record-form">
        <p className="muted">
          {t(masterTables[table])}
          {row && (
            <>
              {" "}
              · <code>{row.id}</code>
            </>
          )}
        </p>
        {basic
          .sort((a, b) => {
            const x = priority.indexOf(a.name),
              y = priority.indexOf(b.name);
            return (x < 0 ? 100 : x) - (y < 0 ? 100 : y);
          })
          .map(control)}
        {advanced.length > 0 && (
          <details>
            <summary>{t("More fields")}</summary>
            <div className="master-record-form">{advanced.map(control)}</div>
          </details>
        )}
        {row && (
          <details>
            <summary>{t("Record details")}</summary>
            <pre>{JSON.stringify(row, null, 2)}</pre>
          </details>
        )}
        {error && (
          <p role="alert" className="error">
            {masterDataErrorText(error)}
          </p>
        )}
        <div className="master-form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button className="button primary" disabled={busy}>
            {t(busy ? "Saving…" : "Save changes")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function MasterData({ userId }: { userId: string }) {
  useTranslation();
  const [data, setData] = useState<Data>(emptyData),
    [buildingId, setBuildingId] = useState("");
  const [schema, setSchema] = useState<MasterSchema | null>(null),
    [table, setTable] = useState<MasterTable>("space_categories");
  const [rows, setRows] = useState<Row[]>([]),
    [query, setQuery] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [form, setForm] = useState<{ row?: Row } | null>(null),
    [newBuilding, setNewBuilding] = useState(false),
    [scanForm, setScanForm] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null),
    [confirmation, setConfirmation] = useState(""),
    [busy, setBusy] = useState(false);
  const version = useRef(0);
  const buildings = data.buildings.filter((b) => b.owner_id === userId);
  const fields =
    schema?.tables.find((item) => item.name === table)?.fields || [];
  const refreshData = useCallback(async () => {
    const next = await loadData();
    setData(next);
    setBuildingId((id) =>
      next.buildings.some((b) => b.id === id && b.owner_id === userId)
        ? id
        : next.buildings.find((b) => b.owner_id === userId)?.id || "",
    );
  }, [userId]);
  useEffect(() => {
    void refreshData()
      .catch((e) => setError(message(e)))
      .finally(() => setLoading(false));
  }, [refreshData]);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    if (!buildingId) {
      setRows([]);
      setSchema(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const schemaResult = await client().rpc(
        "spatial_master_data_schema",
        {
          p_building_id: buildingId,
        },
        { get: true },
      );
      if (schemaResult.error || schemaResult.data?.version !== 1)
        throw new Error(
          "Master Data needs the admin master-data database migration.",
        );
      const all: Row[] = [];
      for (let page = 0; ; page++) {
        const result = await client()
          .from(`spatial_${table}`)
          .select("*")
          .eq(table === "buildings" ? "id" : "building_id", buildingId)
          .order("id")
          .range(page * 500, page * 500 + 499);
        if (result.error) throw result.error;
        all.push(...result.data);
        if (result.data.length < 500) break;
      }
      if (request === version.current) {
        setSchema(schemaResult.data);
        setRows(all);
      }
    } catch (e) {
      if (request === version.current) {
        setError(message(e));
        setRows([]);
      }
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, [buildingId, table]);
  useEffect(() => {
    void refresh();
    return () => {
      version.current++;
    };
  }, [refresh]);
  const afterSaved = async () => {
    setForm(null);
    setNewBuilding(false);
    setScanForm(false);
    await refreshData();
    await refresh();
    setNotice("Changes saved.");
  };
  const visible = rows.filter((r) =>
    `${JSON.stringify(r)} ${t(rowName(r))} ${t(String(r.description || ""))}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase()),
  );
  async function remove() {
    if (!deleting || busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteMasterRecord(table, buildingId, deleting.id);
      setDeleting(null);
      setConfirmation("");
      await refreshData();
      if (table === "buildings") {
        setRows([]);
      } else await refresh();
      setNotice("Record deleted.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="master-data-page">
      <header className="experience-header">
        <Link to="/editor">
          <BrandLogo eager />
        </Link>
        <div className="actions">
          <ThemeSwitcher />
          <Link className="button secondary" to="/editor">
            {t("Back to Editor")}
          </Link>
        </div>
      </header>
      <div className="master-page-heading">
        <div>
          <span className="eyebrow">{t("Administration")}</span>
          <h1>
            <Database aria-hidden="true" />
            {t("Master Data")}
          </h1>
          <p>{t("Manage your property’s catalogs and records.")}</p>
        </div>
        <button className="button primary" onClick={() => setNewBuilding(true)}>
          <Plus size={16} />
          {t("Add building")}
        </button>
      </div>
      <div className="master-layout">
        <aside className="master-sidebar">
          <label>
            {t("Building")}
            <select
              value={buildingId}
              onChange={(e) => {
                setBuildingId(e.target.value);
                setQuery("");
                setNotice("");
              }}
            >
              <option value="">{t("Select building")}</option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <h2>{t("Master lists")}</h2>
          {catalogTables.map((key) => (
            <button
              key={key}
              aria-pressed={table === key}
              onClick={() => {
                setTable(key);
                setQuery("");
                setNotice("");
              }}
            >
              {t(masterTables[key])}
            </button>
          ))}
          <h2>{t("Application records")}</h2>
          {(Object.keys(masterTables) as MasterTable[])
            .filter((k) => !catalogTables.includes(k))
            .map((key) => (
              <button
                key={key}
                aria-pressed={table === key}
                onClick={() => {
                  setTable(key);
                  setQuery("");
                  setNotice("");
                }}
              >
                {t(masterTables[key])}
              </button>
            ))}
          <Link to="/publishing">{t("Publish & Preview")}</Link>
        </aside>
        <section className="master-main" aria-label={t("Master Data records")}>
          <div className="master-toolbar">
            <div>
              <h2>{t(masterTables[table])}</h2>
              <span className="muted">
                {visible.length} / {rows.length} {t("records")}
              </span>
            </div>
            <div className="actions">
              <button
                className="button secondary"
                disabled={loading || !buildingId}
                onClick={() => void refresh()}
                aria-label={t("Refresh")}
              >
                <RefreshCw size={16} />
              </button>
              <button
                className="button primary"
                disabled={!schema || loading || !buildingId}
                onClick={() =>
                  table === "buildings"
                    ? setNewBuilding(true)
                    : table === "scans"
                      ? setScanForm(true)
                      : setForm({})
                }
              >
                <Plus size={16} />
                {t("Add record")}
              </button>
            </div>
          </div>
          {catalogTables.includes(table) && (
            <p className="master-note">
              {t(
                "Renames update existing rooms. Used options cannot be deleted. Deactivate an option to stop offering it for new selections.",
              )}
            </p>
          )}
          <label className="master-search">
            <Search size={18} />
            <span className="sr-only">{t("Search records")}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search records")}
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {masterDataErrorText(error)}
            </p>
          )}
          {notice && (
            <p role="status" className="success">
              {t(notice)}
            </p>
          )}
          {loading ? (
            <p role="status">{t("Loading…")}</p>
          ) : !buildingId ? (
            <p>{t("Add or select a building to manage its data.")}</p>
          ) : (
            <div className="master-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("Name")}</th>
                    {table === "space_types" && <th>{t("Category")}</th>}
                    <th>{t("Details")}</th>
                    <th>{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>
                          {table === "companies" || table === "buildings"
                            ? rowName(row)
                            : t(rowName(row))}
                        </strong>
                        <small>{row.id}</small>
                      </td>
                      {table === "space_types" && (
                        <td>
                          {t(
                            String(
                              data.space_categories.find(
                                (c) => c.id === row.category_id,
                              )?.name ||
                                row.category_id ||
                                "",
                            ),
                          )}
                        </td>
                      )}
                      <td>
                        {row.is_active !== undefined
                          ? t(row.is_active ? "Active" : "Inactive")
                          : row.status
                            ? t(String(row.status))
                            : String(
                                (row.floor_id &&
                                  data.floors.find((f) => f.id === row.floor_id)
                                    ?.name) ||
                                  (row.scan_id &&
                                    data.scans.find((s) => s.id === row.scan_id)
                                      ?.name) ||
                                  "—",
                              )}
                      </td>
                      <td>
                        <div className="actions">
                          <button
                            className="button secondary small"
                            aria-label={t("Edit {{value0}}", {
                              value0: rowName(row),
                            })}
                            onClick={() => setForm({ row })}
                          >
                            <Pencil size={15} />
                            {t("Edit")}
                          </button>
                          <button
                            className="button secondary small danger-text"
                            aria-label={t("Delete {{value0}}", {
                              value0: rowName(row),
                            })}
                            onClick={() => {
                              setDeleting(row);
                              setConfirmation("");
                              setError("");
                            }}
                          >
                            <Trash2 size={15} />
                            {t("Delete")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visible.length && <p>{t("No records found.")}</p>}
            </div>
          )}
          <details className="master-sql">
            <summary>
              <Download size={16} />
              {t("SQL scripts and data exports")}
            </summary>
            <p>
              {t(
                "Download schema migrations or an insert-only SQL snapshot of the selected table. Review SQL before importing; exports include private data from your selected building.",
              )}
            </p>
            <div className="actions">
              <button
                className="button secondary"
                onClick={() =>
                  downloadFile("admin_master_data_ddl.sql", schemaDDL)
                }
              >
                {t("Download DDL")}
              </button>
              <button
                className="button secondary"
                onClick={() => downloadFile("master_data_seed.sql", seedDML)}
              >
                {t("Download seed SQL")}
              </button>
              <button
                className="button secondary"
                disabled={!schema || loading}
                onClick={() =>
                  downloadFile(
                    `${table}_dml.sql`,
                    exportDML(table, fields, rows),
                  )
                }
              >
                {t("Download DML")}
              </button>
              <button
                className="button secondary"
                disabled={!schema || loading}
                onClick={() =>
                  downloadFile(
                    `${table}.json`,
                    JSON.stringify(rows, null, 2),
                    "application/json",
                  )
                }
              >
                {t("Export JSON")}
              </button>
              <button
                className="button secondary"
                disabled={!schema || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const result = await client().rpc(
                      "spatial_seed_master_data",
                      { p_building_id: buildingId },
                    );
                    if (result.error) throw result.error;
                    await afterSaved();
                  } catch (e) {
                    setError(message(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t("Restore missing defaults")}
              </button>
            </div>
          </details>
        </section>
      </div>
      {form && (
        <RecordForm
          key={`${table}-${form.row?.id || "new"}`}
          table={table}
          fields={fields}
          row={form.row}
          data={data}
          buildingId={buildingId}
          onClose={() => setForm(null)}
          onSaved={afterSaved}
        />
      )}
      {newBuilding && (
        <EntityForm
          entity="buildings"
          data={data}
          userId={userId}
          buildingId={buildingId}
          onClose={() => setNewBuilding(false)}
          onSaved={() => void afterSaved()}
        />
      )}
      {scanForm && (
        <EntityForm
          entity="scans"
          data={data}
          userId={userId}
          buildingId={buildingId}
          onClose={() => setScanForm(false)}
          onSaved={() => void afterSaved()}
        />
      )}
      {deleting && (
        <Modal
          title={t("Delete record")}
          onClose={() => {
            if (!busy) setDeleting(null);
          }}
          className="master-record-dialog"
        >
          <p>
            {t(
              "Delete this record permanently? Related records may also be removed by database rules.",
            )}
          </p>
          <p>
            <strong>{rowName(deleting)}</strong>
          </p>
          <label>
            {t("Type DELETE to confirm")}
            <input
              autoFocus
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {masterDataErrorText(error)}
            </p>
          )}
          <div className="master-form-actions">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              {t("Cancel")}
            </button>
            <button
              className="button primary"
              disabled={busy || confirmation !== "DELETE"}
              onClick={() => void remove()}
            >
              {t("Delete")}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
