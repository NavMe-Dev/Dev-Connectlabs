import { t, useTranslation } from "../i18n";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Building2,
  LocateFixed,
  Maximize,
  Orbit,
  RotateCcw,
} from "lucide-react";
import type { Row } from "../lib/types";
import { floorDisplayName } from "../lib/floor-label";

type Camera = {
  center: { lat: number; lng: number; altitude: number };
  range: number;
  tilt: number;
  heading: number;
};
type Map3D = HTMLElement & {
  center: Camera["center"];
  range: number;
  tilt: number;
  heading: number;
  flyCameraTo: (options: { endCamera: Camera; durationMillis: number }) => void;
  flyCameraAround: (options: {
    camera: Camera;
    durationMillis: number;
    repeatCount: number;
  }) => void;
  stopCameraAnimation: () => void;
};
type Maps3DLibrary = {
  Map3DElement: new (options: Record<string, unknown>) => Map3D;
  Marker3DInteractiveElement: new (
    options: Record<string, unknown>,
  ) => HTMLElement;
  MapMode: { HYBRID: string };
};

let mapsPromise: Promise<{
  importLibrary: (name: string) => Promise<Maps3DLibrary>;
}> | null = null;

function loadGoogleMaps(key: string) {
  const current = (
    window as unknown as { google?: { maps?: { importLibrary?: unknown } } }
  ).google?.maps;
  if (typeof current?.importLibrary === "function")
    return Promise.resolve(
      current as { importLibrary: (name: string) => Promise<Maps3DLibrary> },
    );
  if (mapsPromise) return mapsPromise;
  mapsPromise = new Promise((resolve, reject) => {
    const callback = "__connectlabsGoogleMapsReady";
    const scope = window as unknown as Record<string, unknown>;
    const timer = window.setTimeout(
      () => reject(new Error("Google Maps did not become ready.")),
      20000,
    );
    scope[callback] = () => {
      clearTimeout(timer);
      const maps = (
        window as unknown as {
          google?: {
            maps?: { importLibrary?: (name: string) => Promise<Maps3DLibrary> };
          };
        }
      ).google?.maps;
      if (!maps?.importLibrary)
        reject(new Error("Google Maps library unavailable."));
      else
        resolve(
          maps as { importLibrary: (name: string) => Promise<Maps3DLibrary> },
        );
      delete scope[callback];
    };
    const script = document.createElement("script");
    script.id = "connectlabs-google-maps";
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=beta&libraries=maps3d&loading=async&callback=${callback}`;
    script.onerror = () => {
      clearTimeout(timer);
      mapsPromise = null;
      reject(new Error("Google Maps script unavailable."));
    };
    document.head.append(script);
  });
  return mapsPromise;
}

function numeric(value: unknown, fallback: number) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

export default function GooglePhotorealistic3DMap({
  building,
  floors,
  config,
  fallback,
  selectedFloorId,
  onSelectFloor,
  onEnterFloor,
}: {
  building: Row;
  floors: Row[];
  config?: Row;
  fallback: ReactNode;
  selectedFloorId?: string;
  onSelectFloor: (floorId: string) => void;
  onEnterFloor: (floorId: string) => void;
}) {
  useTranslation();
  const apiKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
  const preloaded = Boolean(
    (
      window as unknown as {
        google?: { maps?: { importLibrary?: unknown } };
      }
    ).google?.maps?.importLibrary,
  );
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<Map3D | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "fallback">(
    "loading",
  );
  const [selectedBuilding, setSelectedBuilding] = useState(false);
  const [notice, setNotice] = useState("");
  const enabled = Boolean(
    config?.google_maps_enabled &&
    config?.map_coordinates_verified &&
    Number.isFinite(Number(config?.map_latitude)) &&
    Number.isFinite(Number(config?.map_longitude)),
  );
  const initialCamera = useMemo<Camera>(
    () => ({
      center: {
        lat: numeric(config?.map_latitude, 0),
        lng: numeric(config?.map_longitude, 0),
        altitude: numeric(config?.map_altitude, 30),
      },
      range: numeric(config?.map_initial_range, 650),
      tilt: numeric(config?.map_initial_tilt, 67),
      heading: numeric(config?.map_initial_heading, 25),
    }),
    [config],
  );
  const flyCamera = useMemo<Camera>(
    () => ({
      center: initialCamera.center,
      range: numeric(config?.map_fly_range, 220),
      tilt: numeric(config?.map_fly_tilt, 70),
      heading: numeric(config?.map_fly_heading, 10),
    }),
    [config, initialCamera],
  );
  function resetCamera() {
    if (!map.current) return;
    map.current.stopCameraAnimation();
    Object.assign(map.current, initialCamera);
    setSelectedBuilding(false);
  }
  function flyToBuilding() {
    if (!map.current) return;
    setSelectedBuilding(true);
    map.current.flyCameraTo({ endCamera: flyCamera, durationMillis: 1800 });
  }
  useEffect(() => {
    if (!enabled || (!apiKey && !preloaded) || !host.current) {
      setPhase("fallback");
      return;
    }
    let disposed = false;
    let marker: HTMLElement | undefined;
    setPhase("loading");
    setNotice("");
    void loadGoogleMaps(apiKey)
      .then((googleMaps) => googleMaps.importLibrary("maps3d"))
      .then(({ Map3DElement, Marker3DInteractiveElement, MapMode }) => {
        if (disposed || !host.current) return;
        const element = new Map3DElement({
          ...initialCamera,
          mode: MapMode.HYBRID,
          gestureHandling: "COOPERATIVE",
          description: `Photorealistic 3D map of ${building.name}`,
        });
        element.className = "google-map-3d-element";
        marker = new Marker3DInteractiveElement({
          position: {
            ...initialCamera.center,
            altitude: numeric(config?.map_marker_altitude, 0),
          },
          altitudeMode: "RELATIVE_TO_MESH",
          extruded: true,
          label: "ConnectLabs",
          title: `Select ${building.name}`,
          sizePreserved: true,
        });
        marker.addEventListener("gmp-click", flyToBuilding);
        element.addEventListener("gmp-error", () => {
          if (!disposed) {
            setNotice(
              "Google 3D imagery is unavailable. Showing the fallback building view.",
            );
            setPhase("fallback");
          }
        });
        element.addEventListener("gmp-click", () =>
          element.stopCameraAnimation(),
        );
        element.append(marker);
        host.current.append(element);
        map.current = element;
        setPhase("ready");
      })
      .catch((error) => {
        console.warn("Google Photorealistic 3D Maps unavailable", error);
        if (!disposed) {
          setNotice(
            "Photorealistic map unavailable. Showing the illustrative building view.",
          );
          setPhase("fallback");
        }
      });
    return () => {
      disposed = true;
      map.current?.stopCameraAnimation();
      if (marker) marker.removeEventListener("gmp-click", flyToBuilding);
      map.current?.remove();
      map.current = null;
    };
  }, [apiKey, building.id, enabled, preloaded, initialCamera, flyCamera]);

  if (phase === "fallback")
    return (
      <>
        {notice && (
          <p className="google-map-fallback-note" role="status">
            {t(notice)}
          </p>
        )}
        {fallback}
      </>
    );
  return (
    <section
      className="google-map-3d"
      aria-label={t("Google Photorealistic 3D building map")}
    >
      <div className="google-map-toolbar" aria-label={t("3D map controls")}>
        <button
          className="button secondary small"
          disabled={phase !== "ready"}
          onClick={resetCamera}
        >
          <RotateCcw size={15} />
          {t("Reset")}
        </button>
        <button
          className="button secondary small"
          disabled={phase !== "ready"}
          onClick={flyToBuilding}
        >
          <LocateFixed size={15} />
          {t("Fit Building")}
        </button>
        <button
          className="button secondary small"
          disabled={phase !== "ready"}
          onClick={() =>
            map.current?.flyCameraAround({
              camera: flyCamera,
              durationMillis: 12000,
              repeatCount: 1,
            })
          }
        >
          <Orbit size={15} />
          {t("Orbit")}
        </button>
        <button
          className="icon-button"
          aria-label={t("Fullscreen 3D map")}
          onClick={() => {
            const target =
              host.current?.closest<HTMLElement>(".experience-immersive") ||
              host.current?.closest<HTMLElement>(".google-map-3d");
            if (document.fullscreenElement)
              void document.exitFullscreen().catch(() => {});
            else void target?.requestFullscreen().catch(() => {});
          }}
        >
          <Maximize size={17} />
        </button>
      </div>
      <div ref={host} className="google-map-host" />
      {phase === "loading" && (
        <p className="google-map-loading" role="status">
          {t("Loading Google Photorealistic 3D map…")}
        </p>
      )}
      {selectedBuilding && (
        <div className="google-building-card" role="status">
          <div>
            <Building2 size={20} />
            <p className="eyebrow">{t("CONNECTLABS BUILDING")}</p>
            <strong>{building.name}</strong>
            <span>
              {t(
                "Google’s exterior imagery is not aligned to interior floor geometry.",
              )}
            </span>
          </div>
          <div className="google-building-floors">
            {floors.map((floor) => (
              <button
                key={floor.id}
                aria-pressed={selectedFloorId === floor.id}
                onClick={() => onSelectFloor(floor.id)}
              >
                {floorDisplayName(floor)}
              </button>
            ))}
          </div>
          {selectedFloorId && (
            <button
              className="button primary"
              onClick={() => onEnterFloor(selectedFloorId)}
            >
              {t("Enter ConnectLabs")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
