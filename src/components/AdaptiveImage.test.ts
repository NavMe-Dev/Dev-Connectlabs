import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdaptiveImage } from "./AdaptiveImage";
import { receptionImages, navmeLogoImages } from "../lib/experience-device";

describe("adaptive image rendering", () => {
  it("requests the original-sized reception image for a dense portrait cover", () => {
    const html = renderToStaticMarkup(
      createElement(AdaptiveImage, {
        variants: receptionImages,
        quality: "high",
        displayWidth: 390,
        displayHeight: 844,
        pixelRatio: 3,
        fit: "cover",
        alt: "Reception",
      }),
    );
    expect(html).toContain(
      'src="/images/responsive/reception-1672.webp?v=lossless-20261120"',
    );
    expect(html).toContain('style="object-fit:cover"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
  });

  it("honors an explicit Economy choice instead of bypassing it with device DPR", () => {
    const html = renderToStaticMarkup(
      createElement(AdaptiveImage, {
        variants: receptionImages,
        quality: "economy",
        displayWidth: 390,
        displayHeight: 844,
        pixelRatio: 3,
        fit: "cover",
        alt: "Reception",
      }),
    );
    expect(html).toContain(
      'src="/images/responsive/reception-960.webp?v=lossless-20261120"',
    );
  });

  it("requests enough logo pixels for a high-density display", () => {
    const html = renderToStaticMarkup(
      createElement(AdaptiveImage, {
        variants: navmeLogoImages,
        quality: "high",
        displayWidth: 48,
        pixelRatio: 3,
        alt: "NavMe",
      }),
    );
    expect(html).toContain(
      'src="/images/responsive/navme-192.webp?v=lossless-20261120"',
    );
  });
});
