import { t, useTranslation } from "../i18n";
import { useEffect, useState } from "react";
import { Archive, RotateCcw, Trash2 } from "lucide-react";
import { message } from "../lib/client";
import type { Data } from "../lib/data";
import {
  inspectSpaceLinks,
  manageSpace,
  spaceLifecycleSummary,
  type SpaceLifecycleAction,
} from "../lib/space-lifecycle";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";

type Inspection = Awaited<ReturnType<typeof inspectSpaceLinks>>;

export function SpaceLifecycleDialog({
  data,
  space,
  mode,
  onClose,
  onComplete,
}: {
  data: Data;
  space: Row;
  mode: "delete" | "restore";
  onClose: () => void;
  onComplete: (
    result: Awaited<ReturnType<typeof manageSpace>>,
    space: Row,
  ) => void;
}) {
  useTranslation();
  const summary = spaceLifecycleSummary(data, space);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void inspectSpaceLinks(space.id).then(
      (result) => active && setInspection(result),
      (reason) => active && setError(message(reason)),
    );
    return () => {
      active = false;
    };
  }, [space.id]);

  const hasHistory = (inspection?.historyCount ?? summary.historyCount) > 0;
  const companyNames = [
    ...new Set(
      (inspection?.companyIds || [])
        .map((id) => data.companies.find((company) => company.id === id)?.name)
        .filter((name): name is string => !!name),
    ),
  ];
  const companies = companyNames.length
    ? companyNames.join(", ")
    : summary.currentCompany || "None confirmed";

  async function submit(action: SpaceLifecycleAction) {
    if (!confirmed || !inspection || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await manageSpace(space.id, action);
      onComplete(result, space);
    } catch (reason) {
      setError(message(reason));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={mode === "restore" ? t("Restore Space") : t("Delete Space")}
      onClose={onClose}
    >
      <div className="space-lifecycle-dialog">
        <p>
          {t("Review every linked record before changing room")}{" "}
          <strong>{String(space.office_number || space.name || "Room")}</strong>
          .
        </p>
        <dl className="space-lifecycle-facts">
          <div>
            <dt>{t("Room number")}</dt>
            <dd>{String(space.office_number || "Not recorded")}</dd>
          </div>
          <div>
            <dt>{t("Current occupancy")}</dt>
            <dd>{summary.status}</dd>
          </div>
          <div>
            <dt>{t("Confirmed company")}</dt>
            <dd>{companies}</dd>
          </div>
          <div>
            <dt>{t("3D Viewer marker")}</dt>
            <dd>
              {inspection
                ? inspection.hasMarker
                  ? t("Linked")
                  : t("None")
                : t("Checking…")}
            </dd>
          </div>
          <div>
            <dt>{t("Blueprint mapping")}</dt>
            <dd>
              {inspection
                ? inspection.hasPolygon
                  ? t("Linked")
                  : t("None")
                : t("Checking…")}
            </dd>
          </div>
          <div>
            <dt>{t("Navigation viewpoint")}</dt>
            <dd>
              {inspection
                ? inspection.hasViewpoint
                  ? t("Saved")
                  : t("None")
                : t("Checking…")}
            </dd>
          </div>
          <div>
            <dt>{t("Occupancy history")}</dt>
            <dd>
              {inspection
                ? t("{{value0}} record{{value1}}", {
                    value0: inspection.historyCount,
                    value1: inspection.historyCount === 1 ? "" : "s",
                  })
                : t("Checking…")}
            </dd>
          </div>
        </dl>

        {mode === "restore" ? (
          <p className="notice compact">
            {t(
              "Restoring makes this room visible again with its retained marker, polygon mapping, viewpoint and history.",
            )}
          </p>
        ) : hasHistory ? (
          <p className="notice warning compact" role="status">
            {t(
              "Permanent deletion is blocked because this room has occupancy history. Archive it to preserve assignments and linked records.",
            )}
          </p>
        ) : (
          <p className="notice warning compact">
            {t(
              "Permanent deletion removes the managed room, its custom marker and saved viewpoint, and unlinks its polygon. The 3D Space, blueprint and source room boundary remain.",
            )}
          </p>
        )}

        <label className="space-lifecycle-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          <span>
            {t("I confirm this")}{" "}
            {mode === "restore"
              ? "restore"
              : hasHistory
                ? "archive"
                : t("room deletion")}
            .
          </span>
        </label>
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          {mode === "restore" ? (
            <button
              className="button primary"
              disabled={!confirmed || !inspection || busy}
              onClick={() => void submit("restore")}
            >
              <RotateCcw size={16} />
              {t("Restore Space")}
            </button>
          ) : hasHistory ? (
            <button
              className="button primary"
              disabled={!confirmed || !inspection || busy}
              onClick={() => void submit("archive")}
            >
              <Archive size={16} />
              {t("Archive Space")}
            </button>
          ) : (
            <>
              <button
                className="button secondary"
                disabled={!confirmed || !inspection || busy}
                onClick={() => void submit("archive")}
              >
                <Archive size={16} />
                {t("Archive instead")}
              </button>
              <button
                className="button destructive"
                disabled={!confirmed || !inspection || busy}
                onClick={() => void submit("delete")}
              >
                <Trash2 size={16} />
                {t("Delete Space")}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
