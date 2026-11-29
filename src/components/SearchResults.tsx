import { useLayoutEffect, useRef, type ReactNode } from "react";
import { t, useTranslation } from "../i18n";
import type { Row } from "../lib/types";

export function SearchResults({
  items,
  resetKey,
  children,
  empty,
}: {
  items: Row[];
  resetKey: string;
  children: (items: Row[]) => ReactNode;
  empty: ReactNode;
}) {
  useTranslation();
  const body = useRef<HTMLDivElement>(null);
  const resultKey = `${resetKey}:${items.map((item) => item.id).join("|")}`;
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [resultKey]);
  return (
    <div
      ref={body}
      className="search-results-scroll"
      role="region"
      aria-label={t("Search results")}
      tabIndex={0}
    >
      {items.length ? children(items) : empty}
    </div>
  );
}
