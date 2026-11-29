import { useEffect, useState, type ReactNode } from "react";
import { useAccessibility } from "../lib/accessibility";
import { t, useTranslation } from "../i18n";
import { MessageSquare } from "lucide-react";
import navMeLogo from "../assets/navme-logo.png";
import { AdaptiveImage } from "./AdaptiveImage";
import {
  navmeLogoImages,
  type ExperienceDeviceProfile,
} from "../lib/experience-device";
import "./ViewerPlatformBrand.css";

export function ViewerPlatformBrand({
  onAskCraig,
  detached = false,
  showCredit = true,
  previewDevice,
  mobileDetailsLauncher,
  mobileTagAnchor,
}: {
  onAskCraig?: () => void;
  detached?: boolean;
  showCredit?: boolean;
  previewDevice?: ExperienceDeviceProfile;
  mobileDetailsLauncher?: ReactNode;
  mobileTagAnchor?: { left: number; top: number } | null;
}) {
  useTranslation();
  const { reducedMotion } = useAccessibility();
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!onAskCraig || reducedMotion) {
      setIdle(false);
      return;
    }
    let timer = 0;
    const reset = () => {
      window.clearTimeout(timer);
      setIdle(false);
      const focused = document.activeElement;
      if (
        document.hidden ||
        focused?.matches("input, textarea, select, [contenteditable='true']")
      )
        return;
      timer = window.setTimeout(() => setIdle(true), 20000);
    };
    const events = [
      "pointermove",
      "pointerdown",
      "keydown",
      "wheel",
      "focusin",
      "focusout",
      "visibilitychange",
    ];
    for (const event of events)
      document.addEventListener(event, reset, { passive: true });
    window.addEventListener("blur", reset);
    reset();
    return () => {
      window.clearTimeout(timer);
      for (const event of events) document.removeEventListener(event, reset);
      window.removeEventListener("blur", reset);
    };
  }, [Boolean(onAskCraig), reducedMotion]);
  const askCraig = !mobileDetailsLauncher && onAskCraig && (
    <button
      type="button"
      className={`viewer-ask-craig${detached ? " viewer-ask-craig-detached" : ""}`}
      data-idle={idle}
      onClick={onAskCraig}
      aria-haspopup="dialog"
    >
      <MessageSquare size={16} aria-hidden="true" />
      <span>{t("Ask Craig")}</span>
    </button>
  );
  const credit = showCredit && (
    <ViewerPlatformCredit
      placement={detached ? "dock" : "viewer"}
      previewDevice={previewDevice}
    >
      {!detached && askCraig}
    </ViewerPlatformCredit>
  );
  const tagAnchor = mobileDetailsLauncher ? mobileTagAnchor : null;
  return detached ? (
    <div
      className="viewer-contact-dock"
      data-tag-anchored={tagAnchor ? "true" : undefined}
      style={
        tagAnchor ? { left: tagAnchor.left, top: tagAnchor.top } : undefined
      }
    >
      {mobileDetailsLauncher || askCraig}
      {credit}
    </div>
  ) : (
    credit
  );
}

export function ViewerPlatformCredit({
  placement,
  previewDevice,
  children,
}: {
  placement: "header" | "dock" | "viewer";
  previewDevice?: ExperienceDeviceProfile;
  children?: ReactNode;
}) {
  useTranslation();
  const logoSize = placement === "header" ? 32 : 48;
  const className = {
    header: "viewer-platform-brand viewer-platform-brand-header",
    dock: "viewer-platform-brand viewer-platform-brand-detached",
    viewer: "viewer-platform-brand",
  }[placement];
  return (
    <div className={className} aria-label={t("Platform credit")}>
      {children}
      {previewDevice ? (
        <AdaptiveImage
          variants={navmeLogoImages}
          fallbackSrc={navMeLogo}
          quality={previewDevice.quality}
          displayWidth={logoSize}
          pixelRatio={previewDevice.pixelRatio}
          alt={t("NavMe")}
          width={logoSize}
          height={logoSize}
        />
      ) : (
        <img
          src={navMeLogo}
          alt={t("NavMe")}
          width={logoSize}
          height={logoSize}
        />
      )}
      <span className="viewer-platform-brand-divider" aria-hidden="true" />
      <span className="viewer-platform-brand-copy">
        <span>{t("Powered by")}</span>
        <strong>{t("MetaDigi Labs INC.")}</strong>
      </span>
    </div>
  );
}
