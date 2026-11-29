import { useEffect, useRef, useState } from "react";
import { t, useTranslation } from "../../i18n";
import { Map, Marker, setWorkerUrl, setWorkerCount } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { PEARL_LOCATION, pearlApproachCamera } from "./sequence";

// Explicit asset URL works with Vite dependency prebundling and production
// fingerprinting; the library's relative default URL does not.
setWorkerUrl(workerUrl);
setWorkerCount(1);

export default function CharlotteFlyover({
  elapsed,
  floorNumber,
  onFailure,
}: {
  elapsed: number;
  floorNumber: number;
  onFailure: () => void;
}) {
  const { i18n } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const mapRef = useRef<Map | null>(null);
  const markerRef = useRef<HTMLDivElement | null>(null);
  const failure = useRef(onFailure);
  failure.current = onFailure;
  useEffect(() => {
    if (!host.current) return;
    let map: Map;
    try {
      map = new Map({
        container: host.current,
        style: "https://tiles.openfreemap.org/styles/liberty",
        center: [PEARL_LOCATION.lng, PEARL_LOCATION.lat],
        zoom: 10,
        interactive: false,
        attributionControl: false,
        pixelRatio: Math.min(devicePixelRatio, 1.5),
      });
    } catch {
      failure.current();
      return;
    }
    mapRef.current = map;
    map.on("idle", () => setReady(true));
    const pin = document.createElement("div");
    pin.className = "arrival-pearl-pin";
    pin.textContent = t("Pearl - Connect Labs Charlotte");
    markerRef.current = pin;
    const marker = new Marker({ element: pin })
      .setLngLat([PEARL_LOCATION.lng, PEARL_LOCATION.lat])
      .addTo(map);
    map.on("error", () => failure.current());
    map.on("load", () => {
      const style = map.getStyle();
      // The arrival has its own destination label. Hide unrelated POI symbols,
      // road shields and text on this presentation-only map.
      for (const layer of style.layers) {
        if (layer.type === "symbol")
          map.setLayoutProperty(layer.id, "visibility", "none");
      }
      if (!style.layers.some((layer) => layer.type === "fill-extrusion")) {
        map.addSource("arrival-buildings", {
          type: "vector",
          url: "https://tiles.openfreemap.org/planet",
        });
        map.addLayer(
          {
            id: "arrival-buildings",
            type: "fill-extrusion",
            source: "arrival-buildings",
            "source-layer": "building",
            minzoom: 14,
            paint: {
              "fill-extrusion-color": "#b9bec4",
              "fill-extrusion-height": [
                "coalesce",
                ["get", "render_height"],
                0,
              ],
              "fill-extrusion-base": [
                "coalesce",
                ["get", "render_min_height"],
                0,
              ],
              "fill-extrusion-opacity": 0.85,
            },
          },
          style.layers.find((layer) => layer.type === "symbol")?.id,
        );
      }
    });
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(host.current);
    return () => {
      observer.disconnect();
      marker.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);
  useEffect(() => {
    // One shared timeline drives both engines. jumpTo interpolates the same camera
    // parameters as easeTo, while pause/resume cannot leave an independent flyTo running.
    mapRef.current?.jumpTo(pearlApproachCamera(elapsed));
    if (markerRef.current) {
      markerRef.current.textContent =
        elapsed >= 9000
          ? t("Pearl - Floor {{value0}} - Connect Labs Charlotte", {
              value0: floorNumber,
            })
          : t("Pearl - Connect Labs Charlotte");
      markerRef.current.dataset.floorSelected = String(elapsed >= 9000);
      markerRef.current.style.opacity = elapsed >= 10500 ? "0" : "1";
    }
  }, [elapsed, floorNumber, i18n.language]);
  return (
    <div
      className="arrival-renderer"
      ref={host}
      data-map-ready={ready}
      role="img"
      aria-label={t("Map of 905 Pearl Park, Charlotte")}
    />
  );
}
