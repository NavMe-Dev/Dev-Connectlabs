import { useLayoutEffect, useState, type RefObject } from "react";
import type { MpSdk } from "@matterport/sdk";
import { validPosition, type Position } from "./matterport";

const controls = [
  ".experience-header",
  ".experience-view-controls",
  ".experience-spaces:not([hidden])",
  ".mobile-viewer-tools-panel",
  ".viewer-footer-surface",
  ".viewer-load-error",
  ".destination-motion-status",
  ".room-view-controls",
  ".tour-preview-player",
  ".equipment-info-card",
].join(",");

function distance(from: Position, to: Position) {
  return Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
}

export function useMobileTagAnchor(
  sdk: MpSdk | null,
  host: RefObject<HTMLDivElement | null>,
  tagId: string | undefined,
) {
  const [anchor, setAnchor] = useState<{
    sdk: MpSdk;
    tagId: string;
    left: number;
    top: number;
  } | null>(null);

  useLayoutEffect(() => {
    setAnchor(null);
    const viewer = host.current;
    const root = viewer?.closest(".experience-immersive");
    const dock = viewer?.querySelector(".viewer-contact-dock");
    if (
      !sdk?.Tag?.data ||
      !sdk.Camera?.pose ||
      !sdk.Conversion?.worldToScreen ||
      !sdk.Renderer?.getWorldPositionData ||
      !tagId ||
      !viewer ||
      !root ||
      !dock
    )
      return;
    const scene = sdk;
    const tag = tagId;
    const container = viewer;
    const contactDock = dock;
    const layout = root;

    let disc: Position | undefined;
    let pose: MpSdk.Camera.Pose | undefined;
    let poseSignature = "";
    let frame = 0;
    let revision = 0;
    let pending = false;
    let disposed = false;

    function schedule() {
      revision++;
      if (!frame) frame = requestAnimationFrame(project);
    }

    function project() {
      frame = 0;
      setAnchor(null);
      if (
        pending ||
        !pose ||
        pose.mode !== "mode.inside" ||
        !disc ||
        container.closest('[hidden], [inert], [aria-hidden="true"]')
      )
        return;

      const bounds = container.getBoundingClientRect();
      const button = contactDock.getBoundingClientRect();
      let point: Position;
      try {
        point = scene.Conversion.worldToScreen(disc, pose, {
          w: bounds.width,
          h: bounds.height,
        });
      } catch {
        return;
      }
      if (
        ![point.x, point.y, point.z].every(Number.isFinite) ||
        point.z < 0 ||
        point.z > 1 ||
        point.x < 0 ||
        point.x >= bounds.width ||
        point.y < 0 ||
        point.y >= bounds.height ||
        !button.width ||
        !button.height ||
        button.width + 16 > bounds.width
      )
        return;

      const left = Math.max(
        8,
        Math.min(point.x - button.width / 2, bounds.width - button.width - 8),
      );
      const top = point.y - button.height - 18;
      if (top < 8) return;
      const blocked = [...layout.querySelectorAll(controls)].some((control) => {
        const rect = control.getBoundingClientRect();
        const style = getComputedStyle(control);
        if (!rect.width || !rect.height || style.visibility === "hidden")
          return false;
        const overlaps = (
          x: number,
          y: number,
          width: number,
          height: number,
        ) =>
          bounds.left + x < rect.right &&
          bounds.left + x + width > rect.left &&
          bounds.top + y < rect.bottom &&
          bounds.top + y + height > rect.top;
        return (
          overlaps(point.x - 8, point.y - 8, 16, 16) ||
          overlaps(left, top, button.width, button.height)
        );
      });
      if (blocked || !validPosition(pose.position)) return;

      // Only display the label when the tag disc is in front of the model.
      const camera = { ...pose.position };
      const tagDistance = distance(camera, disc);
      const sample = revision;
      pending = true;
      void scene.Renderer.getWorldPositionData({ x: point.x, y: point.y })
        .then(({ position }) => {
          if (
            !disposed &&
            sample === revision &&
            (!position ||
              (validPosition(position) &&
                distance(camera, position) + 0.12 >= tagDistance))
          )
            setAnchor({ sdk: scene, tagId: tag, left, top });
        })
        .catch(() => {})
        .finally(() => {
          pending = false;
          if (!disposed && sample !== revision && !frame)
            frame = requestAnimationFrame(project);
        });
    }

    function updateTag(tag: MpSdk.Tag.TagData | undefined) {
      const position =
        tag?.enabled && tag.discPosition && validPosition(tag.discPosition)
          ? tag.discPosition
          : undefined;
      if (
        position?.x === disc?.x &&
        position?.y === disc?.y &&
        position?.z === disc?.z
      )
        return;
      disc = position && { ...position };
      schedule();
    }
    const tags = sdk.Tag.data.subscribe({
      onAdded: (id, value) => {
        if (id === tag) updateTag(value);
      },
      onUpdated: (id, value) => {
        if (id === tag) updateTag(value);
      },
      onRemoved: (id) => {
        if (id === tag) updateTag(undefined);
      },
      onCollectionUpdated: (collection) => updateTag(collection[tag]),
    });
    const camera = sdk.Camera.pose.subscribe((value) => {
      pose = value;
      const signature = JSON.stringify([
        value.mode,
        value.position,
        value.rotation,
        value.projection,
      ]);
      if (signature === poseSignature) return;
      poseSignature = signature;
      schedule();
    });
    const resize = new ResizeObserver(schedule);
    resize.observe(viewer);
    resize.observe(dock);
    const overlays = new MutationObserver(schedule);
    overlays.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "inert",
        "aria-hidden",
        "data-expanded",
        "data-side",
      ],
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      overlays.disconnect();
      tags.cancel();
      camera.cancel();
    };
  }, [sdk, host, tagId]);

  return anchor && anchor.sdk === sdk && anchor.tagId === tagId ? anchor : null;
}
