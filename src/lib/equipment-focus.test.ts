import { expect, it, vi } from "vitest";
import type { MpSdk } from "@matterport/sdk";
import {
  equipmentFocusPoseReady,
  focusNativeEquipment,
  nearestEquipmentSweep,
} from "./equipment";

const target = {
  id: "equipment",
  position_x: 40,
  position_y: 5,
  position_z: 60,
};
const sweep = {
  id: "target-sweep",
  sid: "target-sweep",
  enabled: true,
  position: { x: 40, y: 5, z: 62 },
} as MpSdk.Sweep.ObservableSweepData;
const pose = {
  mode: "mode.inside",
  sweep: sweep.id,
  position: sweep.position,
  rotation: { x: 0, y: 0 },
  projection: new Float32Array(16),
} as MpSdk.Camera.Pose;

it("uses the same nearest enabled saved-anchor sweep for navigation and arrival confirmation", () => {
  const disabled = {
    ...sweep,
    id: "disabled",
    enabled: false,
    position: { x: 40, y: 5, z: 60 },
  };
  const distant = { ...sweep, id: "distant", position: { x: 4, y: 5, z: 6 } };
  expect(nearestEquipmentSweep(target, [distant, disabled, sweep])?.id).toBe(
    "target-sweep",
  );
  expect(
    nearestEquipmentSweep({ id: "equipment", position_x: null }, [sweep]),
  ).toBeUndefined();
});

it("rejects early-resolved motion until the observed sweep, camera position and equipment-facing heading settle", () => {
  expect(
    equipmentFocusPoseReady(
      target,
      { ...pose, sweep: "old" },
      { ...sweep, id: "old", sid: "old" },
      sweep,
    ),
  ).toBe(false);
  expect(
    equipmentFocusPoseReady(
      target,
      { ...pose, position: { x: 4, y: 5, z: 6 } },
      sweep,
      sweep,
    ),
  ).toBe(false);
  expect(
    equipmentFocusPoseReady(
      target,
      { ...pose, rotation: { x: 0, y: 30 } },
      sweep,
      sweep,
    ),
  ).toBe(false);
  expect(equipmentFocusPoseReady(target, pose, sweep, sweep)).toBe(true);
});

it("allows an exact saved-anchor camera position without inventing a viewing direction", () => {
  const coincident = { ...sweep, position: { x: 40, y: 5, z: 60 } };
  expect(
    equipmentFocusPoseReady(
      target,
      { ...pose, position: coincident.position, rotation: { x: 50, y: 90 } },
      coincident,
      coincident,
    ),
  ).toBe(true);
  expect(
    equipmentFocusPoseReady(
      target,
      { ...pose, mode: "mode.dollhouse" } as MpSdk.Camera.Pose,
      sweep,
      sweep,
    ),
  ).toBe(false);
});

it("confirms the real published Bambu viewpoint while rejecting a new current sweep with an old camera pose", () => {
  const bambu = {
    id: "bambu",
    position_x: -8.984364,
    position_y: 1.262167,
    position_z: 3.711715,
  };
  const expected = {
    ...sweep,
    id: "m5arr",
    sid: "m5arr",
    position: { x: -9.881253, y: 1.083579, z: 4.595497 },
  };
  const observed = {
    ...pose,
    sweep: "m5arr",
    position: expected.position,
    rotation: { x: 8.072515, y: -45.42173 },
  };
  expect(equipmentFocusPoseReady(bambu, observed, expected, expected)).toBe(
    true,
  );
  expect(equipmentFocusPoseReady(bambu, pose, expected, expected)).toBe(false);
});

function navigationFixture() {
  const navigateToTag = vi.fn().mockResolvedValue(undefined);
  const moveTo = vi.fn().mockResolvedValue(undefined);
  const lookAt = vi.fn().mockResolvedValue(undefined);
  const open = vi.fn().mockResolvedValue(undefined);
  const sdk = {
    Mattertag: { navigateToTag },
    Sweep: { moveTo },
    Camera: {
      TransitionType: { FLY: "fly", FADEOUT: "fadeout", INSTANT: "instant" },
      lookAt,
    },
    Tag: { open },
  } as unknown as MpSdk;
  return { sdk, navigateToTag, moveTo, lookAt, open };
}

it("reaches the saved panorama in one fade with its equipment-facing heading", async () => {
  const { sdk, navigateToTag, moveTo, lookAt, open } = navigationFixture();
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "native-tag" },
    () => true,
    [sweep],
    true,
  );
  expect(navigateToTag).not.toHaveBeenCalled();
  expect(moveTo).toHaveBeenCalledExactlyOnceWith(sweep.id, {
    transition: "fadeout",
    rotation: { x: 0, y: -0 },
  });
  expect(lookAt).toHaveBeenCalledWith(
    { x: 40, y: 5, z: 60 },
    { moveToClosestSweep: false, transition: "instant" },
  );
  expect(open).toHaveBeenCalledWith("native-tag");
});

it("reaches the saved panorama instantly without a redundant native trip for reduced motion", async () => {
  const { sdk, navigateToTag, moveTo, lookAt, open } = navigationFixture();
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "native-tag" },
    () => true,
    [sweep],
    true,
    false,
    true,
  );
  expect(navigateToTag).not.toHaveBeenCalled();
  expect(moveTo).toHaveBeenCalledExactlyOnceWith(sweep.id, {
    transition: "instant",
    rotation: { x: 0, y: -0 },
  });
  expect(lookAt).toHaveBeenCalledWith(
    { x: 40, y: 5, z: 60 },
    { moveToClosestSweep: false, transition: "instant" },
  );
  expect(open).not.toHaveBeenCalled();
});

it.each([false, true])(
  "keeps application equipment on its saved anchor with reduced motion %s",
  async (reducedMotion) => {
    const { sdk, navigateToTag, moveTo, lookAt, open } = navigationFixture();
    await focusNativeEquipment(
      sdk,
      { ...target, matterport_tag_id: "connectlabs:equipment" },
      () => true,
      [sweep],
      true,
      false,
      reducedMotion,
    );
    expect(navigateToTag).not.toHaveBeenCalled();
    expect(moveTo).toHaveBeenCalledWith(sweep.id, {
      transition: reducedMotion ? "instant" : "fadeout",
      rotation: { x: 0, y: -0 },
    });
    expect(lookAt).toHaveBeenCalledWith(
      { x: 40, y: 5, z: 60 },
      { moveToClosestSweep: false, transition: "instant" },
    );
    expect(open).not.toHaveBeenCalled();
  },
);

it.each([false, true])(
  "uses an overridden saved position instead of its old native tag with reduced motion %s",
  async (reducedMotion) => {
    const { sdk, navigateToTag, moveTo, lookAt } = navigationFixture();
    await focusNativeEquipment(
      sdk,
      {
        ...target,
        matterport_tag_id: "native-relocated",
        source_metadata: { anchorPosition: { x: 1, y: 2, z: 3 } },
      },
      () => true,
      [sweep],
      true,
      false,
      reducedMotion,
    );
    expect(navigateToTag).not.toHaveBeenCalled();
    expect(moveTo).toHaveBeenCalledWith(sweep.id, {
      transition: reducedMotion ? "instant" : "fadeout",
      rotation: { x: 0, y: -0 },
    });
    expect(lookAt).toHaveBeenCalledWith(
      { x: 40, y: 5, z: 60 },
      { moveToClosestSweep: false, transition: "instant" },
    );
  },
);

it("keeps native tag navigation as a single fade when no saved sweep is available", async () => {
  const { sdk, navigateToTag, moveTo, lookAt, open } = navigationFixture();
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "native-tag" },
    () => true,
    [],
    true,
  );
  expect(navigateToTag).toHaveBeenCalledExactlyOnceWith(
    "native-tag",
    "fadeout",
  );
  expect(moveTo).not.toHaveBeenCalled();
  expect(lookAt).toHaveBeenCalledWith(
    { x: 40, y: 5, z: 60 },
    { moveToClosestSweep: false, transition: "instant" },
  );
  expect(open).toHaveBeenCalledWith("native-tag");
});

it("falls back to instant movement when only the instant SDK transition exists", async () => {
  const { sdk, moveTo } = navigationFixture();
  delete (sdk.Camera.TransitionType as unknown as { FADEOUT?: string }).FADEOUT;
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "connectlabs:equipment" },
    () => true,
    [sweep],
    true,
  );
  expect(moveTo).toHaveBeenCalledWith(sweep.id, {
    transition: "instant",
    rotation: { x: 0, y: -0 },
  });
});

it("does not invent a sweep for a custom saved anchor with no enabled scan point", async () => {
  const { sdk, navigateToTag, moveTo, lookAt } = navigationFixture();
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "connectlabs:equipment" },
    () => true,
    [{ ...sweep, enabled: false }],
    true,
  );
  expect(navigateToTag).not.toHaveBeenCalled();
  expect(moveTo).not.toHaveBeenCalled();
  expect(lookAt).not.toHaveBeenCalled();
});

it("keeps the existing heading when the equipment anchor coincides with its panorama", async () => {
  const { sdk, moveTo, lookAt } = navigationFixture();
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "connectlabs:equipment" },
    () => true,
    [{ ...sweep, position: { x: 40, y: 5, z: 60 } }],
    true,
  );
  expect(moveTo).toHaveBeenCalledExactlyOnceWith(sweep.id, {
    transition: "fadeout",
  });
  expect(lookAt).not.toHaveBeenCalled();
});

it("uses native fallback if the selected saved panorama cannot be opened", async () => {
  const { sdk, navigateToTag, moveTo, lookAt } = navigationFixture();
  moveTo.mockRejectedValueOnce(new Error("Sweep unavailable"));
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "native-tag" },
    () => true,
    [sweep],
    true,
  );
  expect(navigateToTag).toHaveBeenCalledExactlyOnceWith(
    "native-tag",
    "fadeout",
  );
  expect(lookAt).toHaveBeenCalledWith(
    { x: 40, y: 5, z: 60 },
    { moveToClosestSweep: false, transition: "instant" },
  );
});

it("cancels stale saved-sweep navigation before rotating or opening its tag", async () => {
  const { sdk, moveTo, navigateToTag, lookAt, open } = navigationFixture();
  let current = true;
  moveTo.mockImplementationOnce(async () => {
    current = false;
  });
  await focusNativeEquipment(
    sdk,
    { ...target, matterport_tag_id: "native-tag" },
    () => current,
    [sweep],
    true,
  );
  expect(navigateToTag).not.toHaveBeenCalled();
  expect(lookAt).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});
