import { spaceCompany } from "../lib/data";
import { t, useTranslation } from "../i18n";
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { MpSdk } from "@matterport/sdk";
import { ExternalLink, MessageSquare, X } from "lucide-react";
import { safeLink } from "../lib/experience";
import {
  spaceAssignment,
  roomLabel,
  occupancyText,
  spaceStatus,
  spaceTypeLabel,
  type Data,
} from "../lib/data";
import type { Row } from "../lib/types";
import type { Position } from "../lib/matterport";
import {
  occupancyStatusLabel,
  publishedOccupancyStatus,
  publishedOccupancyColors,
} from "../lib/occupancy";
import { placePopup, type Rect } from "../lib/popup-layout";
import { ShareLocationButton } from "./ShareLocationButton";

const obstacleSelector = [
  ".connect-summary",
  ".connect-results",
  ".editor-bar",
  ".notice",
  ".dialog",
  ".space-assistant",
  ".assistant-launcher",
  ".viewer-platform-brand",
  ".viewer-contact-dock",
  ".viewer-footer-surface",
  ".spaces-navigator[data-open='true']",
  ".spaces-navigator-toggle",
  ".experience-spaces:not([hidden])",
  ".experience-header",
  ".experience-view-controls",
  ".viewer-toolbar",
  ".viewer-control-dock",
  ".connect-bottom",
  ".connect-bottom-floating",
  ".equipment-placement-actions",
  ".marker-placement-target",
].join(",");

export function MarkerPopup({
  publicMode = false,
  sdk,
  host,
  markerAnchor,
  space,
  data,
  onClose,
  onDetails,
  onNavigate,
  onEnquire,
  onSetViewpoint,
  hasViewpoint,
  shareUrl,
}: {
  publicMode?: boolean;
  sdk: MpSdk | null;
  host: RefObject<HTMLDivElement | null>;
  markerAnchor: Position;
  space: Row;
  data: Data;
  onClose: () => void;
  onDetails: () => void;
  onNavigate: () => void;
  onEnquire?: () => void;
  onSetViewpoint?: () => void;
  hasViewpoint: boolean;
  shareUrl?: string;
}) {
  useTranslation();
  const card = useRef<HTMLDivElement>(null);
  const connector = useRef<SVGSVGElement>(null);
  const connectorLine = useRef<SVGLineElement>(null);
  const connectorPoint = useRef<SVGCircleElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const status = publicMode
    ? publishedOccupancyStatus(space.published_status)
    : spaceStatus(data, space);
  const website =
    publicMode && status === "Occupied"
      ? safeLink(space.published_company_website)
      : undefined;
  const enquire = publicMode && status === "Available" && Boolean(onEnquire);
  const actionCount =
    1 +
    Number(publicMode ? Boolean(website || enquire) : hasViewpoint) +
    Number(Boolean(onSetViewpoint)) +
    Number(Boolean(shareUrl));
  const preferredWidth = actionCount > 1 ? 280 : 220;

  useLayoutEffect(() => {
    if (!publicMode) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !card.current?.contains(event.target))
        closeRef.current();
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("click", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    document.addEventListener("wheel", dismiss, {
      capture: true,
      passive: true,
    });
    // Input inside the cross-origin walkthrough does not bubble to this page.
    // Camera changes cover walking, panning, zooming and changing viewer modes.
    let initial:
      | {
          position: { x: number; y: number; z: number };
          rotation: { x: number; y: number };
          mode: string | null;
          scale: number[];
        }
      | undefined;
    const subscription = sdk?.Camera?.pose?.subscribe((pose) => {
      if (!initial) {
        initial = {
          position: { ...pose.position },
          rotation: { ...pose.rotation },
          mode: pose.mode,
          scale: [pose.projection?.[0] || 0, pose.projection?.[5] || 0],
        };
        return;
      }
      const angle = (a: number, b: number) =>
        Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);
      if (
        pose.mode !== initial.mode ||
        Math.hypot(
          pose.position.x - initial.position.x,
          pose.position.y - initial.position.y,
          pose.position.z - initial.position.z,
        ) > 0.02 ||
        angle(pose.rotation.x, initial.rotation.x) > 1 ||
        angle(pose.rotation.y, initial.rotation.y) > 1 ||
        Math.abs((pose.projection?.[0] || 0) - initial.scale[0]) > 0.005 ||
        Math.abs((pose.projection?.[5] || 0) - initial.scale[1]) > 0.005
      )
        closeRef.current();
    });
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("click", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
      document.removeEventListener("wheel", dismiss, true);
      try {
        subscription?.cancel();
      } catch {
        /* Viewer may already be closed. */
      }
    };
  }, [publicMode, sdk, space.id]);

  useLayoutEffect(() => {
    if (!sdk?.Camera?.pose || !sdk.Conversion?.worldToScreen) return;
    let pose: MpSdk.Camera.Pose | null = null;
    let frame = 0;
    const observed = new Set<Element>();
    const resizeObserver = new ResizeObserver(schedule);
    const mutationRoot =
      host.current?.closest(".workspace-stage, .experience-immersive") ||
      host.current?.parentElement;
    const mutationObserver = new MutationObserver(schedule);
    const hide = () => {
      if (card.current) {
        card.current.style.visibility = "hidden";
        if (card.current.getAttribute("aria-hidden") !== "true")
          card.current.setAttribute("aria-hidden", "true");
      }
      if (connector.current) connector.current.style.visibility = "hidden";
    };
    const render = () => {
      const element = host.current;
      const popup = card.current;
      if (!element || !popup || !pose) {
        hide();
        return;
      }
      const bounds = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height) {
        hide();
        return;
      }
      try {
        const point = sdk.Conversion.worldToScreen(markerAnchor, pose, {
          w: bounds.width,
          h: bounds.height,
        });
        if (
          ![point.x, point.y, point.z].every(Number.isFinite) ||
          point.z < 0 ||
          point.z > 1 ||
          point.x < 0 ||
          point.x > bounds.width ||
          point.y < 0 ||
          point.y > bounds.height
        ) {
          hide();
          return;
        }

        const obstacles: Rect[] = [];
        document.querySelectorAll(obstacleSelector).forEach((obstacle) => {
          const rect = obstacle.getBoundingClientRect();
          const style = getComputedStyle(obstacle);
          if (
            !rect.width ||
            !rect.height ||
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0" ||
            rect.right <= bounds.left ||
            rect.left >= bounds.right ||
            rect.bottom <= bounds.top ||
            rect.top >= bounds.bottom
          )
            return;
          if (!observed.has(obstacle)) {
            observed.add(obstacle);
            resizeObserver.observe(obstacle);
          }
          obstacles.push({
            left: rect.left - bounds.left - 6,
            top: rect.top - bounds.top - 6,
            width: rect.width + 12,
            height: rect.height + 12,
          });
        });
        const placement = placePopup(
          { width: bounds.width, height: bounds.height },
          { width: preferredWidth, height: popup.scrollHeight + 2 },
          { x: point.x, y: point.y },
          obstacles,
          bounds.width < 600,
        );
        if (!placement || !connector.current || !connectorLine.current) {
          hide();
          return;
        }

        popup.style.left = `${placement.left}px`;
        popup.style.top = `${placement.top}px`;
        popup.style.width = `${placement.width}px`;
        popup.style.maxHeight = `${placement.height}px`;
        popup.style.visibility = "visible";
        if (popup.getAttribute("aria-hidden") !== "false")
          popup.setAttribute("aria-hidden", "false");
        if (popup.classList.contains("marker-popup-sheet") !== placement.sheet)
          popup.classList.toggle("marker-popup-sheet", placement.sheet);
        const placementSide = placement.side;
        if (popup.dataset.placement !== placementSide)
          popup.dataset.placement = placementSide;

        const edgeX = Math.max(
          placement.left,
          Math.min(placement.left + placement.width, point.x),
        );
        const edgeY = Math.max(
          placement.top,
          Math.min(placement.top + placement.height, point.y),
        );
        connectorLine.current.setAttribute("x1", String(point.x));
        connectorLine.current.setAttribute("y1", String(point.y));
        connectorLine.current.setAttribute("x2", String(edgeX));
        connectorLine.current.setAttribute("y2", String(edgeY));
        if (connectorPoint.current) {
          connectorPoint.current.setAttribute("cx", String(point.x));
          connectorPoint.current.setAttribute("cy", String(point.y));
        }
        connector.current.style.visibility = "visible";
      } catch {
        hide();
      }
    };
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    }

    const subscription = sdk.Camera.pose.subscribe((value) => {
      pose = value;
      schedule();
    });
    if (host.current) resizeObserver.observe(host.current);
    if (card.current) resizeObserver.observe(card.current);
    if (mutationRoot)
      mutationObserver.observe(mutationRoot, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class", "hidden", "aria-hidden", "data-open"],
      });
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    window.visualViewport?.addEventListener("resize", schedule);
    window.addEventListener("connectlabs:assistant-layout", schedule);
    return () => {
      subscription.cancel();
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.removeEventListener("connectlabs:assistant-layout", schedule);
    };
  }, [
    sdk,
    host,
    markerAnchor.x,
    markerAnchor.y,
    markerAnchor.z,
    preferredWidth,
  ]);

  const assignment = spaceAssignment(data, space);
  const company = spaceCompany(data, space);
  const companyName = String(
    publicMode ? space.published_company || "" : company?.name || "",
  ).trim();
  return (
    <>
      <svg
        ref={connector}
        className="popup-connector"
        aria-hidden="true"
        style={{ visibility: "hidden" }}
      >
        <line ref={connectorLine} />
        <circle ref={connectorPoint} r="5" />
      </svg>
      <div
        ref={card}
        className="quick-popup marker-popup"
        role="region"
        aria-label={t("Space preview")}
        aria-hidden="true"
        data-placement="measuring"
        style={{
          left: 12,
          top: 12,
          width: preferredWidth,
          maxHeight: "calc(100% - 24px)",
          visibility: "hidden",
        }}
      >
        <button
          className="icon-button popup-close"
          onClick={onClose}
          aria-label={t("Close preview")}
        >
          <X size={16} />
        </button>
        <span className="eyebrow">
          {String(space.office_number || "SPACE")}
        </span>
        <h3>{companyName || roomLabel(space)}</h3>
        <p>
          {t(spaceTypeLabel(space.type))}
          {(!publicMode || Boolean(space.published_status)) && (
            <>
              {" "}
              ·{" "}
              <span
                aria-hidden="true"
                className={`occupancy-dot ${status.toLowerCase()}`}
                style={
                  publicMode
                    ? {
                        background:
                          publishedOccupancyColors[
                            publishedOccupancyStatus(space.published_status)
                          ],
                      }
                    : undefined
                }
              />{" "}
              <strong>
                {t(
                  publicMode
                    ? publishedOccupancyStatus(space.published_status)
                    : occupancyStatusLabel(status),
                )}
              </strong>
            </>
          )}
        </p>
        {!publicMode && !companyName ? (
          <p data-testid="popup-company">
            {t(occupancyText(status, company?.name, !!assignment))}
          </p>
        ) : null}
        {publicMode && Boolean(space.published_company_description) && (
          <p>{t(String(space.published_company_description))}</p>
        )}
        {publicMode && Boolean(space.description) && (
          <p>{t(String(space.description))}</p>
        )}
        {!publicMode && !hasViewpoint && <p>{t("No saved room viewpoint.")}</p>}
        <div className="marker-popup-actions">
          {shareUrl && (
            <ShareLocationButton
              label={String(space.office_number || space.name)}
              url={shareUrl}
            />
          )}
          {website && (
            <a
              className="button primary small"
              href={website}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("Visit company website")}
              onClick={onClose}
            >
              <ExternalLink size={15} aria-hidden="true" />
              {t("Website")}
            </a>
          )}
          {enquire && (
            <button
              type="button"
              className="button primary small"
              onClick={() => {
                onClose();
                onEnquire?.();
              }}
            >
              <MessageSquare size={15} aria-hidden="true" />
              {t("Ask Craig")}
            </button>
          )}
          {!publicMode && hasViewpoint && (
            <button className="button secondary small" onClick={onNavigate}>
              {t("Test Room Navigation")}
            </button>
          )}
          {onSetViewpoint && (
            <button className="button secondary small" onClick={onSetViewpoint}>
              {hasViewpoint
                ? t("Replace Room Viewpoint")
                : t("Set Room Viewpoint")}
            </button>
          )}
          <button
            className={`button ${publicMode ? "secondary" : "primary"} small`}
            aria-label={
              publicMode
                ? t("View details")
                : status === "Available"
                  ? t("Assign Company / View details")
                  : t("View details")
            }
            onClick={onDetails}
          >
            {publicMode
              ? t("View Details")
              : status === "Available"
                ? t("Assign Company / View Details")
                : t("View Details")}
          </button>
        </div>
      </div>
    </>
  );
}
