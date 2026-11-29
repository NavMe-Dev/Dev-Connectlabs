// Owner-supplied Blender export. Vite fingerprints this source asset at build
// time while the original GLB remains unchanged at the repository root.
export const buildingExteriorUrl = new URL(
  "../../building_exterior.glb",
  import.meta.url,
).href;

export const pearlBlockoutNodeName = "Pearl_Main_Building";
