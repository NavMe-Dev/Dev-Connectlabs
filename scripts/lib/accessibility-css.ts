// Scale application typography without zooming/reloading the Matterport iframe.
// Existing styles predominantly use pixels. Scaling each declared pixel size
// once also handles lazy-loaded component CSS; inherited/rem text scales via root.
export function accessibilityTypography(code: string) {
  return code.replace(
    /((?:font-size|line-height)\s*:\s*)(\d*\.?\d+)px\b/g,
    "$1calc($2px * var(--a11y-text-scale, 1))",
  );
}
