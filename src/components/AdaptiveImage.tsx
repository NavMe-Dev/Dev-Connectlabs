import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import {
  experienceQualityLimits,
  responsiveImageSource,
  type ExperienceQuality,
  type ResponsiveImageVariant,
} from "../lib/experience-device";
import { decodeImageReplacement } from "../lib/decoded-image";

export function AdaptiveImage({
  variants,
  fallbackSrc,
  quality,
  displayWidth,
  displayHeight,
  fit,
  pixelRatio,
  sizes = "100vw",
  alt,
  loading = "lazy",
  decoding = "async",
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet"> & {
  variants: readonly ResponsiveImageVariant[];
  fallbackSrc?: string;
  quality: ExperienceQuality;
  displayWidth: number;
  displayHeight?: number;
  fit?: "cover" | "contain";
  pixelRatio?: number;
}) {
  const limits = experienceQualityLimits[quality];
  const density =
    pixelRatio || (typeof window === "undefined" ? 1 : window.devicePixelRatio);
  const source = responsiveImageSource(
    variants,
    {
      width: displayWidth,
      pixelRatio: Math.min(density, limits.pixelRatio),
      maxImageWidth: limits.maxImageWidth,
    },
    displayWidth,
    { height: displayHeight, fit },
  );
  const requestedSrc = source?.src || fallbackSrc;
  const requestedWidth = source?.width;
  const imageRef = useRef<HTMLImageElement>(null);
  const failedSource = useRef<string | null>(null);
  const [visible, setVisible] = useState(loading === "eager");
  const [current, setCurrent] = useState(() => ({
    src: requestedSrc,
    width: requestedWidth,
    quality,
  }));
  useEffect(() => {
    if (visible || loading === "eager") return;
    const element = imageRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "256px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [loading, visible]);
  useEffect(() => {
    if (
      (!visible && loading !== "eager") ||
      !requestedSrc ||
      requestedSrc === failedSource.current ||
      requestedSrc === current.src ||
      (quality === current.quality &&
        (current.width || 0) > (requestedWidth || 0) &&
        variants.some((variant) => variant.src === current.src))
    )
      return;
    // Keep the displayed image during a resize/rotation upgrade. Decode its
    // replacement before swapping, and never fetch offscreen lazy upgrades.
    const replacement = new Image();
    replacement.decoding = "async";
    replacement.fetchPriority = props.fetchPriority || "auto";
    return decodeImageReplacement(
      replacement,
      requestedSrc,
      () => setCurrent({ src: requestedSrc, width: requestedWidth, quality }),
      () => {
        failedSource.current = requestedSrc;
      },
    );
  }, [
    requestedSrc,
    requestedWidth,
    quality,
    current.src,
    current.width,
    current.quality,
    fallbackSrc,
    loading,
    visible,
    props.fetchPriority,
    variants,
  ]);
  return (
    <img
      {...props}
      ref={imageRef}
      alt={alt}
      src={current.src}
      style={fit ? { objectFit: fit, ...props.style } : props.style}
      sizes={sizes}
      loading={loading}
      decoding={decoding}
      data-image-quality={quality}
      data-image-width={current.width}
      onError={(event) => {
        if (
          fallbackSrc &&
          event.currentTarget.getAttribute("src") !== fallbackSrc
        ) {
          failedSource.current = event.currentTarget.getAttribute("src");
          setCurrent({ src: fallbackSrc, width: undefined, quality });
          return;
        }
        props.onError?.(event);
      }}
    />
  );
}
