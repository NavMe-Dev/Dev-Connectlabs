import { useEffect, useState } from "react";
import { client, message } from "../lib/client";
import { emptyData, type Data } from "../lib/data";
import type { Row } from "../lib/types";
import { t, useTranslation } from "../i18n";
import { SpaceAnalytics } from "./SpaceAnalytics";
import { Modal } from "./Dialog";

export default function ClientVisitorAnalytics({
  buildingId,
  buildingName,
  onClose,
}: {
  buildingId: string;
  buildingName: string;
  onClose: () => void;
}) {
  useTranslation();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    client()
      .rpc("spatial_user_section", { p_section: "analytics" }, { get: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setError(message(error));
          return;
        }
        if (
          !data ||
          data.access !== "view" ||
          !Array.isArray(data.records) ||
          !Array.isArray(data.buildings) ||
          !data.buildings.some(
            (building: { id: string }) => building.id === buildingId,
          )
        ) {
          setError("Your analytics access could not be verified.");
          return;
        }
        setData({
          ...emptyData,
          buildings: data.buildings as Row[],
          spaces: data.records as Row[],
        });
      });
    return () => {
      active = false;
    };
  }, [buildingId, attempt]);
  if (data)
    return (
      <SpaceAnalytics
        buildingId={buildingId}
        buildingName={buildingName}
        data={data}
        onClose={onClose}
      />
    );
  return (
    <Modal title={t("Space analytics")} drawer onClose={onClose}>
      <div className="detail-content">
        {error ? (
          <div role="alert">
            <p>{t(error)}</p>
            <button
              className="button secondary"
              onClick={() => setAttempt((n) => n + 1)}
            >
              {t("Retry")}
            </button>
          </div>
        ) : (
          <p role="status">{t("Loading analytics…")}</p>
        )}
      </div>
    </Modal>
  );
}
