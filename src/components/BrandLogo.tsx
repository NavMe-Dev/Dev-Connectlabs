import { t, useTranslation } from "../i18n";
const logoUrl = new URL(
  "../../Connect+Labs+by+Wexford+-+Orange.webp",
  import.meta.url,
).href;

export default function BrandLogo({
  className = "",
  eager = false,
}: {
  className?: string;
  eager?: boolean;
}) {
  useTranslation();
  return (
    <img
      className={`connectlabs-logo ${className}`.trim()}
      src={logoUrl}
      alt={t("Connect Labs by Wexford")}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
    />
  );
}
