import {
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Plus,
  Minus,
  Navigation2,
} from "lucide-react";
import { useState } from "react";
import { t, useTranslation } from "../i18n";
import "./ViewerNavigationControls.css";

export type ViewerDirection = "forward" | "back" | "left" | "right";
export type PlanNavigation = {
  pan: (direction: ViewerDirection) => void;
  zoom: (factor: number) => void;
  fit?: () => void;
};

export function ViewerNavigationControls({
  disabled,
  onMove,
  onZoom,
  onReset,
}: {
  disabled?: boolean;
  onMove: (direction: ViewerDirection) => void;
  onZoom: (direction: "in" | "out") => void;
  onReset?: () => void;
}) {
  useTranslation();
  const [expanded, setExpanded] = useState(false);
  return (
    <div
      className="viewer-navigation-controls"
      data-expanded={expanded}
      role="group"
      aria-label={t("Navigation and zoom")}
    >
      <button
        type="button"
        className="button secondary small viewer-navigation-toggle"
        aria-label={t("Navigation and zoom")}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <Navigation2 size={18} aria-hidden="true" />
      </button>
      <div className="viewer-direction-pad">
        {onReset ? (
          <button
            type="button"
            className="button secondary small viewer-direction-center viewer-direction-center-button"
            disabled={disabled}
            aria-label={t("Fit Plan")}
            title={t("Fit Plan")}
            onClick={onReset}
          >
            <Navigation2 size={18} aria-hidden="true" />
          </button>
        ) : (
          <Navigation2
            className="viewer-direction-center"
            size={18}
            aria-hidden="true"
          />
        )}
        {(
          [
            ["left", "Move left", ArrowLeft],
            ["forward", "Move forward", ArrowUp],
            ["back", "Move backward", ArrowDown],
            ["right", "Move right", ArrowRight],
          ] as const
        ).map(([direction, label, Icon]) => (
          <button
            key={direction}
            type="button"
            className={`button secondary small viewer-direction-${direction}`}
            disabled={disabled}
            aria-label={t(label)}
            title={t(label)}
            onClick={() => onMove(direction)}
          >
            <Icon size={17} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="viewer-map-zoom">
        <button
          type="button"
          className="button secondary small"
          disabled={disabled}
          aria-label={t("Zoom in")}
          title={t("Zoom in")}
          onClick={() => onZoom("in")}
        >
          <Plus size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="button secondary small"
          disabled={disabled}
          aria-label={t("Zoom out")}
          title={t("Zoom out")}
          onClick={() => onZoom("out")}
        >
          <Minus size={17} aria-hidden="true" />
        </button>
        {onReset && (
          <button
            type="button"
            className="button secondary small viewer-navigation-mobile-fit"
            disabled={disabled}
            aria-label={t("Fit Plan")}
            title={t("Fit Plan")}
            onClick={onReset}
          >
            <Navigation2 size={17} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
