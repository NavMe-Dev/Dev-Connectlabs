import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MpSdk } from "@matterport/sdk";
import type { Row } from "./types";
import { occupancyText, spaceTypeLabel, type Data } from "./data";
import {
  occupancyStatusLabel,
  resolveOccupancy,
  sdkColor,
  publishedOccupancyStatus,
} from "./occupancy";
import { configureCustomTag } from "./custom-tag-actions";
import { sdkError } from "./matterport-sdk";
import { t, useTranslation } from "../i18n";

// Reconcile only our own tags. Serialize mutations so rapid filtering cannot leak
// late Tag.add results, and leave the iframe/SDK connection intact on data edits.
export function useOccupancyTags(
  sdk: MpSdk | null,
  data: Data,
  scanId: string,
  visibleSpaceIds: string[] | undefined,
  onSelect: (row: Row | null) => void,
  onError: (message: string) => void,
  key: string,
  labelSpaceId?: string,
) {
  useTranslation();
  const state = useRef<{
    sdk: MpSdk;
    tags: Map<string, { sdkId: string; signature: string; spaceId: string }>;
    queue: Promise<void>;
    disposed: boolean;
  } | null>(null);
  const [labelTag, setLabelTag] = useState<{
    sdk: MpSdk;
    spaceId: string;
    sdkId: string;
  }>();
  const latest = useRef({ data, onSelect, onError, labelSpaceId });
  latest.current = { data, onSelect, onError, labelSpaceId };
  function updateLabelTag() {
    const current = state.current;
    const spaceId = latest.current.labelSpaceId;
    const tag =
      current && !current.disposed && spaceId
        ? [...current.tags.values()].find((item) => item.spaceId === spaceId)
        : undefined;
    setLabelTag((previous) => {
      if (!current || !spaceId || !tag) return undefined;
      if (previous?.sdk === current.sdk && previous.sdkId === tag.sdkId)
        return previous;
      return { sdk: current.sdk, spaceId, sdkId: tag.sdkId };
    });
  }
  useLayoutEffect(() => {
    if (!sdk) return;
    const current = {
      sdk,
      tags: new Map<
        string,
        { sdkId: string; signature: string; spaceId: string }
      >(),
      queue: Promise.resolve(),
      disposed: false,
    };
    state.current = current;
    const click = (id: string) => {
      if (current.disposed) return;
      const tag = [...current.tags.values()].find((t) => t.sdkId === id);
      const space = latest.current.data.spaces.find(
        (s) => s.id === tag?.spaceId,
      );
      latest.current.onSelect(space || null);
    };
    const hasClick = !!sdk.on && !!sdk.Mattertag?.Event?.CLICK;
    if (hasClick) sdk.on(sdk.Mattertag.Event.CLICK, click);
    const sub = sdk.Tag.openTags.subscribe((value) => {
      if (current.disposed) return;
      const id = [...value.selected][0] || value.docked;
      if (!id) return;
      const owned = [...current.tags.values()].some((t) => t.sdkId === id);
      if (!owned) {
        latest.current.onSelect(null);
        return;
      }
      if (!hasClick) click(id);
      // Close only our duplicate billboard if another SDK operation forced it open.
      void sdk.Tag.close?.(id).catch(() => {});
    });
    return () => {
      current.disposed = true;
      // Layout cleanup runs before the viewer's passive SDK disconnection.
      // Also tolerate a connection already closed by the player.
      try {
        sub.cancel();
      } catch {}
      try {
        if (hasClick) sdk.off(sdk.Mattertag.Event.CLICK, click);
      } catch {}
      void current.queue.finally(async () => {
        const ids = [...current.tags.values()].map((t) => t.sdkId);
        if (ids.length) {
          try {
            await sdk.Tag.remove(...ids);
          } catch {}
        }
        current.tags.clear();
      });
    };
  }, [sdk]);
  useEffect(() => updateLabelTag(), [sdk, labelSpaceId]);
  const spacesById = new Map(data.spaces.map((s) => [s.id, s]));
  const visible = visibleSpaceIds ? new Set(visibleSpaceIds) : null;
  const descriptors = data.markers
    .filter(
      (m) =>
        m.scan_id === scanId &&
        m.visible &&
        (!visible || visible.has(String(m.space_id))),
    )
    .map((m) => {
      const s = spacesById.get(String(m.space_id));
      const resolved = resolveOccupancy(
        s || { id: String(m.space_id) },
        data.occupancies,
        data.companies,
      );
      const { assignment, company, status } = resolved;
      return {
        id: m.id,
        spaceId: String(m.space_id),
        label:
          s && "published_status" in s
            ? [
                s.office_number,
                s.published_status ? t(String(s.published_status)) : "",
                s.published_company,
              ]
                .filter(Boolean)
                .join(" · ")
            : `${s?.office_number || ""}${s?.name ? ` · ${t(String(s.name))}` : ""} · ${t(occupancyStatusLabel(status))}${company ? ` · ${company.name}` : ""}`.trim(),
        description:
          s && "published_status" in s
            ? [
                t(spaceTypeLabel(s.type)),
                s.published_status ? t(String(s.published_status)) : "",
                s.published_company,
              ]
                .filter(Boolean)
                .join(" · ")
            : `${t(spaceTypeLabel(s?.type))} · ${t(occupancyStatusLabel(status))} · ${company?.name || t(occupancyText(status, undefined, !!assignment))}`,
        anchorPosition: {
          x: Number(m.position_x),
          y: Number(m.position_y),
          z: Number(m.position_z),
        },
        stemVector: { x: 0, y: 0.3, z: 0 },
        color: sdkColor(
          s && "published_status" in s
            ? publishedOccupancyStatus(s.published_status)
            : status,
        ),
      };
    });
  const signature = JSON.stringify(descriptors);
  useEffect(() => {
    const current = state.current;
    if (!sdk || !current || current.sdk !== sdk) return;
    const desired: typeof descriptors = JSON.parse(signature);
    current.queue = current.queue
      .then(async () => {
        if (current.disposed) return;
        const desiredById = new Map(
          desired.map((d) => [d.id, JSON.stringify(d)]),
        );
        for (const [id, tag] of current.tags) {
          const next = desired.find((d) => d.id === id);
          if (!next) {
            await sdk.Tag.remove(tag.sdkId);
            current.tags.delete(id);
            continue;
          }
          if (desiredById.get(id) !== tag.signature) {
            const old = JSON.parse(tag.signature);
            if (
              old.label !== next.label ||
              old.description !== next.description
            )
              await sdk.Tag.editBillboard(tag.sdkId, {
                label: next.label,
                description: next.description,
              });
            if (JSON.stringify(old.color) !== JSON.stringify(next.color))
              await sdk.Tag.editColor(tag.sdkId, next.color);
            if (
              JSON.stringify(old.anchorPosition) !==
              JSON.stringify(next.anchorPosition)
            )
              await sdk.Tag.editPosition(tag.sdkId, {
                anchorPosition: next.anchorPosition,
                stemVector: next.stemVector,
              });
            tag.signature = JSON.stringify(next);
          }
        }
        for (const d of desired) {
          if (current.disposed) break;
          if (current.tags.has(d.id)) continue;
          const ids = await sdk.Tag.add({
            label: d.label,
            description: d.description,
            anchorPosition: d.anchorPosition,
            stemVector: d.stemVector,
            color: d.color,
          });
          if (current.disposed) {
            await sdk.Tag.remove(...ids);
            break;
          }
          try {
            await configureCustomTag(sdk, ids[0]);
          } catch (error) {
            await sdk.Tag.remove(...ids);
            throw new Error(
              "Custom popup setup failed: " + sdkError(error, key),
            );
          }
          if (current.disposed) {
            await sdk.Tag.remove(...ids);
            break;
          }
          current.tags.set(d.id, {
            sdkId: ids[0],
            signature: JSON.stringify(d),
            spaceId: d.spaceId,
          });
        }
      })
      .catch((e) => {
        if (!current.disposed)
          latest.current.onError(
            "Marker rendering unavailable: " + sdkError(e, key),
          );
      })
      .finally(() => {
        if (!current.disposed && latest.current.labelSpaceId) updateLabelTag();
      });
  }, [sdk, signature, key]);
  return labelTag && labelTag.sdk === sdk && labelTag.spaceId === labelSpaceId
    ? labelTag.sdkId
    : undefined;
}
