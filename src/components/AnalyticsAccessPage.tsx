import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { client, message } from "../lib/client";
import type { Row } from "../lib/types";
import { t, useTranslation } from "../i18n";
import BrandLogo from "./BrandLogo";
import { ThemeSwitcher } from "../theme";
import { AnalyticsAccountManager } from "./AnalyticsAccountManager";

export default function AnalyticsAccessPage({ session }: { session: Session }) {
  useTranslation();
  const [buildings, setBuildings] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    client()
      .from("spatial_buildings")
      .select("id,name,owner_id")
      .eq("owner_id", session.user.id)
      .order("name")
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setError(message(error));
        else setBuildings(data as Row[]);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.user.id, attempt]);
  return (
    <main
      className="analytics-access-page"
      style={{
        maxWidth: 960,
        margin: "0 auto",
        padding: "24px clamp(16px, 4vw, 40px)",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 16,
          marginBottom: 24,
        }}
      >
        <BrandLogo eager />
        <ThemeSwitcher />
      </header>
      <Link className="text-button" to="/editor">
        {t("Back to editor")}
      </Link>
      <h1>{t("Client access")}</h1>
      <p className="muted">
        {t("Create an Analytics-only account for your client.")}
      </p>
      {loading ? (
        <p role="status">{t("Loading…")}</p>
      ) : error ? (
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
        <AnalyticsAccountManager buildings={buildings} />
      )}
    </main>
  );
}
