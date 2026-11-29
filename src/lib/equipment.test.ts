import { describe, expect, it, vi } from "vitest";
import { emptyData } from "./data";
import {
  equipmentForSpace,
  equipmentLocation,
  equipmentSearchText,
  nativeTagCandidate,
  nativeEquipmentForModel,
  equipmentDescriptionFields,
  filterNativeEquipment,
  focusNativeEquipment,
  equipmentPositionChanged,
} from "./equipment";

describe("reviewed equipment", () => {
  it("identifies a saved location override without treating source precision or missing anchors as a moved tag", () => {
    const source = {
      id: "original",
      position_x: 1.123456789,
      position_y: 2,
      position_z: 3,
      source_metadata: { anchorPosition: { x: 1.123456789, y: 2, z: 3 } },
    };
    expect(equipmentPositionChanged(source)).toBe(false);
    expect(equipmentPositionChanged({ ...source, position_z: 4 })).toBe(true);
    expect(equipmentPositionChanged({ ...source, source_metadata: {} })).toBe(
      false,
    );
    expect(equipmentPositionChanged({ ...source, position_x: null })).toBe(
      false,
    );
  });
  const equipment = [
    {
      id: "public",
      space_id: "room",
      name: "Centrifuge",
      description: "Refrigerated unit",
      keywords: ["lab"],
      review_status: "Approved",
      public_published: true,
    },
    {
      id: "private",
      space_id: "room",
      name: "Freezer",
      review_status: "Approved",
      public_published: false,
    },
    {
      id: "pending",
      space_id: "room",
      name: "Unverified tag",
      review_status: "Pending",
      public_published: false,
    },
  ];

  it("keeps pending tags out and protects private approved equipment publicly", () => {
    const data = { ...emptyData, equipment };
    expect(equipmentForSpace(data, "room").map((item) => item.id)).toEqual([
      "public",
      "private",
    ]);
    expect(
      equipmentForSpace(data, "room", true).map((item) => item.id),
    ).toEqual(["public"]);
  });

  it("adds names, descriptions, and keywords to search text", () => {
    expect(equipmentSearchText(equipment.slice(0, 1))).toContain(
      "Centrifuge Refrigerated unit lab",
    );
  });

  it("keeps native tags pending and private until owner review", () => {
    expect(
      nativeTagCandidate({
        id: "tag-1",
        label: "Microscope",
        description: "Bench unit",
        anchorPosition: { x: 1, y: 2, z: 3 },
      }),
    ).toMatchObject({
      matterport_tag_id: "tag-1",
      name: "Microscope",
      review_status: "Pending",
      public_published: false,
      position_x: 1,
      position_y: 2,
      position_z: 3,
    });
  });

  it("retains original equipment metadata for owner storage without inventing missing coordinates", () => {
    const tag = {
      id: "native",
      label: "Instrument",
      stemVector: { x: 0, y: 1, z: 0 },
      attachments: ["attachment-id"],
      media: { type: "image", src: "https://example.test/image" },
    };
    const candidate = nativeTagCandidate(tag, "dAEG5d4UhFo");
    expect(candidate).toMatchObject({
      model_id: "dAEG5d4UhFo",
      matterport_tag_id: "native",
      position_x: null,
      stem_vector_x: 0,
      stem_vector_y: 1,
      stem_vector_z: 0,
      attachments: ["attachment-id"],
      media: tag.media,
      source_metadata: tag,
    });
  });

  it("preserves exact source names and descriptions, including whitespace", () => {
    const candidate = nativeTagCandidate({
      id: "original",
      label: "  Instrument name ",
      description: "Original description\n\n",
      mediaUrl: "https://equipment.test/photo",
    });
    expect(candidate.name).toBe("  Instrument name ");
    expect(candidate.description).toBe("Original description\n\n");
    expect(candidate.media).toEqual({ url: "https://equipment.test/photo" });
  });
});

describe("native equipment", () => {
  const scan = { id: "scan", model_id: "model" };
  const machine = nativeTagCandidate(
    {
      id: "machine",
      label: "Instrument A",
      keywords: ["equipment"],
      description: "Brand: Acme\nModel No: ABC-123",
      anchorPosition: { x: 1, y: 2, z: 3 },
    },
    "model",
  );
  it("classifies explicitly, scopes models, and deduplicates without assuming every tag is equipment", () => {
    const tags = [
      machine,
      machine,
      nativeTagCandidate({ id: "tour", label: "Tour" }, "model"),
      nativeTagCandidate(
        { id: "other", label: "Other", keywords: ["equipment"] },
        "other",
      ),
    ];
    expect(
      nativeEquipmentForModel(tags, scan, [], []).map((x) => x.id),
    ).toEqual(["machine"]);
    expect(filterNativeEquipment([machine], "instrument")).toHaveLength(1);
    const items = nativeEquipmentForModel(tags, scan, [], []);
    expect(filterNativeEquipment(items, "ABC-123 Acme")).toHaveLength(1);
    expect(filterNativeEquipment(items, "absent")).toHaveLength(0);
  });
  it("honors private review decisions and does not infer manufacturers", () => {
    const reviewed = [
      {
        id: "review",
        scan_id: "scan",
        matterport_tag_id: "machine",
        review_status: "Approved",
        public_published: false,
      },
    ];
    expect(
      nativeEquipmentForModel([machine], scan, reviewed, [], true),
    ).toHaveLength(0);
    expect(nativeEquipmentForModel([machine], scan, reviewed, [])).toHaveLength(
      1,
    );
    expect(equipmentDescriptionFields("Acme\nModel No: ABC-123")).toEqual({
      model: "ABC-123",
      manufacturer: "",
    });
  });

  it("lists stored equipment before the SDK connects, with explicit public approval", () => {
    const records = [
      {
        id: "pending",
        matterport_tag_id: "original",
        name: "Pending instrument",
        review_status: "Pending",
        visible: true,
      },
      {
        id: "rejected",
        matterport_tag_id: "rejected-tag",
        name: "Rejected instrument",
        review_status: "Rejected",
        visible: true,
      },
      {
        id: "public",
        matterport_tag_id: "connectlabs:public",
        name: "App instrument",
        review_status: "Approved",
        public_published: true,
        visible: true,
      },
      {
        id: "hidden",
        matterport_tag_id: "hidden-tag",
        name: "Hidden instrument",
        review_status: "Approved",
        public_published: true,
        visible: false,
      },
      {
        id: "private",
        matterport_tag_id: "private-tag",
        name: "Private instrument",
        review_status: "Approved",
        public_published: false,
        visible: true,
      },
    ].map((record) => ({
      ...record,
      scan_id: scan.id,
      model_id: scan.model_id,
    }));
    expect(nativeEquipmentForModel([], scan, records, [])).toHaveLength(5);
    expect(
      nativeEquipmentForModel([], scan, records, [], true).map((row) => row.id),
    ).toEqual(["public"]);
    expect(nativeEquipmentForModel([machine], scan, [], [], true)).toEqual([]);
  });

  it("merges saved edits over the native tag once, preserving provenance and database identity", () => {
    const source = {
      label: "Exact original label",
      enabled: true,
      color: { r: 0.1, g: 0.2, b: 0.3 },
    };
    const saved = {
      id: "database-uuid",
      scan_id: "scan",
      model_id: "model",
      matterport_tag_id: "machine",
      name: "Owner-edited name",
      description: "Owner-edited description",
      position_x: 123.456789,
      position_y: 2,
      position_z: -7,
      review_status: "Pending",
      visible: false,
      source_metadata: source,
      media: {
        connectlabs: {
          manufacturer: "Verified company",
          modelNumber: "Verified model",
        },
      },
    };
    const rows = nativeEquipmentForModel([machine, machine], scan, [saved], []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: saved.id,
      name: saved.name,
      description: saved.description,
      position_x: saved.position_x,
      matterport_tag_id: "machine",
      manufacturer: "Verified company",
      model: "Verified model",
      visible: false,
    });
    expect(rows[0].source_metadata).toBe(source);
    expect(machine.name).toBe("Instrument A");
    expect(
      nativeEquipmentForModel(
        [],
        { id: "another-scan", model_id: "model" },
        [saved],
        [],
      ),
    ).toEqual([]);
  });

  it("searches equipment names, descriptions, keywords and verified room numbers together", () => {
    const item = { ...machine, keywords: ["cold storage"], room_number: "L-7" };
    expect(filterNativeEquipment([item], "instrument cold L-7")).toHaveLength(
      1,
    );
    expect(
      filterNativeEquipment([item], "instrument unavailable"),
    ).toHaveLength(0);
  });
  it("uses the original tag navigation reference without moving to missing coordinates", async () => {
    const calls: string[] = [];
    const sdk = {
      Mattertag: {
        navigateToTag: async (id: string) => {
          calls.push(id);
        },
      },
      Camera: { TransitionType: { FADEOUT: "fadeout" } },
      Tag: {
        open: async (id: string) => {
          calls.push(id);
        },
      },
    };
    await focusNativeEquipment(sdk as never, machine);
    expect(calls).toEqual(["machine", "machine"]);
    await focusNativeEquipment(
      {
        Camera: {
          lookAt: () => {
            throw Error("must not move");
          },
        },
        Tag: { open: async () => {} },
      } as never,
      {
        id: "missing",
        matterport_tag_id: "missing",
        position_x: null,
        position_y: null,
        position_z: null,
      },
    );
  });

  it("keeps the native panorama fallback and only rotates when no saved sweep is available", async () => {
    const navigateToTag = vi.fn().mockResolvedValue(undefined);
    const lookAt = vi.fn().mockResolvedValue(undefined);
    const sdk = {
      Mattertag: { navigateToTag },
      Camera: { TransitionType: { FADEOUT: "fadeout" }, lookAt },
      Tag: { open: vi.fn().mockResolvedValue(undefined) },
    };
    await focusNativeEquipment(
      sdk as never,
      {
        ...machine,
        source_metadata: {},
        position_x: 12,
        position_y: 4,
        position_z: -8,
      },
      () => true,
      [],
      true,
    );
    expect(navigateToTag).toHaveBeenCalledWith("machine", "fadeout");
    expect(lookAt).toHaveBeenCalledWith(
      { x: 12, y: 4, z: -8 },
      { moveToClosestSweep: false },
    );
  });

  it("falls back to the nearest actual enabled sweep and uses the equipment anchor only as a look target", async () => {
    const moveTo = vi.fn().mockResolvedValue("near");
    const lookAt = vi.fn().mockResolvedValue(undefined);
    const navigateToTag = vi
      .fn()
      .mockRejectedValue(new Error("Read only native navigation"));
    const sdk = {
      Mattertag: { navigateToTag },
      Camera: { TransitionType: { FADEOUT: "fadeout" }, lookAt },
      Sweep: { moveTo },
      Tag: { open: vi.fn().mockResolvedValue(undefined) },
    };
    const sweeps = [
      { id: "disabled", enabled: false, position: { x: 1, y: 2, z: 3 } },
      { id: "far", enabled: true, position: { x: 20, y: 2, z: 3 } },
      { id: "near", enabled: true, position: { x: 1.5, y: 2, z: 3 } },
      { id: "invalid", enabled: true, position: { x: NaN, y: 2, z: 3 } },
    ];
    await focusNativeEquipment(
      sdk as never,
      machine,
      () => true,
      sweeps as never,
    );
    expect(moveTo).toHaveBeenCalledExactlyOnceWith("near", {
      transition: "fadeout",
      rotation: { x: 0, y: 90 },
    });
    expect(lookAt).toHaveBeenCalledExactlyOnceWith(
      { x: 1, y: 2, z: 3 },
      { moveToClosestSweep: false },
    );
  });

  it("does not navigate native tags for app-only or moved ConnectLabs markers", async () => {
    const navigateToTag = vi.fn();
    const open = vi.fn();
    const lookAt = vi.fn().mockResolvedValue(undefined);
    const sdk = {
      Mattertag: { navigateToTag },
      Camera: { lookAt },
      Tag: { open },
    };
    await focusNativeEquipment(sdk as never, {
      ...machine,
      matterport_tag_id: "connectlabs:uuid",
    });
    await focusNativeEquipment(sdk as never, { ...machine, position_x: 10 });
    expect(navigateToTag).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(lookAt).not.toHaveBeenCalled();
  });

  it("stops stale navigation before rotating or opening a tag, and leaves details usable on SDK failure", async () => {
    let active = true;
    const lookAt = vi.fn();
    const open = vi.fn();
    const sdk = {
      Mattertag: {
        navigateToTag: async () => {
          active = false;
        },
      },
      Camera: { TransitionType: { FADEOUT: "fadeout" }, lookAt },
      Tag: { open },
    };
    await focusNativeEquipment(sdk as never, machine, () => active);
    expect(open).not.toHaveBeenCalled();
    expect(lookAt).not.toHaveBeenCalled();
    await expect(
      focusNativeEquipment(
        {
          Camera: {
            lookAt: async () => {
              throw Error("Unavailable");
            },
          },
        } as never,
        { ...machine, matterport_tag_id: "connectlabs:new" },
      ),
    ).resolves.toBeUndefined();
  });
});

it("equipment location uses its explicit room association and leaves unknown rooms unassigned", () => {
  const data = {
    spaces: [
      { id: "lab", office_number: "L-3", name: "Lab Three", floor_id: "f7" },
    ],
    floors: [{ id: "f7", name: "Level 7" }],
  };
  expect(equipmentLocation({ id: "scope", space_id: "lab" }, data)).toBe(
    "L-3 · Lab Three · Level 7",
  );
  expect(
    equipmentLocation({ id: "scope", floor_id: "f7", position_x: 10 }, data),
  ).toBe("");
});
