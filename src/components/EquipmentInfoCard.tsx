import { useEffect, useId, useRef, useState, type RefObject } from "react";
import type { MpSdk } from "@matterport/sdk";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Wrench,
  X,
} from "lucide-react";
import type { Row } from "../lib/types";
import { t, useTranslation } from "../i18n";
import {
  equipmentDescriptionFields,
  hasEquipmentPosition,
} from "../lib/equipment";
import {
  EquipmentPrivatePhoto,
  appMedia,
  equipmentMediaLinks,
  appAttachmentLinks,
} from "./NativeEquipmentList";
import "./EquipmentInfoCard.css";
import { equipmentViewpoint } from "../lib/equipment-viewpoint";
import { ShareLocationButton } from "./ShareLocationButton";

export function EquipmentInfoCard({
  item,
  sdk,
  host,
  admin,
  onClose,
  onBack,
  shareUrl,
  location,
}: {
  item: Row;
  sdk: MpSdk | null;
  host: RefObject<HTMLDivElement | null>;
  admin: boolean;
  onClose: () => void;
  onBack?: () => void;
  shareUrl?: string;
  location?: string;
}) {
  useTranslation();
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const detailsId = useId();
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const expanded = admin || expandedItemId === String(item.id);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    (admin ? closeRef : toggleRef).current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      // A modal owns Escape while it is open. Closing Ask Craig should restore
      // this selected POI, rather than also dismissing its underlying card.
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !(
          event.target instanceof Element &&
          event.target.closest('[role="dialog"]')
        )
      )
        onCloseRef.current();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [admin]);
  useEffect(() => {
    if (
      !admin ||
      !sdk?.Camera?.pose ||
      !sdk.Conversion?.worldToScreen ||
      !hasEquipmentPosition(item)
    )
      return;
    let pose: MpSdk.Camera.Pose | null = null;
    const project = () => {
      if (!pose || !host.current) return;
      const { width, height } = host.current.getBoundingClientRect();
      try {
        const p = sdk.Conversion.worldToScreen(
          {
            x: Number(item.position_x),
            y: Number(item.position_y),
            z: Number(item.position_z),
          },
          pose,
          { w: width, h: height },
        );
        setPoint(
          [p.x, p.y, p.z].every(Number.isFinite) && p.z >= 0 && p.z <= 1
            ? {
                x: Math.max(16, Math.min(p.x + 24, width - 352)),
                y: Math.max(90, Math.min(p.y - 100, height - 370)),
              }
            : null,
        );
      } catch {
        setPoint(null);
      }
    };
    const sub = sdk.Camera.pose.subscribe((value) => {
      pose = value;
      project();
    });
    const observer = new ResizeObserver(project);
    if (host.current) observer.observe(host.current);
    return () => {
      sub.cancel();
      observer.disconnect();
    };
  }, [sdk, host, item, admin]);
  const app = admin ? appMedia(item) : {};
  const parsed = equipmentDescriptionFields(String(item.description || ""));
  const manufacturer =
    item.manufacturer || app.manufacturer || parsed.manufacturer;
  const model =
    item.equipment_model || item.model || app.modelNumber || parsed.model;
  const links = admin
    ? [...new Set([...equipmentMediaLinks(item), ...appAttachmentLinks(item)])]
    : [];
  const details = (
    <>
      <div className="equipment-info-body">
        {!admin &&
          String(item.matterport_tag_id || "").startsWith("connectlabs:") &&
          !hasEquipmentPosition(item) &&
          !equipmentViewpoint(item) && (
            <p role="status">
              {t("A location has not been saved for this equipment yet.")}
            </p>
          )}
        {(manufacturer || model) && (
          <dl>
            {manufacturer && (
              <div>
                <dt>{t("Manufacturer")}</dt>
                <dd>
                  <bdi>{String(manufacturer)}</bdi>
                </dd>
              </div>
            )}
            {model && (
              <div>
                <dt>{t("Model Number")}</dt>
                <dd>
                  <bdi>{String(model)}</bdi>
                </dd>
              </div>
            )}
          </dl>
        )}
        {item.description && <p>{t(String(item.description))}</p>}
        {admin && typeof app.photo === "string" && app.photo && (
          <EquipmentPrivatePhoto path={app.photo} item={item} />
        )}
        {links.map((url, index) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer">
            {t("Equipment media")} {index + 1}
          </a>
        ))}
        {admin && (
          <dl>
            <div>
              <dt>{t("3D Model ID")}</dt>
              <dd>{String(item.model_id || "")}</dd>
            </div>
            <div>
              <dt>{t("Equipment tag ID")}</dt>
              <dd>{String(item.matterport_tag_id)}</dd>
            </div>
          </dl>
        )}
      </div>
    </>
  );
  return (
    <article
      className="equipment-info-card"
      data-public-card={!admin}
      data-expanded={expanded}
      aria-label={`${t("Equipment details")}: ${t(String(item.name))}`}
      style={point ? { left: point.x, top: point.y } : undefined}
    >
      {onBack && (
        <button className="equipment-info-back" type="button" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" />
          {t("Back to Equipment")}
        </button>
      )}
      <header>
        <span className="equipment-info-icon">
          <Wrench size={20} />
        </span>
        <div className="equipment-info-heading">
          <span className="equipment-selection-status">
            <Check size={12} aria-hidden="true" />
            {t("Selected Equipment")}
          </span>
          <h2>{t(String(item.name))}</h2>
          <p className="equipment-info-location">
            {t("Location")}:{" "}
            <bdi>
              {String(
                location ||
                  item.location_label ||
                  item.room_number ||
                  t("Location not recorded"),
              )}
            </bdi>
          </p>
        </div>
        {(!admin || shareUrl) && (
          <div className="equipment-info-tools">
            {!admin && (
              <button
                ref={toggleRef}
                className="equipment-info-toggle"
                type="button"
                aria-expanded={expanded}
                aria-controls={detailsId}
                onClick={() => {
                  setExpandedItemId(expanded ? null : String(item.id));
                  toggleRef.current?.focus({ preventScroll: true });
                }}
              >
                {t(expanded ? "Hide details" : "View details")}
                {expanded ? (
                  <ChevronUp size={16} aria-hidden="true" />
                ) : (
                  <ChevronDown size={16} aria-hidden="true" />
                )}
              </button>
            )}
            {shareUrl && (
              <ShareLocationButton
                label={String(item.name || t("Equipment"))}
                url={shareUrl}
              />
            )}
          </div>
        )}
        <button
          ref={closeRef}
          className="equipment-info-close"
          type="button"
          aria-label={t("Close equipment details")}
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </header>
      {admin ? (
        details
      ) : (
        <div
          className="equipment-info-details"
          id={detailsId}
          hidden={!expanded}
        >
          {details}
        </div>
      )}
    </article>
  );
}
