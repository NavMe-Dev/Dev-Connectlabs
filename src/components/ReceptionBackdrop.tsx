import { receptionCrops, receptionImages } from "../lib/experience-device";
import "./ReceptionBackdrop.css";

// Match the document's first-paint image and preload, including portrait cover
// sizing. The live viewer keeps its own camera and texture quality settings.
export function ReceptionBackdrop({
  className = "",
  viewport = true,
}: {
  className?: string;
  viewport?: boolean;
}) {
  return (
    <div
      className={`reception-backdrop ${className}`.trim()}
      aria-hidden="true"
    >
      <picture>
        {viewport &&
          receptionCrops.map(({ media, src }) => (
            <source key={media} media={media} srcSet={src} />
          ))}
        <img
          src={receptionImages.at(-1)!.src}
          srcSet={receptionImages
            .map(({ src, width }) => `${src} ${width}w`)
            .join(", ")}
          sizes="(max-aspect-ratio: 16/9) 178vh, 100vw"
          width={1672}
          height={941}
          alt=""
          loading="eager"
          decoding="sync"
          fetchPriority="high"
          draggable={false}
        />
      </picture>
    </div>
  );
}
