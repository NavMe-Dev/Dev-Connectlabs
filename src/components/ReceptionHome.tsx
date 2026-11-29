import { ArrowRight, MapPin } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { ReceptionBackdrop } from "./ReceptionBackdrop";
import { ViewerPlatformBrand } from "./ViewerPlatformBrand";
import type { ViewerReadiness } from "./cinematic/CinematicArrival";
import type { ExperienceDeviceProfile } from "../lib/experience-device";
import "./ReceptionHome.css";

export function ReceptionHome({
  canEnter,
  viewerState,
  lazyViewer = false,
  device,
  enquiryOpen,
  onExplore,
  onAvailable,
  onAskCraig,
}: {
  canEnter: boolean;
  viewerState: ViewerReadiness;
  lazyViewer?: boolean;
  device: ExperienceDeviceProfile;
  enquiryOpen: boolean;
  onExplore: () => void;
  onAvailable: () => void;
  onAskCraig: () => void;
}) {
  useTranslation();
  return (
    <section
      className="reception-home"
      aria-label={t("Connect Labs by Wexford")}
      inert={enquiryOpen}
    >
      <ReceptionBackdrop />
      <div className="reception-home-panel">
        <div className="reception-home-copy">
          <span className="reception-home-eyebrow">
            <MapPin size={14} aria-hidden="true" />
            {t("THE PEARL · CHARLOTTE")}
          </span>
          <h1>{t("Connect Labs by Wexford")}</h1>
          <p>{t("905 Pearl Park Way · Charlotte, NC 28204")}</p>
          <p
            className={`reception-home-status${!lazyViewer && viewerState === "connecting" ? " sr-only" : ""}`}
            role="status"
          >
            {lazyViewer
              ? t("Your space is ready to explore.")
              : viewerState === "ready"
                ? t("Your space is ready to explore.")
                : viewerState === "connecting"
                  ? t("Preparing your 3D experience…")
                  : t(
                      "The 3D connection is unavailable. Enter the viewer for connection details and retry options.",
                    )}
          </p>
        </div>
        <div className="reception-home-actions">
          <button
            className="button primary"
            aria-label={t("Explore the Space")}
            disabled={!canEnter}
            onClick={onExplore}
          >
            {t("Explore the Space")}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button
            className="button secondary"
            disabled={!canEnter}
            onClick={onAvailable}
          >
            {t("View Available Spaces")}
          </button>
        </div>
      </div>
      <ViewerPlatformBrand
        detached
        showCredit={device.layout !== "phone"}
        previewDevice={device}
        onAskCraig={canEnter ? onAskCraig : undefined}
      />
    </section>
  );
}
