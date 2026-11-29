import { useState } from "react";
import { safeLink } from "../lib/experience";
import { t, useTranslation } from "../i18n";
export function CompanyBrand({
  name,
  logo,
  website,
  compact = false,
}: {
  name?: unknown;
  logo?: unknown;
  website?: unknown;
  compact?: boolean;
}) {
  useTranslation();
  const [failed, setFailed] = useState(false);
  const image = safeLink(logo),
    link = safeLink(website);
  if (!name) return null;
  return (
    <div
      className={`company-public-brand${compact ? " company-public-brand-compact" : ""}`}
    >
      {image && !failed ? (
        <img
          src={image}
          alt={t("{{value0}} logo", { value0: String(name) })}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="company-brand-fallback" aria-hidden="true">
          {String(name).trim().slice(0, 1)}
        </span>
      )}
      <div>
        {compact && link ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${t("Visit company website")}: ${String(name)}`}
            title={String(name)}
          >
            <strong>{String(name)}</strong>
          </a>
        ) : (
          <strong title={String(name)}>{String(name)}</strong>
        )}
        {!compact &&
          (link ? (
            <a href={link} target="_blank" rel="noopener noreferrer">
              {t("Visit company website")} ↗
            </a>
          ) : (
            <small>{t("Website not verified")}</small>
          ))}
      </div>
    </div>
  );
}
