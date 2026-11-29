import BrandLogo from "./BrandLogo";
import { useLayoutEffect, useRef } from "react";
import { t, useTranslation } from "../i18n";
import { ReceptionBackdrop } from "./ReceptionBackdrop";
import "./ViewerIdentity.css";

/** Application identity stays outside the camera, including during travel. */
export function ViewerIdentity({
  preparing,
  failed,
  receptionFirst = false,
  receptionViewport = false,
}: {
  preparing: boolean;
  failed: boolean;
  receptionFirst?: boolean;
  receptionViewport?: boolean;
}) {
  useTranslation();
  const identity = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = identity.current;
    const original = element
      ?.closest(".experience, .admin-experience")
      ?.querySelector<HTMLElement>(
        ".experience-brand .connectlabs-logo, .connect-identity .connectlabs-logo",
      );
    if (!element || !original) return;
    const measure = () => {
      const bounds = original.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      for (const [name, value] of Object.entries({
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
      }))
        element.style.setProperty(`--tour-brand-${name}`, `${value}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(original);
    window.addEventListener("resize", measure);
    document.addEventListener("fullscreenchange", measure);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("fullscreenchange", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
    };
  }, []);
  return (
    <>
      <div
        className="viewer-header-backdrop"
        data-testid="viewer-header-backdrop"
        aria-hidden="true"
      />
      {(preparing || failed) && (
        <div
          className={`viewer-presentation-cover${receptionFirst ? " viewer-reception-cover" : ""}`}
          data-state={failed ? "unavailable" : "preparing"}
        >
          {receptionFirst ? (
            <ReceptionBackdrop viewport={receptionViewport} />
          ) : (
            <BrandLogo eager />
          )}
          {receptionFirst && preparing && !failed && (
            <span className="sr-only" role="status">
              {t("Preparing your 3D walkthrough…")}
            </span>
          )}
          {!receptionFirst && !failed && (
            <p role="status">{t("Preparing your 3D walkthrough…")}</p>
          )}
        </div>
      )}
      <div
        ref={identity}
        className="viewer-identity"
        data-testid="viewer-identity"
      >
        <BrandLogo eager />
      </div>
    </>
  );
}
