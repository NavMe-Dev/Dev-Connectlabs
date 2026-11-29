import { t } from "../i18n";
import type { Data } from "./data";
import type { Row } from "./types";
import type { MpSdk } from "@matterport/sdk";
import { nativeEquipmentTagIdsByModel } from "./native-equipment-config";
import { equipmentViewpoint } from "./equipment-viewpoint";

export type EquipmentReviewStatus = "Pending" | "Approved" | "Rejected";

/** Use explicit catalog associations, never infer a room from nearby geometry. */
export function equipmentLocation(
  item: Row,
  data: Pick<Data, "spaces" | "floors">,
) {
  const room = data.spaces.find((space) => space.id === item.space_id);
  const floor = data.floors.find(
    (floor) => floor.id === (item.floor_id || room?.floor_id),
  );
  const roomNumber = String(
    room?.office_number || item.room_number || "",
  ).trim();
  if (!roomNumber) return "";
  return [
    roomNumber,
    room?.name && room.name !== roomNumber ? String(room.name) : "",
    floor?.name ? String(floor.name) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function equipmentForSpace(
  data: Pick<Data, "equipment">,
  spaceId: string,
  publicOnly = false,
) {
  return data.equipment.filter(
    (item) =>
      item.space_id === spaceId &&
      item.review_status === "Approved" &&
      (!publicOnly ||
        (item.public_published === true && item.visible !== false)),
  );
}

export function equipmentForAdminSpace(
  data: Pick<Data, "equipment">,
  spaceId: string,
) {
  return data.equipment.filter((item) => item.space_id === spaceId);
}

export function equipmentSearchText(items: Row[]) {
  return items
    .flatMap((item) => [
      item.name,
      item.description,
      t(String(item.name || "")),
      t(String(item.description || "")),
      item.manufacturer,
      item.equipment_model,
      ...((item.keywords as string[]) || []),
    ])
    .filter(Boolean)
    .join(" ");
}

export function equipmentLabel(item: Row) {
  return String(item.name || item.description || "Equipment");
}

export function hasEquipmentPosition(item: Row) {
  return [item.position_x, item.position_y, item.position_z].every(
    (value) =>
      value !== null &&
      value !== undefined &&
      value !== "" &&
      Number.isFinite(Number(value)),
  );
}

// Import candidates remain pending/private. The live sidebar separately uses
// explicit source classifications, reviewed associations, or model allowlists.
export function nativeTagCandidate(tag: Record<string, unknown>, modelId = "") {
  const position = tag.anchorPosition as
    { x?: number; y?: number; z?: number } | undefined;
  return {
    id: String(tag.id || ""),
    matterport_tag_id: String(tag.id || ""),
    model_id: modelId,
    enabled: tag.enabled !== false,
    category: typeof tag.category === "string" ? tag.category : "",
    name: String(tag.label || ""),
    description: String(tag.description || ""),
    keywords: Array.isArray(tag.keywords) ? tag.keywords.map(String) : [],
    matterport_room_id: String(tag.roomId || ""),
    position_x: Number.isFinite(position?.x) ? position?.x : null,
    position_y: Number.isFinite(position?.y) ? position?.y : null,
    position_z: Number.isFinite(position?.z) ? position?.z : null,
    stem_vector_x: Number.isFinite((tag.stemVector as { x?: number })?.x)
      ? (tag.stemVector as { x: number }).x
      : null,
    stem_vector_y: Number.isFinite((tag.stemVector as { y?: number })?.y)
      ? (tag.stemVector as { y: number }).y
      : null,
    stem_vector_z: Number.isFinite((tag.stemVector as { z?: number })?.z)
      ? (tag.stemVector as { z: number }).z
      : null,
    visible: tag.enabled !== false,
    media:
      tag.media && typeof tag.media === "object"
        ? tag.media
        : typeof tag.mediaUrl === "string" && tag.mediaUrl
          ? { url: tag.mediaUrl }
          : {},
    attachments: Array.isArray(tag.attachments) ? tag.attachments : [],
    source_metadata: tag,
    review_status: "Pending" as const,
    public_published: false,
  };
}

export function equipmentPositionChanged(item: Row) {
  const source = item.source_metadata as Record<string, unknown> | undefined;
  const original = source?.anchorPosition as
    Record<string, unknown> | undefined;
  return (
    !!original &&
    hasEquipmentPosition(item) &&
    ["x", "y", "z"].every(
      (axis) =>
        typeof original[axis] === "number" && Number.isFinite(original[axis]),
    ) &&
    ["x", "y", "z"].some(
      (axis) => Number(item[`position_${axis}`]) !== original[axis],
    )
  );
}

export function equipmentDescriptionFields(description: string) {
  // Extract only explicit fields; the first line is not assumed to be a brand.
  const text = description
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "");
  return {
    model:
      text.match(
        /^\s*(?:model(?:\s*(?:no\.?|number|#))?)\s*[:：]\s*(.+?)\s*$/im,
      )?.[1] || "",
    manufacturer:
      text.match(
        /^\s*(?:manufacturer|brand|make)\s*[:：]\s*(.+?)\s*$/im,
      )?.[1] || "",
  };
}

export function nativeEquipmentForModel(
  tags: Row[],
  scan: Row,
  reviewed: Row[],
  spaces: Row[],
  publicOnly = false,
) {
  const modelId = String(scan.model_id || "");
  const allowlist = new Set(nativeEquipmentTagIdsByModel[modelId] || []);
  const saved = new Map(
    reviewed
      .filter(
        (row) =>
          row.scan_id === scan.id &&
          (!row.model_id || row.model_id === modelId) &&
          (!row.building_id || row.building_id === scan.building_id),
      )
      .map((row) => [String(row.matterport_tag_id || ""), row]),
  );
  const found = new Map<string, Row>();

  function add(item: Row, classification: string) {
    const id = String(item.matterport_tag_id || "");
    if (
      !id ||
      !String(item.name || "").trim() ||
      (publicOnly &&
        (item.review_status !== "Approved" ||
          item.public_published !== true ||
          item.visible === false))
    )
      return;
    // Only explicit room references are used. A native Matterport room ID is
    // useful only when an existing ConnectLabs room has that exact reference.
    const room = item.space_id
      ? spaces.find((candidate) => candidate.id === item.space_id)
      : item.matterport_room_id
        ? spaces.find(
            (candidate) =>
              candidate.matterport_room_id === item.matterport_room_id,
          )
        : undefined;
    const media = item.media as Record<string, unknown> | undefined;
    const app = media?.connectlabs as Record<string, unknown> | undefined;
    const sourceFields = equipmentDescriptionFields(
      String(item.description || ""),
    );
    found.set(`${modelId}:${id}`, {
      ...item,
      model_id: modelId,
      scan_id: scan.id,
      model: String(
        item.equipment_model || app?.modelNumber || sourceFields.model,
      ),
      manufacturer: String(
        item.manufacturer || app?.manufacturer || sourceFields.manufacturer,
      ),
      space_id: room?.id || item.space_id || "",
      room_number: room?.office_number || "",
      classification,
    });
  }

  for (const tag of tags) {
    const id = String(tag.matterport_tag_id || "");
    if (!id || tag.model_id !== modelId) continue;
    const association = saved.get(id);
    if (association) {
      // Saved edits win without changing imported provenance or source tags.
      // Keep the database UUID for owner edit actions, not the external tag ID.
      add({ ...tag, ...association }, "reviewed");
      continue;
    }
    // Native Showcase tags do not authorize additional public API data. Public
    // equipment needs an explicit saved approval and publication decision.
    if (publicOnly) continue;
    const keywords = Array.isArray(tag.keywords)
      ? tag.keywords.map((word) => String(word).trim().toLowerCase())
      : [];
    const classified =
      String(tag.category || "")
        .trim()
        .toLowerCase() === "equipment" ||
      keywords.some((word) =>
        [
          "equipment",
          "category:equipment",
          "type:equipment",
          "connectlabs:equipment",
        ].includes(word),
      );
    if (!classified && !allowlist.has(id)) continue;
    add(tag, allowlist.has(id) ? "configured" : "keyword");
  }
  // Equipment is available before the SDK connects, including Pending/Rejected
  // owner records and app-created entries that have no native Matterport tag.
  for (const row of saved.values())
    if (!found.has(`${modelId}:${String(row.matterport_tag_id || "")}`)) {
      const matches = String(row.matterport_tag_id || "").startsWith(
        "connectlabs:workbook:",
      )
        ? tags.filter(
            (tag) =>
              tag.model_id === modelId &&
              String(tag.name || "")
                .trim()
                .toLocaleLowerCase() ===
                String(row.name || "")
                  .trim()
                  .toLocaleLowerCase(),
          )
        : [];
      const native = matches.length === 1 ? matches[0] : undefined;
      add(
        native
          ? {
              ...row,
              matterport_tag_id: native.matterport_tag_id,
              ...(!hasEquipmentPosition(row) && hasEquipmentPosition(native)
                ? {
                    position_x: native.position_x,
                    position_y: native.position_y,
                    position_z: native.position_z,
                  }
                : {}),
              source_metadata: native.source_metadata,
            }
          : row,
        "reviewed",
      );
    }
  return [...found.values()].sort((a, b) =>
    String(a.name).localeCompare(String(b.name)),
  );
}

export function filterNativeEquipment(items: Row[], query: string) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = [
      item.name,
      item.model,
      item.manufacturer,
      item.description,
      t(String(item.name || "")),
      t(String(item.description || "")),
      ...((item.keywords as string[]) || []),
      item.room_number,
    ]
      .join(" ")
      .toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function nearestEquipmentSweep(
  tag: Row,
  sweeps: MpSdk.Sweep.ObservableSweepData[],
) {
  const authored = equipmentViewpoint(tag);
  if (authored)
    return sweeps.find(
      (sweep) =>
        sweep.enabled &&
        [sweep.id, sweep.sid, sweep.uuid].includes(authored.sweep_id),
    );
  if (!hasEquipmentPosition(tag)) return;
  const anchor = {
    x: Number(tag.position_x),
    y: Number(tag.position_y),
    z: Number(tag.position_z),
  };
  return sweeps
    .filter(
      (candidate) =>
        candidate.enabled &&
        candidate.id &&
        candidate.position &&
        [
          candidate.position.x,
          candidate.position.y,
          candidate.position.z,
        ].every((value) => typeof value === "number" && Number.isFinite(value)),
    )
    .sort(
      (a, b) =>
        Math.hypot(
          a.position.x - anchor.x,
          a.position.y - anchor.y,
          a.position.z - anchor.z,
        ) -
        Math.hypot(
          b.position.x - anchor.x,
          b.position.y - anchor.y,
          b.position.z - anchor.z,
        ),
    )[0];
}

export function equipmentFocusPoseReady(
  tag: Row,
  pose: MpSdk.Camera.Pose | null,
  current: MpSdk.Sweep.ObservableSweepData | null,
  expected: MpSdk.Sweep.ObservableSweepData | undefined,
) {
  const authored = equipmentViewpoint(tag);
  if (
    (!hasEquipmentPosition(tag) && !authored) ||
    !pose ||
    pose.mode !== "mode.inside" ||
    !current ||
    !expected ||
    ![current.id, current.sid, current.uuid].includes(expected.id) ||
    ![current.id, current.sid, current.uuid].includes(pose.sweep) ||
    ![
      pose.position.x,
      pose.position.y,
      pose.position.z,
      pose.rotation.x,
      pose.rotation.y,
    ].every(Number.isFinite) ||
    Math.hypot(
      pose.position.x - expected.position.x,
      pose.position.y - expected.position.y,
      pose.position.z - expected.position.z,
    ) > 0.25
  )
    return false;
  const dx = Number(tag.position_x) - pose.position.x;
  if (authored)
    return (
      Math.abs(pose.rotation.x - authored.rotation_x) <= 3 &&
      Math.abs(((pose.rotation.y - authored.rotation_y + 540) % 360) - 180) <= 3
    );
  const dy = Number(tag.position_y) - pose.position.y;
  const dz = Number(tag.position_z) - pose.position.z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 0.05) return true;
  const pitch = (pose.rotation.x * Math.PI) / 180;
  const yaw = (pose.rotation.y * Math.PI) / 180;
  const facing =
    (-Math.sin(yaw) * Math.cos(pitch) * dx +
      Math.sin(pitch) * dy -
      Math.cos(yaw) * Math.cos(pitch) * dz) /
    distance;
  return facing >= Math.cos((3 * Math.PI) / 180);
}

export async function focusNativeEquipment(
  sdk: MpSdk,
  tag: Row,
  isCurrent: () => boolean = () => true,
  sweeps: MpSdk.Sweep.ObservableSweepData[] = [],
  focusSavedPosition = false,
  openBillboard = true,
  reducedMotion = false,
) {
  const id = String(tag.matterport_tag_id || "");
  if (!id || !isCurrent()) return;
  const instant =
    sdk.Camera?.TransitionType?.INSTANT || sdk.Sweep?.Transition?.INSTANT;
  const transition = reducedMotion
    ? instant
    : sdk.Camera?.TransitionType?.FADEOUT ||
      sdk.Sweep?.Transition?.FADEOUT ||
      instant;
  const authored = equipmentViewpoint(tag);
  if (authored) {
    const sweep = nearestEquipmentSweep(tag, sweeps);
    if (!sweep || !sdk.Sweep?.moveTo)
      throw new Error(
        "The saved equipment viewpoint is unavailable. Adjust its viewpoint in Admin.",
      );
    await sdk.Sweep.moveTo(sweep.id, {
      transition,
      rotation: { x: authored.rotation_x, y: authored.rotation_y },
    });
    return;
  }
  let navigated = false;
  const source = tag.source_metadata as Record<string, unknown> | undefined;
  const originalAnchor = source?.anchorPosition as
    { x?: number; y?: number; z?: number } | undefined;
  const axes = ["x", "y", "z"] as const;
  const movedPosition =
    hasEquipmentPosition(tag) &&
    originalAnchor &&
    axes.every(
      (axis) =>
        typeof originalAnchor[axis] === "number" &&
        Number.isFinite(originalAnchor[axis]),
    ) &&
    axes.some(
      (axis) => Number(tag[`position_${axis}`]) !== originalAnchor[axis],
    );
  const nativeTag = !id.startsWith("connectlabs:") && !movedPosition;
  const anchor = hasEquipmentPosition(tag)
    ? {
        x: Number(tag.position_x),
        y: Number(tag.position_y),
        z: Number(tag.position_z),
      }
    : undefined;
  const sweep = anchor ? nearestEquipmentSweep(tag, sweeps) : undefined;
  const preferSavedSweep = Boolean(
    focusSavedPosition && sweep && sdk.Sweep?.moveTo,
  );
  const navigateNative = async () => {
    if (!nativeTag || !sdk.Mattertag?.navigateToTag || !transition) return;
    try {
      await sdk.Mattertag.navigateToTag(id, transition);
      navigated = true;
    } catch {
      /* Some embeds expose read-only tags without native navigation. */
    }
  };
  // A saved anchor has one deliberate destination. Visiting the native tag first
  // adds an unnecessary second move and can expose incomplete scan geometry.
  if (!preferSavedSweep) await navigateNative();
  if (!isCurrent()) return;
  if ((!navigated || focusSavedPosition) && anchor) {
    let sweepMoved = false;
    const delta = sweep && {
      x: anchor.x - sweep.position.x,
      y: anchor.y - sweep.position.y,
      z: anchor.z - sweep.position.z,
    };
    const rotation =
      delta && Math.hypot(delta.x, delta.y, delta.z) >= 0.05
        ? {
            x:
              (Math.atan2(delta.y, Math.hypot(delta.x, delta.z)) * 180) /
              Math.PI,
            y: (Math.atan2(-delta.x, -delta.z) * 180) / Math.PI,
          }
        : undefined;
    if (sweep && sdk.Sweep?.moveTo && transition) {
      try {
        await sdk.Sweep.moveTo(sweep.id, {
          transition,
          ...(rotation ? { rotation } : {}),
        });
        sweepMoved = true;
        navigated = true;
      } catch {
        /* Native navigation remains a fallback for an unchanged source tag. */
      }
    }
    if (!isCurrent()) return;
    if (!navigated && preferSavedSweep) await navigateNative();
    if (!isCurrent()) return;
    if ((sweepMoved && rotation) || (!sweepMoved && navigated)) {
      try {
        // Rotate only at the reached panorama. Never let an anchor choose an
        // unverified camera position or initiate a second flight through mesh.
        await sdk.Camera?.lookAt?.(anchor, {
          moveToClosestSweep: false,
          ...(instant ? { transition: instant } : {}),
        });
      } catch {
        /* The sidebar remains a usable details view. */
      }
    }
  }
  if (openBillboard && isCurrent() && nativeTag && sdk.Tag?.open) {
    try {
      await sdk.Tag.open(id);
    } catch {
      /* Keep source information in sidebar. */
    }
  }
}
