export type ExperienceLayout = "phone" | "tablet" | "laptop" | "kiosk";
export type ExperienceQuality = "economy" | "balanced" | "high";
export type ExperienceQualityPreference = "auto" | ExperienceQuality;
export type ExperienceDeviceInput = {
  width: number;
  height: number;
  dpr?: number;
  coarsePointer?: boolean;
  saveData?: boolean;
  effectiveType?: string;
  deviceMemory?: number;
};
export type ExperienceDeviceProfile = {
  width: number;
  height: number;
  layout: ExperienceLayout;
  orientation: "portrait" | "landscape";
  aspectRatio: number;
  quality: ExperienceQuality;
  pixelRatio: number;
  maxImageWidth: number;
  constrainedConnection: boolean;
};
export type ResponsiveImageVariant = {
  src: string;
  width: number;
  height?: number;
};
export type ResponsiveImageDisplay = {
  height?: number;
  fit?: "cover" | "contain";
};

export const experienceQualityLimits = {
  economy: { pixelRatio: 1, maxImageWidth: 960 },
  balanced: { pixelRatio: 1.5, maxImageWidth: 1600 },
  // The available original bounds resolution; a device category must not.
  high: { pixelRatio: Infinity, maxImageWidth: Infinity },
} as const;

function positive(value: number | undefined, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

export function experienceDeviceProfile(
  input: ExperienceDeviceInput,
  preference: ExperienceQualityPreference = "auto",
): ExperienceDeviceProfile {
  const width = Math.max(1, Math.round(positive(input.width, 1280)));
  const height = Math.max(1, Math.round(positive(input.height, 800)));
  const shortSide = Math.min(width, height);
  const longSide = Math.max(width, height);
  const layout: ExperienceLayout =
    shortSide >= 1080 || width >= 1920
      ? "kiosk"
      : shortSide < 600
        ? "phone"
        : width < 1100 ||
            (input.coarsePointer && shortSide <= 1100 && longSide <= 1600)
          ? "tablet"
          : "laptop";
  const constrainedConnection =
    input.saveData === true ||
    ["slow-2g", "2g"].includes(input.effectiveType || "");
  // Auto keeps the same final fidelity on phones, tablets and larger displays.
  // Save Data/weak connections can defer work via constrainedConnection without
  // permanently selecting a smaller image. Reduced fidelity is an explicit choice.
  const quality: ExperienceQuality =
    preference === "auto" ? "high" : preference;
  const limits = experienceQualityLimits[quality];
  return {
    width,
    height,
    layout,
    orientation: width >= height ? "landscape" : "portrait",
    aspectRatio: width / height,
    quality,
    pixelRatio: Math.min(positive(input.dpr, 1), limits.pixelRatio),
    maxImageWidth: limits.maxImageWidth,
    constrainedConnection,
  };
}

// Bounds application-owned imagery. Matterport manages its own scan textures.
export function responsiveImageSource(
  variants: readonly ResponsiveImageVariant[],
  profile: Pick<
    ExperienceDeviceProfile,
    "width" | "pixelRatio" | "maxImageWidth"
  >,
  displayWidth = profile.width,
  display: ResponsiveImageDisplay = {},
) {
  const sorted = variants
    .filter(
      (variant) =>
        variant.src && Number.isFinite(variant.width) && variant.width > 0,
    )
    .slice()
    .sort((a, b) => a.width - b.width);
  if (!sorted.length) return undefined;
  const bounded = sorted.filter(
    (variant) => variant.width <= profile.maxImageWidth,
  );
  const candidates = bounded.length ? bounded : [sorted[0]];
  const reference = sorted
    .slice()
    .reverse()
    .find((variant) => positive(variant.height, 0) > 0);
  const aspectRatio = reference ? reference.width / reference.height! : 0;
  const coveredWidth =
    display.fit === "cover" && aspectRatio
      ? positive(display.height, 0) * aspectRatio
      : 0;
  const requested = Math.min(
    Math.max(positive(displayWidth, profile.width), coveredWidth) *
      positive(profile.pixelRatio, 1),
    profile.maxImageWidth,
  );
  return (
    candidates.find((variant) => variant.width >= requested) ||
    candidates.at(-1)
  );
}

const imageVariants = (name: string, widths: number[], aspectRatio: number) =>
  widths.map((width) => ({
    src: `/images/responsive/${name}-${width}.webp?v=lossless-20261120`,
    width,
    height: Math.round(width / aspectRatio),
  }));

export const receptionImages = imageVariants(
  "reception",
  [480, 960, 1440, 1672],
  1672 / 941,
);
// Native-height center crops remove only pixels outside a full-viewport cover.
// They use the same source pixels and lossless encoding; never resample them.
export const receptionCrops = [
  { media: "(max-aspect-ratio: 1/2)", width: 472 },
  { media: "(max-aspect-ratio: 3/5)", width: 568 },
  { media: "(max-aspect-ratio: 8/5)", width: 1520 },
].map(({ media, width }) => ({
  media,
  src: `/images/responsive/reception-crop-${width}.webp?v=lossless-20261125`,
}));
export const floorplanImages = imageVariants(
  "pearl-l7",
  [960, 1600, 2560, 4536],
  4536 / 3240,
);
export const navmeLogoImages = imageVariants("navme", [48, 96, 192], 1);
