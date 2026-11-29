import { useEffect, useMemo, useRef, useState } from "react";
import { Coffee, FlaskConical, MapPin } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { useAccessibility } from "../lib/accessibility";
import { accessibleDescription } from "../lib/accessibility-content";
import { roomLabel, type Data } from "../lib/data";
import {
  guidedTourStops,
  guidedStopLabel,
  guidedStopRevision,
  type GuidedTourKind,
  type GuidedTourStop,
} from "../lib/guided-tour-stops";
import {
  useGuidedTour,
  type GuidedTourNavigationContext,
} from "../lib/use-guided-tour";
import { roomViewpoint } from "../lib/room-navigation";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";
import "./GuidedTours.css";

export function GuidedTours({
  data,
  scan,
  publishedSource,
  ready,
  navigating,
  navigate,
  navigateEquipment,
  onClose,
  onEdit,
}: {
  data: Data;
  scan: Row;
  publishedSource: boolean;
  ready: boolean;
  navigating: boolean;
  navigate: (
    room: Row,
    context: GuidedTourNavigationContext,
  ) => Promise<boolean>;
  navigateEquipment?: (
    item: Row,
    context: GuidedTourNavigationContext,
    chapter?: GuidedTourStop,
  ) => Promise<boolean>;
  onClose: () => void;
  onEdit?: (kind: GuidedTourKind) => void;
}) {
  const { i18n } = useTranslation();
  const { reducedMotion } = useAccessibility();
  const [kind, setKind] = useState<GuidedTourKind>("amenities");
  const [announcement, setAnnouncement] = useState("");
  const tours = useMemo(
    () => guidedTourStops(data, scan, publishedSource),
    [data, scan, publishedSource],
  );
  const stops = tours[kind];
  const stopCount = (count: number) =>
    t(count === 1 ? "{{count}} stop" : "{{count}} stops", { count });
  const label = (stop: GuidedTourStop) =>
    stop.kind === "equipment"
      ? t(guidedStopLabel(stop))
      : [stop.row.office_number, stop.row.name]
          .filter(
            (value, index, values) => value && values.indexOf(value) === index,
          )
          .map((value) => t(String(value)))
          .join(" · ") || roomLabel(stop.row);
  const supported = kind !== "equipment" || !!navigateEquipment;
  const tour = useGuidedTour(async (id, context) => {
    const stop = stops.find((candidate) => candidate.id === id);
    if (!stop || !ready || navigating) return false;
    setAnnouncement("");
    const success = await (
      stop.kind === "equipment"
        ? navigateEquipment?.(stop.row, context, stop) || Promise.resolve(false)
        : navigate(stop.row, context)
    ).catch(() => false);
    return success;
  }, reducedMotion);
  const stopIds = stops.map((stop) => stop.id);
  const destinations = stops.map((stop) => {
    if (stop.kind === "equipment") return guidedStopRevision(data, scan, stop);
    const target =
      stop.kind === "amenities"
        ? roomViewpoint(data, scan, stop.row.id)
        : stop.row;
    return [
      stop.id,
      target?.sweep_id,
      target?.matterport_tag_id,
      target?.position_x,
      target?.position_y,
      target?.position_z,
      target?.rotation_x,
      target?.rotation_y,
    ];
  });
  const tourKey = JSON.stringify([
    scan.id,
    scan.building_id,
    scan.model_id,
    kind,
    destinations,
  ]);
  const previousKind = useRef<GuidedTourKind | null>(null);
  useEffect(() => {
    tour.replace(stopIds);
    if (previousKind.current === kind)
      setAnnouncement(
        "The available tour stops changed. Review the updated list before starting again.",
      );
    else setAnnouncement("");
    previousKind.current = kind;
  }, [tourKey]);
  useEffect(() => {
    if (!ready || !supported) tour.stop();
  }, [ready, supported]);
  const busy = navigating || tour.phase === "moving";
  const playing = tour.phase === "playing";
  const current = stops.find((stop) => stop.id === tour.stops[tour.index]);
  const description =
    current?.items && current.items.length > 1
      ? { text: t("Explore the equipment in this lab."), translated: true }
      : accessibleDescription(current?.row, i18n.language);
  const status = tour.completed
    ? "Tour complete"
    : tour.phase === "moving"
      ? "Moving to stop"
      : tour.phase === "playing"
        ? "Automatic walkthrough"
        : tour.phase === "paused"
          ? "Tour paused"
          : tour.index < 0
            ? "Tour ready"
            : "Tour stopped";
  return (
    <Modal
      title={t("Guided tours")}
      drawer
      className="guided-tours"
      overlayClassName="guided-tours-overlay"
      onClose={() => {
        tour.stop();
        onClose();
      }}
    >
      <div className="guided-tours-content">
        <p className="guided-tours-note">
          {t("Choose a tour to review its stops. Start when you are ready.")}
        </p>
        <div
          className="guided-tour-choices"
          role="group"
          aria-label={t("Guided tours")}
        >
          {(["amenities", "equipment"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              className="guided-tour-choice"
              aria-pressed={kind === choice}
              aria-label={t(
                choice === "amenities" ? "Amenities Tour" : "Equipment Tour",
              )}
              disabled={busy}
              onClick={() => {
                tour.stop();
                setKind(choice);
              }}
            >
              {choice === "amenities" ? (
                <Coffee size={20} />
              ) : (
                <FlaskConical size={20} />
              )}
              <strong>
                {t(
                  choice === "amenities" ? "Amenities Tour" : "Equipment Tour",
                )}
              </strong>
              <span>{stopCount(tours[choice].length)}</span>
            </button>
          ))}
        </div>
        <section aria-labelledby="guided-tour-heading">
          <div className="guided-tour-heading">
            <h3 id="guided-tour-heading">
              {t(kind === "amenities" ? "Amenities Tour" : "Equipment Tour")}
            </h3>
            <span>{stopCount(stops.length)}</span>
            {onEdit && tour.phase === "stopped" && (
              <button
                type="button"
                className="button secondary small"
                disabled={busy}
                onClick={() => onEdit(kind)}
              >
                {t("Edit guided tour")}
              </button>
            )}
          </div>
          <p className="guided-tours-note">
            {t(
              kind === "amenities"
                ? "Explore amenities at their confirmed tour locations."
                : "Explore the labs by room, with equipment presented together in each chapter.",
            )}
          </p>
          {!ready && (
            <p role="status">
              {t(
                "Navigation is available when the 3D viewer is connected and editing is finished.",
              )}
            </p>
          )}
          {!supported && (
            <p role="status">
              {t("Equipment tour navigation is unavailable in this 3D viewer.")}
            </p>
          )}
          {!stops.length && (
            <p role="status">
              {t(
                kind === "amenities"
                  ? "No amenities with confirmed tour locations are available for this 3D Space."
                  : "No equipment with confirmed tour locations is available for this 3D Space.",
              )}
            </p>
          )}
          <ol className="guided-tour-stops" aria-label={t("Tour stops")}>
            {stops.map((stop, index) => (
              <li
                key={stop.id}
                aria-current={current?.id === stop.id ? "step" : undefined}
              >
                <button
                  type="button"
                  className="button secondary"
                  disabled={!ready || !supported || busy}
                  onClick={() => void tour.visit(index)}
                >
                  <MapPin size={16} aria-hidden="true" />
                  {label(stop)}
                  {stop.items && stop.items.length > 1 && (
                    <small>
                      {t("{{count}} instruments", { count: stop.items.length })}
                    </small>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </section>
        <div className="guided-tour-player">
          <div role="status" aria-live="polite" aria-atomic="true">
            <strong>{t(status)}</strong>
            {current && (
              <p>
                {t("Tour progress: {{value0}} / {{value1}} — {{value2}}", {
                  value0: tour.index + 1,
                  value1: stops.length,
                  value2: label(current),
                })}
              </p>
            )}
            {announcement && <p>{t(announcement)}</p>}
          </div>
          {current && (
            <div
              className="guided-tour-description"
              aria-label={t("Text alternative")}
            >
              <strong>{label(current)}</strong>
              {current.items && current.items.length > 1 && (
                <ul className="equipment-chapter-items">
                  {current.items.map((item) => (
                    <li key={item.id}>{t(String(item.name))}</li>
                  ))}
                </ul>
              )}
              <p>
                {description.text ||
                  t("No description is available for this selection.")}
              </p>
              {description.text &&
                !description.translated &&
                i18n.language !== "en" && (
                  <small>
                    {t("Original description — translation unavailable.")}
                  </small>
                )}
            </div>
          )}
          {tour.failed && (
            <div role="alert">
              <p>
                {t(
                  "This stop could not be opened. Retry or choose another stop.",
                )}
              </p>
              <button
                type="button"
                className="button secondary"
                disabled={!ready || !supported || busy}
                onClick={() => void tour.visit(tour.index)}
              >
                {t("Retry stop")}
              </button>
            </div>
          )}
          <div
            className="guided-tour-controls"
            role="group"
            aria-label={t("Walkthrough controls")}
          >
            <button
              type="button"
              className="button primary"
              disabled={
                !ready ||
                !supported ||
                busy ||
                playing ||
                reducedMotion ||
                !stops.length
              }
              onClick={() => void tour.start()}
            >
              {t("Start Tour")}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={!playing && tour.phase !== "moving"}
              onClick={tour.pause}
            >
              {t("Pause")}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={
                !ready ||
                !supported ||
                busy ||
                reducedMotion ||
                tour.phase !== "paused" ||
                tour.failed
              }
              onClick={tour.resume}
            >
              {t("Resume")}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={!ready || !supported || busy || tour.index <= 0}
              onClick={() => void tour.visit(tour.index - 1)}
            >
              {t("Previous stop")}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={
                !ready ||
                !supported ||
                busy ||
                !stops.length ||
                tour.index >= stops.length - 1
              }
              onClick={() => void tour.visit(tour.index + 1)}
            >
              {t("Next stop")}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={tour.phase === "stopped"}
              onClick={tour.stop}
            >
              {t("Stop")}
            </button>
          </div>
          <p className="guided-tours-note">
            {t(
              reducedMotion
                ? "Reduced motion is active. Use Previous stop and Next stop to explore at your own pace."
                : "Each stop stays for eight seconds after arrival. Closing this panel stops the tour.",
            )}
          </p>
        </div>
      </div>
    </Modal>
  );
}
