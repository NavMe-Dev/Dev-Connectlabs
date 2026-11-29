import type { Data } from "./data";
import type { Row } from "./types";
import type { TourLanguage } from "./narrated-tour";
import { TOUR_LANGUAGES } from "./narrated-tour";
import { roomViewpoint } from "./room-navigation";
import { equipmentViewpoint } from "./equipment-viewpoint";
import { equipmentIsPublic } from "./equipment-publication";
import { resolveOccupancy } from "./occupancy";
import { orderedDraftTourStops } from "./draft-tour-content";
import {
  createCameraSequence,
  isCapturedSequenceViewpoint,
  isDraftCameraSequence,
  invalidateCameraCueTimings,
  type CameraSequencePoint,
  type DraftCameraSequence,
} from "./guided-camera-sequence";
import type {
  CapturedTourViewpoint,
  DraftStopEdit,
  GuidedTourDraft,
} from "./guided-tour-draft";

export const PRESENTATION_TYPES = [
  "room_360",
  "static_focus",
  "panoramic_reveal",
  "sequential_walkthrough",
  "multi_point_storytelling",
  "cinematic_combination",
  "equipment_showcase",
  "custom_sequence",
] as const;
export type PresentationType = (typeof PRESENTATION_TYPES)[number];
export const TOUR_PRESENTATIONS: readonly {
  id: PresentationType;
  title: string;
  description: string;
  viewpoints: string;
  useCases: string;
}[] = [
  {
    id: "room_360",
    title: "360-Degree Room Showcase",
    description: "One slow, continuous turn, then hold for narration.",
    viewpoints: "1 or more views",
    useCases: "Labs, offices, conference rooms",
  },
  {
    id: "static_focus",
    title: "Static Focus",
    description: "Hold the saved view while narration plays.",
    viewpoints: "1 view",
    useCases: "Paintings, signage, individual equipment",
  },
  {
    id: "panoramic_reveal",
    title: "Panoramic Reveal",
    description: "A controlled partial turn followed by a hold.",
    viewpoints: "1 view",
    useCases: "Reception, entrances, architecture",
  },
  {
    id: "sequential_walkthrough",
    title: "Sequential Walkthrough",
    description: "Follow ordered scan points with optional turns.",
    viewpoints: "2 or more scan points",
    useCases: "Corridors, large shared spaces",
  },
  {
    id: "multi_point_storytelling",
    title: "Multi-Point Storytelling",
    description: "Focus on each subject in order, with narration cues.",
    viewpoints: "2 or more views; the same panorama is allowed",
    useCases: "Murals, artwork collections",
  },
  {
    id: "cinematic_combination",
    title: "Cinematic Combination",
    description: "Combine travel, independent turns, framing and holds.",
    viewpoints: "1 or more views",
    useCases: "Large labs, cafes, reception",
  },
  {
    id: "equipment_showcase",
    title: "Equipment Showcase",
    description:
      "Visit saved equipment views and focus without automatic rotation.",
    viewpoints: "1 or more equipment views",
    useCases: "One item or an equipment collection",
  },
  {
    id: "custom_sequence",
    title: "Custom Sequence",
    description: "Build and preview individual camera actions.",
    viewpoints: "1 or more views",
    useCases: "Advanced camera control",
  },
];

export type TourLocationSourceType =
  "existing_space" | "existing_equipment" | "custom_poi";
export type TourLocationReference = {
  type: TourLocationSourceType;
  id: string;
  fingerprint: string;
  equipmentIds?: string[];
};
export type TourPointOfInterest = {
  id: string;
  title: string;
  category: string;
  description: string;
  buildingId: string;
  scanId: string;
  modelId: string;
  floorId: string;
  viewpoints: CameraSequencePoint[];
  scripts?: Partial<Record<TourLanguage, string>>;
};
export type TourLocationChoice = {
  key: string;
  type: TourLocationSourceType;
  id: string;
  title: string;
  description: string;
  category: string;
  buildingId: string;
  buildingName: string;
  floorId: string;
  floorName: string;
  roomNumber?: string;
  roomType?: string;
  occupancy?: string;
  equipmentIds?: string[];
  viewpoint?: CapturedTourViewpoint;
  points?: CameraSequencePoint[];
  scripts?: Partial<Record<TourLanguage, string>>;
  fingerprint: string;
  warning?: string;
};
export type CreateLocationStopInput = {
  choice?: TourLocationChoice;
  poi?: {
    id?: string;
    title: string;
    category: string;
    description: string;
    floorId: string;
  };
  presentation: PresentationType;
  title?: string;
  scripts?: Partial<Record<TourLanguage, string>>;
  reviewed?: boolean;
  equipmentChoices?: TourLocationChoice[];
  id?: string;
  presentationOptions?: {
    direction?: 1 | -1;
    rotationSpeed?: number;
    angle?: number;
    rotationDurationMs?: number;
    holdMs?: number;
  };
};

/** One draft track in viewing order, using only the selected approved records. */
export function equipmentShowcaseNarration(
  items: readonly Pick<TourLocationChoice, "title" | "description">[],
): string {
  return items
    .map((item) =>
      [item.title.trim(), item.description.trim()].filter(Boolean).join("\n"),
    )
    .join("\n\n");
}

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, max = 500) =>
  typeof value === "string" && value.length > 0 && value.length <= max;
export const isPresentationType = (value: unknown): value is PresentationType =>
  PRESENTATION_TYPES.includes(value as PresentationType);
export function isTourLocationReference(
  value: unknown,
): value is TourLocationReference {
  return (
    record(value) &&
    ["existing_space", "existing_equipment", "custom_poi"].includes(
      String(value.type),
    ) &&
    text(value.id) &&
    text(value.fingerprint, 100_000) &&
    (value.equipmentIds === undefined ||
      (value.type === "existing_equipment" &&
        Array.isArray(value.equipmentIds) &&
        value.equipmentIds.length > 1 &&
        value.equipmentIds.length <= 32 &&
        value.equipmentIds.every((id) => text(id)) &&
        new Set(value.equipmentIds).size === value.equipmentIds.length &&
        value.equipmentIds.includes(value.id)))
  );
}
export function isTourPointOfInterest(
  value: unknown,
): value is TourPointOfInterest {
  if (
    !record(value) ||
    ![
      "id",
      "title",
      "category",
      "buildingId",
      "scanId",
      "modelId",
      "floorId",
    ].every((key) => text(value[key])) ||
    typeof value.description !== "string" ||
    value.description.length > 20_000 ||
    !Array.isArray(value.viewpoints) ||
    value.viewpoints.length > 32
  )
    return false;
  const sequence = createCameraSequence();
  sequence.points = value.viewpoints as CameraSequencePoint[];
  sequence.maxPoints = 32;
  return (
    isDraftCameraSequence(sequence) &&
    (value.scripts === undefined ||
      (record(value.scripts) &&
        Object.entries(value.scripts).every(
          ([code, script]) =>
            TOUR_LANGUAGES.some((language) => language === code) &&
            typeof script === "string",
        )))
  );
}
function publishedFloors(data: Data, scan: Row) {
  return data.floors.filter(
    (floor) =>
      floor.building_id === scan.building_id &&
      floor.public_published === true &&
      data.scan_floors.some(
        (link) =>
          link.scan_id === scan.id &&
          link.floor_id === floor.id &&
          (!link.building_id || link.building_id === scan.building_id),
      ),
  );
}
function capturedRoomView(
  scan: Row,
  floorId: string,
  saved?: Row,
): CapturedTourViewpoint | undefined {
  if (!saved) return undefined;
  const view = {
    buildingId: String(scan.building_id),
    scanId: scan.id,
    modelId: String(scan.model_id),
    floorId,
    sweepId: String(saved.sweep_id),
    rotationX: Number(saved.rotation_x),
    rotationY: Number(saved.rotation_y),
    positionX: Number(saved.position_x),
    positionY: Number(saved.position_y),
    positionZ: Number(saved.position_z),
  };
  return isCapturedSequenceViewpoint(view) ? view : undefined;
}
function poiChoice(
  poi: TourPointOfInterest,
  buildingName: string,
  floorName: string,
): TourLocationChoice {
  return {
    key: `custom_poi:${poi.id}`,
    type: "custom_poi",
    id: poi.id,
    title: poi.title,
    description: poi.description,
    category: poi.category,
    buildingId: poi.buildingId,
    buildingName,
    floorId: poi.floorId,
    floorName,
    points: structuredClone(poi.viewpoints),
    scripts: structuredClone(poi.scripts),
    viewpoint: poi.viewpoints[0]?.viewpoint,
    fingerprint: JSON.stringify([
      poi.id,
      poi.title,
      poi.category,
      poi.description,
      poi.floorId,
      poi.modelId,
      poi.scanId,
      poi.viewpoints.map((point) => {
        const {
          thumbnailDataUrl: _thumbnail,
          capturedAt: _capturedAt,
          ...viewpoint
        } = point.viewpoint;
        return { ...point, viewpoint };
      }),
    ]),
    warning: poi.viewpoints.length
      ? undefined
      : "Capture and review a view of this Point of Interest.",
  };
}

// This pure module is also used by Node-side imports and draft QA. Keep the
// small inventory grouping labels independent of the browser i18n runtime.
function catalogCategory(room: Row) {
  const category = String(room.category || "").trim();
  if (
    /^lab$/i.test(category) ||
    (!category && /laborator|lab/i.test(String(room.type)))
  )
    return "Labs";
  if (
    /^office$/i.test(category) ||
    (!category && /office/i.test(String(room.type)))
  )
    return "Offices";
  if (/^equipment$/i.test(category)) return "Equipment spaces";
  if (/^(common|amenities)$/i.test(category)) return "Amenities";
  if (/^shared work\s?space$/i.test(category)) return "Shared spaces";
  return category || String(room.type || "Shared spaces");
}

/** Uses only the already loaded inventory. No inventory records or markers are created. */
export function listTourLocationChoices(
  data: Data,
  scan: Row,
  pois: Record<string, TourPointOfInterest> = {},
): TourLocationChoice[] {
  const building = data.buildings.find(
    (row) => row.id === scan.building_id && row.public_published === true,
  );
  if (
    !building ||
    !scan.id ||
    !scan.model_id ||
    scan.public_published === false ||
    !data.scans.some(
      (row) =>
        row.id === scan.id &&
        row.building_id === scan.building_id &&
        row.model_id === scan.model_id,
    )
  )
    return [];
  const floors = publishedFloors(data, scan);
  const floorIds = new Set(floors.map((floor) => floor.id));
  const rooms = data.spaces.filter(
    (room) =>
      room.building_id === building.id &&
      floorIds.has(String(room.floor_id)) &&
      room.public_published === true &&
      !room.archived_at,
  );
  const base = (floorId: string) => ({
    buildingId: building.id,
    buildingName: String(building.name || "Building"),
    floorId,
    floorName: String(
      floors.find((floor) => floor.id === floorId)?.name || "Floor",
    ),
  });
  const equipment = data.equipment.filter(
    (item) =>
      item.scan_id === scan.id &&
      item.model_id === scan.model_id &&
      item.building_id === building.id &&
      floorIds.has(String(item.floor_id)) &&
      equipmentIsPublic(data, item),
  );
  const choices: TourLocationChoice[] = rooms.map((room) => {
    const saved = roomViewpoint(data, scan, room.id);
    const viewpoint = capturedRoomView(scan, String(room.floor_id), saved);
    const number = String(room.office_number || "");
    // The admin inventory can contain private labels and descriptions. Reuse
    // only explicitly public text when constructing a tour's draft content.
    const approvedName = String(
      room.published_name || (room.public_name === true ? room.name : "") || "",
    );
    const title =
      [number, approvedName]
        .filter(
          (value, index, values) => value && values.indexOf(value) === index,
        )
        .join(" · ") ||
      number ||
      "Space";
    const description =
      room.public_description === true ? String(room.description || "") : "";
    const published =
      room.published_status ??
      (room.public_occupancy === true
        ? resolveOccupancy(room, data.occupancies, data.companies).status
        : undefined);
    return {
      ...base(String(room.floor_id)),
      key: `existing_space:${room.id}`,
      type: "existing_space",
      id: room.id,
      title,
      description,
      category: catalogCategory(room),
      roomNumber: number,
      roomType: String(room.type || "Space"),
      occupancy: typeof published === "string" ? published : undefined,
      equipmentIds: equipment
        .filter((item) => item.space_id === room.id)
        .map((item) => item.id),
      viewpoint,
      fingerprint: JSON.stringify([
        room.id,
        room.floor_id,
        scan.id,
        scan.model_id,
        saved?.id,
        viewpoint,
        title,
        description,
      ]),
      warning: viewpoint
        ? "Confirm this saved view shows the intended subject; a doorway may need an interior tour view."
        : "No suitable saved viewpoint. Capture a tour-specific view.",
    };
  });
  for (const item of equipment) {
    const authored = equipmentViewpoint(item);
    // Equipment marker XYZ is a label anchor, never a camera position. Recover
    // XYZ only from a genuine saved camera pose at the exact approved sweep.
    const anchor =
      authored &&
      rooms.flatMap((room) => {
        const view = roomViewpoint(data, scan, room.id);
        return view &&
          room.floor_id === item.floor_id &&
          view.sweep_id === authored.sweep_id
          ? [view]
          : [];
      })[0];
    const viewpoint: CapturedTourViewpoint | undefined = authored
      ? anchor
        ? capturedRoomView(scan, String(item.floor_id), {
            ...anchor,
            rotation_x: authored.rotation_x,
            rotation_y: authored.rotation_y,
          })
        : {
            buildingId: building.id,
            scanId: scan.id,
            modelId: String(scan.model_id),
            floorId: String(item.floor_id),
            sweepId: authored.sweep_id,
            rotationX: authored.rotation_x,
            rotationY: authored.rotation_y,
            positionSource: "approved-equipment",
            sourceEquipmentId: item.id,
          }
      : undefined;
    const description = String(item.description || "");
    choices.push({
      ...base(String(item.floor_id)),
      key: `existing_equipment:${item.id}`,
      type: "existing_equipment",
      id: item.id,
      title: String(item.name || "Equipment"),
      description,
      category: "Equipment",
      equipmentIds: [item.id],
      roomNumber: String(
        rooms.find((room) => room.id === item.space_id)?.office_number || "",
      ),
      viewpoint,
      fingerprint: JSON.stringify([
        item.id,
        item.space_id,
        item.floor_id,
        item.scan_id,
        item.model_id,
        authored,
        viewpoint,
        item.name,
        description,
      ]),
      warning: viewpoint
        ? "Confirm the approved equipment view shows the intended item."
        : "The marker is not a camera view. Capture a tour-specific equipment view.",
    });
  }
  for (const poi of Object.values(record(pois) ? pois : {}))
    if (
      isTourPointOfInterest(poi) &&
      poi.buildingId === building.id &&
      poi.scanId === scan.id &&
      poi.modelId === scan.model_id &&
      floorIds.has(poi.floorId)
    )
      choices.push(
        poiChoice(
          poi,
          String(building.name || "Building"),
          base(poi.floorId).floorName,
        ),
      );
  return choices.sort(
    (a, b) =>
      a.floorName.localeCompare(b.floorName, "en", { numeric: true }) ||
      a.category.localeCompare(b.category) ||
      a.title.localeCompare(b.title, "en", { numeric: true }),
  );
}

export function recommendTourPresentation(
  value: TourLocationChoice | string,
): PresentationType {
  const category =
    typeof value === "string"
      ? value
      : `${value.category} ${value.roomType || ""} ${value.type === "custom_poi" ? value.title : ""}`;
  if (typeof value !== "string" && value.type === "existing_equipment")
    return "equipment_showcase";
  // Existing spaces start with one continuous turn around their saved room
  // viewpoint. Administrators can still choose a different presentation.
  if (typeof value !== "string" && value.type === "existing_space")
    return "room_360";
  if (/large.*lab|cafe|café|shared workspace|shared work space/i.test(category))
    return "cinematic_combination";
  if (/mural|artwork collection|art collection/i.test(category))
    return "multi_point_storytelling";
  if (/corridor|entrance/i.test(category)) return "sequential_walkthrough";
  if (/reception|architectur/i.test(category)) return "panoramic_reveal";
  if (/painting|signage|branding|artwork/i.test(category))
    return "static_focus";
  if (/equipment/i.test(category)) return "equipment_showcase";
  if (/office|lab|conference|meeting/i.test(category)) return "room_360";
  return "static_focus";
}

export function presentationCameraSequence(
  presentation: PresentationType,
  points: CameraSequencePoint[],
  reviewed: boolean,
  options: CreateLocationStopInput["presentationOptions"] = {},
): DraftCameraSequence {
  const sequence = createCameraSequence();
  sequence.subjectCueTimingsRequired = [
    "multi_point_storytelling",
    "equipment_showcase",
  ].includes(presentation);
  sequence.maxPoints = 32;
  sequence.movementType = (
    {
      room_360: points.length > 1 ? "cinematic" : "panorama",
      static_focus: "static",
      panoramic_reveal: "panorama",
      sequential_walkthrough: "walkthrough",
      multi_point_storytelling: "showcase",
      cinematic_combination: "cinematic",
      equipment_showcase: "cinematic",
      custom_sequence: "custom",
    } as const
  )[presentation];
  sequence.points = points.map((point, index) => ({
    ...structuredClone(point),
    reviewed: reviewed && point.reviewed,
    holdMs: options.holdMs ?? point.holdMs,
    transition: point.transition || "smooth",
    rotation:
      presentation === "room_360"
        ? {
            enabled: true,
            angle: 360,
            direction: options.direction ?? 1,
            durationMs: 0,
            speed: options.rotationSpeed ?? 6,
          }
        : presentation === "panoramic_reveal"
          ? {
              enabled: true,
              angle: options.angle ?? 110,
              direction: options.direction ?? 1,
              durationMs: options.rotationDurationMs ?? 12000,
              speed: 8,
            }
          : [
                "static_focus",
                "multi_point_storytelling",
                "equipment_showcase",
              ].includes(presentation)
            ? undefined
            : point.rotation,
    name: point.name || `View ${index + 1}`,
    ...(sequence.subjectCueTimingsRequired && index > 0 && !point.cueTimings
      ? { cueTimings: {} }
      : {}),
  }));
  sequence.reviewed =
    reviewed &&
    sequence.points.length > 0 &&
    sequence.points.every((point) => point.reviewed);
  if (presentation === "custom_sequence")
    sequence.actions = sequence.points.flatMap((point) => [
      {
        id: `${point.id}:navigate`,
        type: "navigate" as const,
        pointId: point.id,
        transition: point.transition,
      },
      ...(point.holdMs
        ? [
            {
              id: `${point.id}:hold`,
              type: "hold" as const,
              pointId: point.id,
              durationMs: point.holdMs,
            },
          ]
        : []),
    ]);
  return sequence;
}

/** Keep the friendly style label aligned with the camera plan actually used. */
export function presentationForCameraSequence(
  sequence: DraftCameraSequence,
  previousType?: PresentationType,
): PresentationType {
  if (!isDraftCameraSequence(sequence))
    return previousType || "custom_sequence";
  const noAutomaticTurns = sequence.points.every(
    (point) => !point.rotation?.enabled,
  );
  const allFullTurns =
    sequence.points.length > 0 &&
    sequence.points.every(
      (point) => point.rotation?.enabled && point.rotation.angle === 360,
    );
  switch (sequence.movementType) {
    case "static":
      return "static_focus";
    case "panorama":
      return sequence.points[0]?.rotation?.enabled &&
        sequence.points[0].rotation.angle === 360
        ? "room_360"
        : "panoramic_reveal";
    case "walkthrough":
      return "sequential_walkthrough";
    case "showcase":
      return previousType === "equipment_showcase" && noAutomaticTurns
        ? "equipment_showcase"
        : "multi_point_storytelling";
    case "cinematic":
      return previousType === "equipment_showcase" && noAutomaticTurns
        ? "equipment_showcase"
        : previousType === "room_360" && allFullTurns
          ? "room_360"
          : "cinematic_combination";
    case "custom":
      return "custom_sequence";
  }
}

export function resolveTourLocation(
  data: Data,
  scan: Row,
  reference: unknown,
  pois: Record<string, TourPointOfInterest> = {},
): { choice?: TourLocationChoice; error?: string } {
  if (!isTourLocationReference(reference))
    return {
      error:
        "This location reference is incomplete or damaged. Select its source again.",
    };
  const catalog = listTourLocationChoices(data, scan, pois);
  const choice = catalog.find(
    (item) => item.type === reference.type && item.id === reference.id,
  );
  if (!choice)
    return {
      error:
        "This source is missing, unpublished, or outside the current model. Select a published source and review it again.",
    };
  if (
    reference.equipmentIds?.some(
      (id) =>
        !catalog.some(
          (item) => item.type === "existing_equipment" && item.id === id,
        ),
    )
  )
    return {
      error:
        "An equipment item is missing or unpublished. Review this showcase.",
    };
  const fingerprint = reference.equipmentIds?.length
    ? JSON.stringify(
        reference.equipmentIds.map(
          (id) =>
            catalog.find(
              (item) => item.type === "existing_equipment" && item.id === id,
            )?.fingerprint,
        ),
      )
    : choice.fingerprint;
  if (fingerprint !== reference.fingerprint)
    return {
      choice,
      error:
        "The source viewpoint or approved information changed. Review this stop again before playback.",
    };
  return { choice };
}

export function createLocationStopDraft(
  draft: GuidedTourDraft,
  data: Data,
  scan: Row,
  input: CreateLocationStopInput,
): { draft: GuidedTourDraft; stopId: string } {
  if (draft.tourState)
    throw new Error("Restore or create the tour before adding locations.");
  if (!isPresentationType(input.presentation))
    throw new Error("Choose a presentation style.");
  let pointsOfInterest = { ...draft.pointsOfInterest };
  let choice = input.choice;
  if (choice?.type === "custom_poi" && !pointsOfInterest[choice.id]) {
    const imported: TourPointOfInterest = {
      id: choice.id,
      title: choice.title,
      category: choice.category,
      description: choice.description,
      buildingId: choice.buildingId,
      scanId: scan.id,
      modelId: String(scan.model_id),
      floorId: choice.floorId,
      viewpoints: structuredClone(choice.points || []),
      scripts: structuredClone(choice.scripts),
    };
    if (isTourPointOfInterest(imported)) pointsOfInterest[choice.id] = imported;
  }
  if (input.poi) {
    const floor = publishedFloors(data, scan).find(
      (row) => row.id === input.poi!.floorId,
    );
    if (!floor || !input.poi.title.trim() || !input.poi.category.trim())
      throw new Error(
        "Name this Point of Interest and choose a published floor.",
      );
    const poiId = input.poi.id || `poi:${crypto.randomUUID()}`;
    const existing = pointsOfInterest[poiId];
    const poi: TourPointOfInterest = {
      id: poiId,
      title: input.poi.title.trim(),
      category: input.poi.category.trim(),
      description: input.poi.description.trim(),
      buildingId: String(scan.building_id),
      scanId: scan.id,
      modelId: String(scan.model_id),
      floorId: floor.id,
      viewpoints: existing?.viewpoints || [],
      scripts: existing?.scripts,
    };
    pointsOfInterest[poiId] = poi;
    choice = poiChoice(
      poi,
      String(
        data.buildings.find((row) => row.id === scan.building_id)?.name ||
          "Building",
      ),
      String(floor.name || "Floor"),
    );
  }
  if (!choice) throw new Error("Select a location source.");
  const catalog = listTourLocationChoices(data, scan, pointsOfInterest);
  const selected = catalog.find((item) => item.key === choice!.key);
  if (!selected)
    throw new Error(
      "This location is no longer published or belongs to another model.",
    );
  choice = selected;
  const equipmentChoices = input.equipmentChoices?.length
    ? input.equipmentChoices.map((item) =>
        catalog.find(
          (candidate) =>
            candidate.key === item.key &&
            candidate.type === "existing_equipment",
        ),
      )
    : undefined;
  if (
    equipmentChoices?.some((item) => !item) ||
    (equipmentChoices?.length && choice.type !== "existing_equipment")
  )
    throw new Error("Choose published equipment from the current model.");
  const equipment = equipmentChoices?.filter(
    (item): item is TourLocationChoice => Boolean(item),
  );
  if (equipment && equipment.length > 32)
    throw new Error("Use at most 32 equipment views in a storytelling stop.");
  const equipmentIds =
    equipment && equipment.length > 1
      ? [...new Set(equipment.map((item) => item.id))]
      : undefined;
  if (equipmentIds && !equipmentIds.includes(choice.id))
    throw new Error("Include the selected equipment item in this showcase.");
  const source: TourLocationReference = {
    type: choice.type,
    id: choice.id,
    fingerprint: equipmentIds?.length
      ? JSON.stringify(
          equipmentIds.map(
            (id) =>
              catalog.find(
                (item) => item.type === "existing_equipment" && item.id === id,
              )!.fingerprint,
          ),
        )
      : choice.fingerprint,
    ...(equipmentIds ? { equipmentIds } : {}),
  };
  const active = orderedDraftTourStops(draft);
  // Repeated bulk selections are idempotent; deleted records stay deleted.
  const same = active.find((stop) => {
    const source = draft.stops[stop.id]?.locationSource;
    return (
      source?.type === choice!.type &&
      source.id === choice!.id &&
      JSON.stringify(source.equipmentIds || []) ===
        JSON.stringify(equipmentIds || [])
    );
  });
  if (!input.id && same) return { draft, stopId: same.id };
  const stopId = input.id || `custom:${crypto.randomUUID()}`;
  if (input.id && !active.some((stop) => stop.id === input.id))
    throw new Error("This stop is no longer active.");
  const previous = draft.stops[stopId];
  const sameSource =
    previous?.locationSource?.type === source.type &&
    previous.locationSource.id === source.id &&
    JSON.stringify(previous.locationSource.equipmentIds || []) ===
      JSON.stringify(source.equipmentIds || []);
  const sameStyle = previous?.presentationType === input.presentation;
  const reviewed = input.reviewed === true;
  const points =
    sameSource && previous?.cameraSequence
      ? structuredClone(previous.cameraSequence.points)
      : equipment?.length
        ? equipment.flatMap((item) =>
            item.viewpoint
              ? [
                  {
                    id: `equipment:${item.id}`,
                    name: item.title,
                    viewpoint: item.viewpoint,
                    reviewed,
                    holdMs: 1500,
                    transition: "smooth" as const,
                  },
                ]
              : [],
          )
        : choice.points?.length
          ? structuredClone(choice.points)
          : choice.viewpoint
            ? [
                {
                  id: "primary",
                  name: choice.title,
                  viewpoint: choice.viewpoint,
                  reviewed,
                  holdMs: 0,
                  transition: "smooth" as const,
                },
              ]
            : [];
  if (sameSource && previous?.viewpoint && !points.length)
    points.push({
      id: "primary",
      name: choice.title,
      viewpoint: previous.viewpoint,
      reviewed,
      holdMs: 0,
      transition: "smooth",
    });
  if (reviewed) for (const point of points) point.reviewed = true;
  const optionsChanged =
    input.presentationOptions &&
    Object.keys(input.presentationOptions).length > 0;
  let cameraSequence =
    sameSource && sameStyle && previous?.cameraSequence && !optionsChanged
      ? {
          ...structuredClone(previous.cameraSequence),
          reviewed: reviewed && previous.cameraSequence.points.length > 0,
          points: points.map((point) => ({ ...point, reviewed })),
        }
      : presentationCameraSequence(
          input.presentation,
          points,
          reviewed,
          input.presentationOptions,
        );
  // A multi-item showcase must not silently skip an item without a real view.
  if (equipment?.some((item) => !item.viewpoint) && !sameSource)
    cameraSequence = { ...cameraSequence, reviewed: false };
  const title = input.title?.trim() || choice.title;
  const scripts = Object.fromEntries(
    TOUR_LANGUAGES.map((language) => [
      language,
      input.scripts?.[language] ??
        (sameSource ? previous?.scripts?.[language] : undefined) ??
        (choice.type === "custom_poi"
          ? pointsOfInterest[choice.id]?.scripts?.[language]
          : undefined) ??
        (language === "en-US"
          ? equipment && equipment.length > 1
            ? equipmentShowcaseNarration(equipment)
            : choice.description
          : ""),
    ]),
  ) as Record<TourLanguage, string>;
  const edit: DraftStopEdit = {
    ...(sameSource ? previous : {}),
    locationSource: source,
    presentationType: input.presentation,
    roomId: choice.type === "existing_space" ? choice.id : undefined,
    viewpoint: sameSource ? previous?.viewpoint : undefined,
    locationReviewed: reviewed,
    titles: { ...previous?.titles, "en-US": title },
    scripts,
    cameraSequence,
  };
  const changedLanguages = TOUR_LANGUAGES.filter(
    (language) =>
      previous?.scripts?.[language] !== undefined &&
      previous.scripts[language] !== scripts[language],
  );
  if (changedLanguages.length) {
    edit.audio = { ...edit.audio };
    for (const language of changedLanguages) delete edit.audio[language];
    for (const language of changedLanguages)
      cameraSequence = invalidateCameraCueTimings(cameraSequence, language);
    edit.cameraSequence = cameraSequence;
  }
  const next: GuidedTourDraft = {
    ...draft,
    pointsOfInterest,
    order: input.id
      ? [...draft.order]
      : [
          ...new Set([
            ...draft.order,
            ...active.map((stop) => stop.id),
            stopId,
          ]),
        ],
    locationStopIds: [...new Set([...(draft.locationStopIds || []), stopId])],
    customStops: {
      ...draft.customStops,
      [stopId]: { id: stopId, title, scripts },
    },
    stops: { ...draft.stops, [stopId]: edit },
  };
  return { draft: next, stopId };
}

const poiKey = (userId: string, buildingId: string, modelId: string) =>
  `connectlabs:tour-poi-library:${userId}:${buildingId}:${modelId}`;
export function readTourPoiLibrary(
  userId: string,
  buildingId: string,
  modelId: string,
): Record<string, TourPointOfInterest> {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(poiKey(userId, buildingId, modelId)) || "{}",
    );
    if (!record(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        ([id, item]) =>
          isTourPointOfInterest(item) &&
          item.id === id &&
          item.buildingId === buildingId &&
          item.modelId === modelId,
      ),
    ) as Record<string, TourPointOfInterest>;
  } catch {
    return {};
  }
}
export function writeTourPoiLibrary(
  userId: string,
  buildingId: string,
  modelId: string,
  pois: Record<string, TourPointOfInterest>,
) {
  const next = { ...readTourPoiLibrary(userId, buildingId, modelId), ...pois };
  if (
    Object.entries(next).some(
      ([id, poi]) =>
        !isTourPointOfInterest(poi) ||
        poi.id !== id ||
        poi.buildingId !== buildingId ||
        poi.modelId !== modelId,
    )
  )
    throw new Error(
      "A Point of Interest belongs to another model or is damaged.",
    );
  localStorage.setItem(
    poiKey(userId, buildingId, modelId),
    JSON.stringify(next),
  );
}

/** Update only the POI explicitly captured/edited by this stop, never inventory. */
export function syncDraftPointOfInterest(
  draft: GuidedTourDraft,
  stopId: string,
): GuidedTourDraft {
  const edit = draft.stops[stopId];
  if (edit?.locationSource?.type !== "custom_poi") return draft;
  const poi = draft.pointsOfInterest?.[edit.locationSource.id];
  if (!isTourPointOfInterest(poi)) return draft;
  const views = edit.cameraSequence?.points.length
    ? edit.cameraSequence.points
    : edit.viewpoint
      ? [
          {
            id: "primary",
            name: poi.title,
            viewpoint: edit.viewpoint,
            reviewed: edit.locationReviewed === true,
            holdMs: 0,
            transition: "smooth" as const,
          },
        ]
      : poi.viewpoints;
  const nextPoi = {
    ...poi,
    viewpoints: structuredClone(views),
    scripts: { ...poi.scripts, ...edit.scripts },
  };
  const choice = poiChoice(nextPoi, "", "");
  return {
    ...draft,
    pointsOfInterest: { ...draft.pointsOfInterest, [poi.id]: nextPoi },
    stops: {
      ...draft.stops,
      [stopId]: {
        ...edit,
        locationSource: {
          ...edit.locationSource,
          fingerprint: choice.fingerprint,
        },
      },
    },
  };
}

export function tourLocationMetadataError(edit: DraftStopEdit) {
  if (!record(edit)) return "This stop is incomplete or damaged.";
  if (
    edit.locationSource !== undefined &&
    !isTourLocationReference(edit.locationSource)
  )
    return "This location reference is incomplete or damaged. Select its source again.";
  if (
    edit.presentationType !== undefined &&
    !isPresentationType(edit.presentationType)
  )
    return "This presentation style is incomplete or damaged. Select a style again.";
  return "";
}

export function approvedEquipmentViewError(
  data: Data,
  scan: Row,
  views: CapturedTourViewpoint[],
) {
  const sourced = views.filter(
    (view) => view.positionSource === "approved-equipment",
  );
  if (!sourced.length) return "";
  const catalog = listTourLocationChoices(data, scan);
  for (const view of sourced) {
    const actual = catalog.find(
      (choice) =>
        choice.type === "existing_equipment" &&
        choice.id === view.sourceEquipmentId,
    )?.viewpoint;
    if (
      !actual ||
      actual.buildingId !== view.buildingId ||
      actual.scanId !== view.scanId ||
      actual.modelId !== view.modelId ||
      actual.floorId !== view.floorId ||
      actual.sweepId !== view.sweepId ||
      actual.rotationX !== view.rotationX ||
      actual.rotationY !== view.rotationY
    )
      return "An approved equipment viewpoint changed or is unavailable. Review and select the equipment view again, or capture a tour-specific view.";
  }
  return "";
}

/** Internal raw library key is exposed for the draft writer's rollback transaction. */
export const tourPoiLibraryStorageKey = poiKey;
