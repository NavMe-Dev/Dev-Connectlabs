import { t, useTranslation } from "../i18n";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { loadData, emptyData, save, type Data } from "../lib/data";
import { loadExperience } from "../lib/experience";
import { message } from "../lib/client";
import type { Entity, Row } from "../lib/types";
import { floorDisplayName } from "../lib/floor-label";
import { savePublicationPreview } from "../lib/publication-preview";
import { publicExperienceUrl } from "../lib/public-url";
import BrandLogo from "./BrandLogo";
import { ThemeSwitcher } from "../theme";

type PublicationEntity = "buildings" | "floors" | "spaces" | "companies";
type PendingChange = {
  entity: PublicationEntity;
  row: Row;
  values: Record<string, unknown>;
};

const publicationKeys: Record<PublicationEntity, string[]> = {
  buildings: ["public_published", "public_images"],
  floors: ["public_published", "public_images"],
  spaces: [
    "public_published",
    "public_images",
    "public_description",
    "public_occupancy",
    "public_company",
  ],
  companies: ["public_published", "public_display_name", "public_description"],
};
const booleanKeys = new Set(
  Object.values(publicationKeys)
    .flat()
    .filter((key) => key !== "public_display_name"),
);

function publicationValue(row: Row | undefined, key: string) {
  return booleanKeys.has(key)
    ? Boolean(row?.[key])
    : String(row?.[key] || "").trim();
}

export default function Publishing({ userId }: { userId: string }) {
  useTranslation();
  const [data, setData] = useState<Data>(emptyData);
  const [savedData, setSavedData] = useState<Data>(emptyData);
  const [liveRoomIds, setLiveRoomIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [verificationError, setVerificationError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const publicUrl = publicExperienceUrl();

  function ownedBuildingIds(source = data) {
    return new Set(
      source.buildings
        .filter((building) => building.owner_id === userId)
        .map((building) => building.id),
    );
  }
  function owns(row: Row, source = data) {
    return ownedBuildingIds(source).has(String(row.building_id || row.id));
  }

  async function verifyAnonymous(loaded: Data) {
    try {
      const publicData = await loadExperience(false);
      const roomIds = new Set(
        loaded.spaces
          .filter((room) => owns(room, loaded))
          .map((room) => room.id),
      );
      const visible = new Set(
        publicData.spaces
          .filter((room) => roomIds.has(room.id))
          .map((room) => room.id),
      );
      setLiveRoomIds(visible);
      setVerificationError("");
      return visible.size;
    } catch (failure) {
      setLiveRoomIds(new Set());
      setVerificationError(
        `Live visitor verification failed. Confirm anonymous access to spatial_public_experience, then retry. ${message(failure)}`,
      );
      throw failure;
    }
  }

  async function refresh(resetDraft = true) {
    try {
      const loaded = await loadData();
      setSavedData(loaded);
      if (resetDraft) setData(loaded);
      setError("");
      await verifyAnonymous(loaded).catch(() => undefined);
      return loaded;
    } catch (failure) {
      setError(`Publication settings could not be loaded. ${message(failure)}`);
      throw failure;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const pendingChanges = useMemo(() => {
    const changes: PendingChange[] = [];
    for (const entity of Object.keys(publicationKeys) as PublicationEntity[])
      for (const row of data[entity]) {
        if (!owns(row) || row.archived_at) continue;
        const saved = savedData[entity].find(
          (candidate) => candidate.id === row.id,
        );
        if (!saved) continue;
        const values: Record<string, unknown> = {};
        for (const key of publicationKeys[entity])
          if (publicationValue(row, key) !== publicationValue(saved, key))
            values[key] = publicationValue(row, key);
        if (Object.keys(values).length) changes.push({ entity, row, values });
      }
    return changes;
  }, [data, savedData, userId]);

  const pendingFieldCount = pendingChanges.reduce(
    (total, change) => total + Object.keys(change.values).length,
    0,
  );
  const changedRows = new Set(
    pendingChanges.map((change) => `${change.entity}:${change.row.id}`),
  );
  const rooms = data.spaces
    .filter((room) => owns(room))
    .filter((room) => !room.archived_at);
  const publishedRoomCount = rooms.filter((room) =>
    liveRoomIds.has(room.id),
  ).length;
  const pageState = pendingFieldCount
    ? "Unpublished Changes"
    : publishedRoomCount
      ? "Published"
      : "Draft";

  function patchDraft(
    entity: PublicationEntity,
    row: Row,
    values: Record<string, unknown>,
  ) {
    setData((current) => ({
      ...current,
      [entity]: current[entity].map((item) =>
        item.id === row.id ? { ...item, ...values } : item,
      ),
    }));
    setNotice("");
    setError("");
  }

  function roomIsDraft(room: Row) {
    return Boolean(
      changedRows.has(`spaces:${room.id}`) ||
      changedRows.has(`buildings:${room.building_id}`) ||
      (room.floor_id && changedRows.has(`floors:${room.floor_id}`)) ||
      !liveRoomIds.has(room.id),
    );
  }

  function validateChanges() {
    const problems: string[] = [];
    for (const change of pendingChanges) {
      if (
        change.entity === "floors" &&
        change.values.public_published === true
      ) {
        const building = data.buildings.find(
          (candidate) => candidate.id === change.row.building_id,
        );
        if (!building?.public_published)
          problems.push(
            `${floorDisplayName(change.row)} requires Publish Building first.`,
          );
        if (!data.scan_floors.some((link) => link.floor_id === change.row.id))
          problems.push(
            `${floorDisplayName(change.row)} requires a linked 3D Space.`,
          );
      }
      if (
        change.entity === "spaces" &&
        change.values.public_published === true
      ) {
        const floor = data.floors.find(
          (candidate) => candidate.id === change.row.floor_id,
        );
        const building = data.buildings.find(
          (candidate) => candidate.id === change.row.building_id,
        );
        const label = String(change.row.office_number || change.row.name);
        if (!floor) problems.push(`${label} must be assigned to a floor.`);
        else if (!floor.public_published)
          problems.push(`${label} requires Publish Floor first.`);
        if (!building?.public_published)
          problems.push(`${label} requires Publish Building first.`);
        if (
          floor &&
          !data.scan_floors.some((link) => link.floor_id === floor.id)
        )
          problems.push(`${label}'s floor requires a linked 3D Space.`);
      }
      if (
        change.entity === "companies" &&
        change.values.public_published === true &&
        !String(change.row.public_display_name || "").trim()
      )
        problems.push(
          `${String(change.row.name || "Company")} needs a public display name before approval.`,
        );
    }
    return [...new Set(problems)];
  }

  async function publishChanges() {
    if (!pendingChanges.length || busy) return;
    const problems = validateChanges();
    if (problems.length) {
      setError(`Publish blocked: ${problems.slice(0, 3).join(" ")}`);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    let current: PendingChange | undefined;
    try {
      const order: PublicationEntity[] = [
        "buildings",
        "floors",
        "companies",
        "spaces",
      ];
      const ordered = [...pendingChanges].sort(
        (a, b) => order.indexOf(a.entity) - order.indexOf(b.entity),
      );
      for (const change of ordered) {
        current = change;
        await save(change.entity as Entity, change.values, change.row.id);
      }
      const loaded = await loadData();
      setSavedData(loaded);
      setData(loaded);
      try {
        const liveCount = await verifyAnonymous(loaded);
        setNotice(
          `Publication complete. ${liveCount} room${liveCount === 1 ? " is" : "s are"} effectively published for anonymous visitors.`,
        );
      } catch {
        setError(
          "Changes were saved, but the anonymous public response could not be verified. Use View Live Experience after checking the public RPC.",
        );
      }
    } catch (failure) {
      await refresh().catch(() => undefined);
      const label = current
        ? String(
            current.row.office_number || current.row.name || current.entity,
          )
        : "publication settings";
      setError(
        `Publishing stopped while saving ${label}. Previously saved changes are shown below. ${message(failure)}`,
      );
    } finally {
      setBusy(false);
    }
  }

  function publishAllEligibleRooms() {
    const eligible = rooms.filter((room) => {
      const floor = data.floors.find(
        (candidate) => candidate.id === room.floor_id,
      );
      const building = data.buildings.find(
        (candidate) => candidate.id === room.building_id,
      );
      return Boolean(
        !room.public_published &&
        building?.public_published &&
        floor?.public_published &&
        data.scan_floors.some((link) => link.floor_id === floor.id),
      );
    });
    if (!eligible.length) {
      setError(
        "No eligible draft rooms were found. Publish the building and linked floor first.",
      );
      return;
    }
    if (
      !window.confirm(
        t(
          `Stage ${eligible.length} eligible room${eligible.length === 1 ? "" : "s"} for publication? Private descriptions, photos, occupancy and company names will remain unchanged.`,
        ),
      )
    )
      return;
    const ids = new Set(eligible.map((room) => room.id));
    setData((current) => ({
      ...current,
      spaces: current.spaces.map((room) =>
        ids.has(room.id) ? { ...room, public_published: true } : room,
      ),
    }));
    setError("");
    setNotice(
      `${eligible.length} eligible room${eligible.length === 1 ? " is" : "s are"} staged. Review the selection, then choose Publish Changes.`,
    );
  }

  function unpublishAllRooms() {
    if (!rooms.some((room) => room.public_published)) return;
    if (!window.confirm(t("Stage all rooms as unpublished?"))) return;
    setData((current) => ({
      ...current,
      spaces: current.spaces.map((room) =>
        owns(room, current) && !room.archived_at
          ? { ...room, public_published: false }
          : room,
      ),
    }));
    setNotice(
      "All rooms are staged as unpublished. Choose Publish Changes to save.",
    );
    setError("");
  }

  function previewDraft() {
    try {
      savePublicationPreview(data, userId);
      const opened = window.open("/experience?preview=1", "_blank");
      if (!opened) throw new Error("Allow pop-ups to open the draft preview.");
      opened.opener = null;
    } catch (failure) {
      setError(`Draft preview could not be opened. ${message(failure)}`);
    }
  }

  async function copyPublicLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setNotice("Public Experience link copied.");
      setError("");
    } catch {
      setError(`Copy failed. Use this link: ${publicUrl}`);
    }
  }

  function toggle(
    entity: PublicationEntity,
    row: Row,
    key: string,
    label: string,
    blockNewApproval = false,
  ) {
    return (
      <label className="check" key={key}>
        <input
          type="checkbox"
          checked={Boolean(row[key])}
          disabled={
            busy || !owns(row) || (blockNewApproval && !Boolean(row[key]))
          }
          onChange={(event) =>
            patchDraft(entity, row, { [key]: event.target.checked })
          }
        />
        {t(label)}
      </label>
    );
  }

  return (
    <main className="experience publishing">
      <header className="experience-header publishing-header">
        <Link className="experience-brand" to="/editor">
          <BrandLogo eager />
        </Link>
        <div className="actions">
          <ThemeSwitcher />
          <Link className="button secondary" to="/editor">
            {t("Back to Editor")}
          </Link>
        </div>
      </header>
      <div className="publishing-action-bar">
        <div>
          <span
            className={`publication-state ${pageState.toLowerCase().replaceAll(" ", "-")}`}
          >
            {t(pageState)}
          </span>
          <small>
            {pendingFieldCount
              ? t("{{value0}} unsaved field change{{value1}}", {
                  value0: pendingFieldCount,
                  value1: pendingFieldCount === 1 ? "" : "s",
                })
              : t("Saved state matches the database")}
          </small>
        </div>
        <div className="actions">
          <button className="button secondary" onClick={previewDraft}>
            {t("Preview Draft")}
          </button>
          <a
            className="button secondary"
            href={publicUrl}
            target="_blank"
            rel="noreferrer"
          >
            {t("View Live Experience")}
          </a>
          <button
            className="button secondary"
            onClick={() => void copyPublicLink()}
          >
            {t("Copy Public Experience Link")}
          </button>
          <button
            className="button primary publish-changes"
            disabled={busy || !pendingChanges.length}
            onClick={() => void publishChanges()}
          >
            {busy
              ? t("Publishing…")
              : t("Publish Changes{{value0}}", {
                  value0: pendingFieldCount ? ` (${pendingFieldCount})` : "",
                })}
          </button>
        </div>
      </div>
      <section className="publishing-content">
        <p className="eyebrow">{t("PRIVATE ADMIN · PUBLICATION SETTINGS")}</p>
        <h1>{t("Choose what visitors can see.")}</h1>
        <p>
          {t(
            "Checkbox edits remain a private draft until you select Publish Changes. Building, floor and room must all be published before a room is visible. Public fields require separate approval.",
          )}
        </p>
        <div
          className="publication-summary"
          aria-label={t("Publication summary")}
        >
          <article>
            <strong>{rooms.length}</strong>
            <span>{t("Registered rooms")}</span>
          </article>
          <article>
            <strong>{publishedRoomCount}</strong>
            <span>{t("Published rooms")}</span>
          </article>
          <article>
            <strong>{rooms.length - publishedRoomCount}</strong>
            <span>{t("Unpublished rooms")}</span>
          </article>
          <article>
            <strong>{pendingFieldCount}</strong>
            <span>{t("Pending changes")}</span>
          </article>
        </div>
        {loading && <p role="status">{t("Loading publication settings…")}</p>}
        {error && (
          <p role="alert" className="error publishing-message">
            {t(error)}
          </p>
        )}
        {verificationError && !error && (
          <p role="alert" className="error publishing-message">
            {t(verificationError)}
          </p>
        )}
        {notice && (
          <p role="status" className="publishing-message success">
            {t(notice)}
          </p>
        )}
        {(["buildings", "floors", "spaces", "companies"] as const).map(
          (entity) => (
            <section key={entity}>
              <div className="publishing-section-header">
                <h2>
                  {entity === "spaces"
                    ? t("Rooms")
                    : t(entity[0].toUpperCase() + entity.slice(1))}
                </h2>
                {entity === "spaces" &&
                  data.spaces.some((row) => owns(row)) && (
                    <div className="actions">
                      <button
                        className="button primary small"
                        disabled={busy}
                        onClick={publishAllEligibleRooms}
                      >
                        {t("Publish All Eligible Rooms")}
                      </button>
                      <button
                        className="button secondary small"
                        disabled={busy}
                        onClick={unpublishAllRooms}
                      >
                        {t("Unpublish all rooms")}
                      </button>
                    </div>
                  )}
              </div>
              {data[entity]
                .filter((row) => owns(row))
                .filter((row) => !row.archived_at)
                .map((row) => (
                  <article className="publishing-row" key={row.id}>
                    <div>
                      <div className="publishing-row-title">
                        <strong>
                          {entity === "floors"
                            ? floorDisplayName(row)
                            : String(row.office_number || row.name)}
                        </strong>
                        {entity === "spaces" && (
                          <span
                            className={`publication-room-status ${roomIsDraft(row) ? "draft" : "published"}`}
                          >
                            {roomIsDraft(row) ? t("Draft") : t("Published")}
                          </span>
                        )}
                      </div>
                      {row.building_id && (
                        <small>
                          {
                            data.buildings.find(
                              (building) => building.id === row.building_id,
                            )?.name
                          }
                          {row.floor_id
                            ? t(" · {{value0}}", {
                                value0: floorDisplayName(
                                  data.floors.find(
                                    (floor) => floor.id === row.floor_id,
                                  ),
                                ),
                              })
                            : ""}
                        </small>
                      )}
                      {entity === "floors" && (
                        <small>
                          {data.scan_floors
                            .filter((link) => link.floor_id === row.id)
                            .map((link) => {
                              const scan = data.scans.find(
                                (candidate) => candidate.id === link.scan_id,
                              );
                              return `${scan?.name} (${scan?.model_id})`;
                            })
                            .join(", ") || t("No linked 3D Space")}
                        </small>
                      )}
                    </div>
                    <div className="publishing-controls">
                      {toggle(
                        entity,
                        row,
                        "public_published",
                        entity === "buildings"
                          ? "Publish Building"
                          : entity === "floors"
                            ? "Publish Floor"
                            : entity === "spaces"
                              ? "Publish Room"
                              : "Approve public company name",
                        (entity === "floors" &&
                          !data.scan_floors.some(
                            (link) => link.floor_id === row.id,
                          )) ||
                          (entity === "spaces" && !row.floor_id),
                      )}
                      {entity !== "companies" &&
                        toggle(
                          entity,
                          row,
                          "public_images",
                          entity === "floors"
                            ? "Approve FloorPlan / blueprint"
                            : "Approve photos",
                        )}
                      {entity === "spaces" && (
                        <>
                          {toggle(
                            entity,
                            row,
                            "public_description",
                            "Publish description",
                          )}
                          {toggle(
                            entity,
                            row,
                            "public_occupancy",
                            "Publish occupancy",
                          )}
                          {toggle(
                            entity,
                            row,
                            "public_company",
                            "Publish company name",
                          )}
                          {!row.floor_id && (
                            <small>
                              {t(
                                "Assign a floor in the editor before publishing this room.",
                              )}
                            </small>
                          )}
                        </>
                      )}
                      {entity === "companies" && (
                        <>
                          <label className="public-company-name">
                            {t("Public display name")}
                            <input
                              value={String(row.public_display_name || "")}
                              maxLength={160}
                              onChange={(event) =>
                                patchDraft(entity, row, {
                                  public_display_name: event.target.value,
                                })
                              }
                            />
                          </label>
                          {toggle(
                            entity,
                            row,
                            "public_description",
                            "Approve company description",
                          )}
                        </>
                      )}
                    </div>
                  </article>
                ))}
            </section>
          ),
        )}
        <p>
          <Link to="/buildings">
            {t("Manage properties & exterior photos")}
          </Link>{" "}
          · <Link to="/floors">{t("Manage floors & FloorPlan images")}</Link> ·{" "}
          <Link to="/editor">
            {t("Manage rooms, markers, viewpoints & blueprint approvals")}
          </Link>
        </p>
      </section>
    </main>
  );
}
