import { t, useTranslation } from "../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "../lib/types";
import { pearlBlockoutNodeName } from "../lib/pearl-model";
import { fitBuildingCamera } from "../lib/building-camera";
import { floorDisplayName } from "../lib/floor-label";

type SceneActions = {
  reset: () => void;
  fit: () => void;
  focusFloor: (floorId: string) => void;
};

function number(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function disposeBuildingObject(root: import("three").Object3D) {
  root.traverse((object) => {
    const mesh = object as import("three").Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const material of materials) {
      for (const value of Object.values(material))
        if (value && typeof value === "object" && "isTexture" in value)
          (value as import("three").Texture).dispose();
      material.dispose();
    }
  });
}

export default function Building3DViewer({
  building,
  floors,
  config,
  modelUrl,
  modelSource = "approved",
  selectedFloorId,
  onSelectFloor,
  onEnterFloor,
  immersive = false,
  onReadyChange,
}: {
  building: Row;
  floors: Row[];
  config?: Row;
  modelUrl?: string;
  modelSource?: "approved" | "bundled" | "preview";
  selectedFloorId?: string;
  onSelectFloor: (floorId: string) => void;
  onEnterFloor: (floorId: string) => void;
  immersive?: boolean;
  onReadyChange?: (ready: boolean) => void;
}) {
  useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const actions = useRef<SceneActions | null>(null);
  const selectedRef = useRef(selectedFloorId || "");
  const hoveredRef = useRef("");
  const [phase, setPhase] = useState<"loading" | "ready" | "fallback">(
    "loading",
  );
  const [notice, setNotice] = useState("");
  useEffect(() => {
    onReadyChange?.(phase === "ready");
  }, [phase, onReadyChange]);
  const [loadProgress, setLoadProgress] = useState(0);
  const [hoveredFloorId, setHoveredFloorId] = useState("");
  const floorCount = Math.max(
    number(config?.floor_count, 10),
    ...floors.map((floor) => number(floor.floor_number, 1)),
  );
  const width = number(config?.building_width, 8);
  const depth = number(config?.building_depth, 4);
  const floorHeight = number(config?.floor_height, 0.75);
  const floorOffset = number(config?.floor_offset, 0);
  const selectedFloor = floors.find((floor) => floor.id === selectedFloorId);
  const displayFloor =
    floors.find((floor) => floor.id === hoveredFloorId) || selectedFloor;
  const sceneKey = useMemo(
    () =>
      JSON.stringify({
        modelUrl,
        modelSource,
        width,
        depth,
        floorCount,
        floorHeight,
        floorOffset,
        scale: config?.model_scale,
        rotation: config?.rotation_y,
        distance: config?.camera_distance,
        height: config?.camera_height,
        floors: floors.map((floor) => [floor.id, floor.floor_number]),
      }),
    [
      modelUrl,
      modelSource,
      width,
      depth,
      floorCount,
      floorHeight,
      floorOffset,
      config?.model_scale,
      config?.rotation_y,
      config?.camera_distance,
      config?.camera_height,
      floors,
    ],
  );

  useEffect(() => {
    selectedRef.current = selectedFloorId || "";
    if (selectedFloorId) actions.current?.focusFloor(selectedFloorId);
  }, [selectedFloorId]);
  useEffect(() => {
    hoveredRef.current = hoveredFloorId;
  }, [hoveredFloorId]);

  useEffect(() => {
    if (!canvas.current || !host.current) return;
    let disposed = false;
    let frame = 0;
    let resize: ResizeObserver | undefined;
    let renderer:
      | import("three").WebGLRenderer
      | import("../lib/building-software-renderer").BuildingSoftwareRenderer
      | undefined;
    let softwareRenderer = false;
    let needsRender = true;
    let controls:
      | import("three/examples/jsm/controls/OrbitControls.js").OrbitControls
      | undefined;
    const cleanups: (() => void)[] = [];
    setPhase("loading");
    setNotice("");
    setLoadProgress(0);
    void (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } =
          await import("three/examples/jsm/controls/OrbitControls.js");
        if (disposed || !canvas.current || !host.current) return;
        const canvasElement = canvas.current;
        canvasElement.style.display = "";
        canvasElement.removeAttribute("data-model-loaded");
        // Some browsers have WebGL disabled. Still draw this same GLB using
        // a software renderer instead of replacing it with floor buttons.
        try {
          const context = canvasElement.getContext("webgl2", {
            antialias: true,
          });
          if (!context) throw new Error("WebGL2 unavailable");
          const webgl = new THREE.WebGLRenderer({
            canvas: canvasElement,
            context,
            antialias: true,
          });
          webgl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
          webgl.setClearColor(0xe8eef1, 1);
          renderer = webgl;
          const contextRestored = () => {
            needsRender = true;
          };
          canvasElement.addEventListener(
            "webglcontextrestored",
            contextRestored,
          );
          cleanups.push(() =>
            canvasElement.removeEventListener(
              "webglcontextrestored",
              contextRestored,
            ),
          );
        } catch {
          const { BuildingSoftwareRenderer } =
            await import("../lib/building-software-renderer");
          if (disposed || !host.current) return;
          const software = new BuildingSoftwareRenderer();
          software.setClearColor(new THREE.Color(0xe8eef1), 1);
          software.domElement.setAttribute(
            "data-testid",
            "building-3d-software",
          );
          software.domElement.setAttribute("role", "img");
          software.domElement.setAttribute(
            "aria-label",
            t("Interactive 3D representation of {{value0}}", {
              value0: building.name,
            }),
          );
          canvasElement.style.display = "none";
          host.current.appendChild(software.domElement);
          cleanups.push(() => software.domElement.remove());
          renderer = software;
          softwareRenderer = true;
        }
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        const setRendererSize = (width: number, height: number) => {
          if (!renderer) return;
          renderer.setSize(width, height, false);
        };
        const initialRect = host.current.getBoundingClientRect();
        setRendererSize(
          Math.max(1, initialRect.width),
          Math.max(1, initialRect.height),
        );

        const scene = new THREE.Scene();
        cleanups.push(() => disposeBuildingObject(scene));
        scene.fog = new THREE.Fog(0xe8eef1, 22, 48);
        const camera = new THREE.PerspectiveCamera(
          38,
          Math.max(1, initialRect.width) / Math.max(1, initialRect.height),
          0.1,
          120,
        );
        const buildingHeight = floorCount * floorHeight;
        const initial = new THREE.Vector3(
          number(config?.camera_distance, 13),
          number(config?.camera_height, 6),
          number(config?.camera_distance, 13),
        );
        const homePosition = initial.clone();
        const homeTarget = new THREE.Vector3(
          0,
          buildingHeight * 0.46 + floorOffset,
          0,
        );
        camera.position.copy(initial);
        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = !softwareRenderer;
        controls.addEventListener("change", () => {
          needsRender = true;
        });
        controls.dampingFactor = 0.07;
        controls.enablePan = true;
        controls.minDistance = 5;
        controls.maxDistance = 40;
        controls.maxPolarAngle = Math.PI * 0.49;
        controls.target.copy(homeTarget);
        controls.update();

        scene.add(new THREE.HemisphereLight(0xffffff, 0x61727a, 2.6));
        const sun = new THREE.DirectionalLight(0xffffff, 2.3);
        sun.position.set(8, 15, 10);
        scene.add(sun);
        const ground = new THREE.Mesh(
          new THREE.CircleGeometry(18, 48),
          new THREE.MeshStandardMaterial({
            color: 0xcbd6d3,
            roughness: 0.9,
          }),
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = floorOffset - floorHeight / 2;
        scene.add(ground);

        const root = new THREE.Group();
        const rootRotation = THREE.MathUtils.degToRad(
          number(config?.rotation_y, 0),
        );
        scene.add(root);
        const selectable: import("three").Mesh[] = [];
        const floorBands = new Map<string, import("three").Mesh>();
        const floorMaterials = new Map<
          string,
          import("three").MeshStandardMaterial
        >();

        const addIllustrativeBuilding = () => {
          const facade = new THREE.MeshStandardMaterial({
            color: 0x6d9199,
            metalness: 0.18,
            roughness: 0.24,
            transparent: true,
            opacity: 0.88,
          });
          const slab = new THREE.MeshStandardMaterial({
            color: 0xe7ece9,
            metalness: 0.1,
            roughness: 0.55,
          });
          for (let level = 1; level <= floorCount; level++) {
            const y = floorOffset + (level - 1) * floorHeight;
            const band = new THREE.Mesh(
              new THREE.BoxGeometry(width, floorHeight * 0.82, depth),
              facade.clone(),
            );
            band.position.y = y;
            root.add(band);
            const cap = new THREE.Mesh(
              new THREE.BoxGeometry(width + 0.12, 0.045, depth + 0.12),
              slab,
            );
            cap.position.y = y + floorHeight * 0.44;
            root.add(cap);
          }
          const columnMaterial = new THREE.MeshStandardMaterial({
            color: 0x243a43,
            metalness: 0.55,
            roughness: 0.34,
          });
          for (let x = -width / 2 + 0.45; x < width / 2; x += 0.72) {
            for (const z of [-depth / 2 - 0.025, depth / 2 + 0.025]) {
              const column = new THREE.Mesh(
                new THREE.BoxGeometry(0.075, buildingHeight, 0.08),
                columnMaterial,
              );
              column.position.set(
                x,
                floorOffset + buildingHeight / 2 - floorHeight / 2,
                z,
              );
              root.add(column);
            }
          }
          const core = new THREE.Mesh(
            new THREE.BoxGeometry(
              width * 0.18,
              buildingHeight * 1.03,
              depth * 1.06,
            ),
            new THREE.MeshStandardMaterial({
              color: 0xc8bca9,
              roughness: 0.74,
            }),
          );
          core.position.set(
            -width * 0.34,
            floorOffset + buildingHeight / 2 - floorHeight / 2,
            0,
          );
          root.add(core);
          const entrance = new THREE.Mesh(
            new THREE.BoxGeometry(width * 0.3, floorHeight * 0.85, 0.22),
            new THREE.MeshStandardMaterial({
              color: 0x163541,
              metalness: 0.65,
              roughness: 0.18,
            }),
          );
          entrance.position.set(
            width * 0.18,
            floorOffset - floorHeight * 0.02,
            depth / 2 + 0.16,
          );
          root.add(entrance);
        };

        const addPearlBlockoutFacade = (
          box: import("three").Box3,
          levelHeight: number,
        ) => {
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const facade = new THREE.Group();
          facade.name = "ConnectLabs_Estimated_Facade_Enhancement";
          const glass = new THREE.MeshPhysicalMaterial({
            color: 0x17394d,
            metalness: 0.18,
            roughness: 0.22,
            transparent: true,
            opacity: 0.58,
            transmission: 0.08,
            depthWrite: false,
          });
          const white = new THREE.MeshStandardMaterial({
            color: 0xf2f1ec,
            metalness: 0.08,
            roughness: 0.42,
          });
          const dark = new THREE.MeshStandardMaterial({
            color: 0x142f3c,
            metalness: 0.48,
            roughness: 0.24,
          });
          for (const z of [box.min.z - 0.08, box.max.z + 0.08]) {
            const curtainWall = new THREE.Mesh(
              new THREE.BoxGeometry(size.x * 0.96, size.y * 0.92, 0.11),
              glass,
            );
            curtainWall.position.set(center.x, center.y, z);
            facade.add(curtainWall);
            const finCount = Math.min(
              24,
              Math.max(8, Math.round(size.x / 1.8)),
            );
            for (let index = 0; index <= finCount; index++) {
              const fin = new THREE.Mesh(
                new THREE.BoxGeometry(
                  Math.max(0.08, size.x * 0.006),
                  size.y * 0.96,
                  Math.max(0.16, size.z * 0.018),
                ),
                white,
              );
              fin.position.set(
                box.min.x + (size.x * index) / finCount,
                center.y,
                z + (z < center.z ? -0.08 : 0.08),
              );
              facade.add(fin);
            }
          }
          for (let level = 1; level < floorCount; level++) {
            const divider = new THREE.Mesh(
              new THREE.BoxGeometry(size.x * 1.015, 0.07, size.z * 1.025),
              white,
            );
            divider.position.set(
              center.x,
              box.min.y + level * levelHeight,
              center.z,
            );
            facade.add(divider);
          }
          const podium = new THREE.Mesh(
            new THREE.BoxGeometry(
              size.x * 1.05,
              levelHeight * 1.04,
              size.z * 1.08,
            ),
            glass,
          );
          podium.position.set(
            center.x,
            box.min.y + levelHeight * 0.52,
            center.z,
          );
          facade.add(podium);
          const entrance = new THREE.Mesh(
            new THREE.BoxGeometry(
              size.x * 0.24,
              levelHeight * 0.82,
              Math.max(0.2, size.z * 0.025),
            ),
            dark,
          );
          entrance.position.set(
            center.x + size.x * 0.16,
            box.min.y + levelHeight * 0.43,
            box.max.z + size.z * 0.055,
          );
          facade.add(entrance);
          const parapet = new THREE.Mesh(
            new THREE.BoxGeometry(
              size.x * 1.025,
              levelHeight * 0.16,
              size.z * 1.04,
            ),
            white,
          );
          parapet.position.set(
            center.x,
            box.max.y + levelHeight * 0.08,
            center.z,
          );
          facade.add(parapet);
          root.add(facade);
        };

        let loadedModel = false;
        let loadedBounds: import("three").Box3 | undefined;
        if (modelUrl) {
          try {
            const { GLTFLoader } =
              await import("three/examples/jsm/loaders/GLTFLoader.js");
            const gltf = await new GLTFLoader().loadAsync(modelUrl, (event) => {
              if (!disposed && event.total)
                setLoadProgress(
                  Math.min(100, Math.round((event.loaded / event.total) * 100)),
                );
            });
            if (disposed) {
              disposeBuildingObject(gltf.scene);
              return;
            }
            const namedPearl = gltf.scene.getObjectByName(
              pearlBlockoutNodeName,
            );
            let pearlVertexCount = 0;
            namedPearl?.traverse((child) => {
              const mesh = child as import("three").Mesh;
              pearlVertexCount +=
                mesh.geometry?.getAttribute("position")?.count || 0;
            });
            const simplePearlBlockout = Boolean(
              namedPearl && pearlVertexCount > 0 && pearlVertexCount <= 100,
            );
            const displayModel = namedPearl || gltf.scene;
            displayModel.removeFromParent();
            const configuredScale = number(config?.model_scale, 1);
            if (simplePearlBlockout) {
              displayModel.updateMatrixWorld(true);
              const rawSize = new THREE.Box3()
                .setFromObject(displayModel)
                .getSize(new THREE.Vector3());
              displayModel.scale.set(
                displayModel.scale.x *
                  ((width * configuredScale) / Math.max(0.001, rawSize.x)),
                displayModel.scale.y *
                  ((floorCount * floorHeight * configuredScale) /
                    Math.max(0.001, rawSize.y)),
                displayModel.scale.z *
                  ((depth * configuredScale) / Math.max(0.001, rawSize.z)),
              );
            } else {
              displayModel.scale.multiplyScalar(configuredScale);
            }
            displayModel.updateMatrixWorld(true);
            const sourceBox = new THREE.Box3().setFromObject(displayModel);
            const sourceCenter = sourceBox.getCenter(new THREE.Vector3());
            displayModel.position.x -= sourceCenter.x;
            displayModel.position.z -= sourceCenter.z;
            displayModel.position.y +=
              floorOffset - floorHeight / 2 - sourceBox.min.y;
            displayModel.updateMatrixWorld(true);
            displayModel.traverse((child) => {
              if ((child as import("three").Mesh).isMesh) {
                const mesh = child as import("three").Mesh;
                mesh.castShadow = false;
                mesh.receiveShadow = false;
              }
            });
            root.add(displayModel);
            loadedBounds = new THREE.Box3().setFromObject(displayModel);
            if (simplePearlBlockout) {
              const actualHeight = loadedBounds.getSize(new THREE.Vector3()).y;
              addPearlBlockoutFacade(
                loadedBounds,
                actualHeight / Math.max(1, floorCount),
              );
              setNotice(
                "Owner-supplied Pearl blockout with estimated facade enhancement; not verified architectural geometry.",
              );
            }
            renderer.domElement.setAttribute("data-model-loaded", "true");
            loadedModel = true;
          } catch (error) {
            console.warn("Owner building model could not be loaded", error);
            setNotice(
              "The verified model could not be loaded. Showing the illustrative representation.",
            );
          }
        }
        if (!loadedModel) addIllustrativeBuilding();

        const loadedSize = loadedBounds?.getSize(new THREE.Vector3());
        const selectionWidth = loadedSize?.x || width;
        const selectionDepth = loadedSize?.z || depth;
        const selectionFloorHeight = loadedSize
          ? loadedSize.y / Math.max(1, floorCount)
          : floorHeight;
        if (loadedSize) {
          ground.scale.setScalar(
            Math.max(1, Math.max(loadedSize.x, loadedSize.z) / 28),
          );
        }
        const selectionBaseY =
          loadedBounds?.min.y ?? floorOffset - floorHeight / 2;
        for (const floor of floors) {
          const level = number(floor.floor_number, 1);
          const material = new THREE.MeshStandardMaterial({
            color: 0x46c39a,
            emissive: 0x12382e,
            emissiveIntensity: 0.2,
            transparent: true,
            opacity: loadedModel ? 0.18 : 0.12,
            depthWrite: false,
          });
          const band = new THREE.Mesh(
            new THREE.BoxGeometry(
              selectionWidth * 1.04,
              selectionFloorHeight * 0.9,
              selectionDepth * 1.04,
            ),
            material,
          );
          band.position.y =
            selectionBaseY + (level - 0.5) * selectionFloorHeight;
          band.userData.floorId = floor.id;
          root.add(band);
          selectable.push(band);
          floorBands.set(floor.id, band);
          floorMaterials.set(floor.id, material);
        }
        root.rotation.y = rootRotation;
        root.updateMatrixWorld(true);

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const floorAt = (event: MouseEvent) => {
          const rect = renderer!.domElement.getBoundingClientRect();
          pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
          );
          raycaster.setFromCamera(pointer, camera);
          return String(
            raycaster.intersectObjects(selectable, false)[0]?.object.userData
              .floorId || "",
          );
        };
        const move = (event: Event) => {
          if (event instanceof MouseEvent) setHoveredFloorId(floorAt(event));
        };
        const leave = () => setHoveredFloorId("");
        const click = (event: Event) => {
          if (!(event instanceof MouseEvent)) return;
          const id = floorAt(event);
          if (id) onSelectFloor(id);
        };
        renderer.domElement.addEventListener("pointermove", move);
        renderer.domElement.addEventListener("pointerleave", leave);
        renderer.domElement.addEventListener("click", click);
        cleanups.push(() => {
          renderer?.domElement.removeEventListener("pointermove", move);
          renderer?.domElement.removeEventListener("pointerleave", leave);
          renderer?.domElement.removeEventListener("click", click);
        });

        let cameraAnimation:
          | {
              started: number;
              fromPosition: import("three").Vector3;
              toPosition: import("three").Vector3;
              fromTarget: import("three").Vector3;
              toTarget: import("three").Vector3;
            }
          | undefined;
        const fit = () => {
          cameraAnimation = undefined;
          const box = new THREE.Box3().setFromObject(root);
          const framing = fitBuildingCamera({
            min: box.min.toArray(),
            max: box.max.toArray(),
            aspect: camera.aspect,
            verticalFov: camera.fov,
          });
          const far = Math.max(
            framing.far,
            framing.maxDistance + box.getSize(new THREE.Vector3()).length(),
          );
          scene.fog = new THREE.Fog(0xe8eef1, framing.maxDistance, far);
          controls!.target.fromArray(framing.target);
          camera.position.fromArray(framing.position);
          camera.up.set(0, 1, 0);
          camera.near = Math.min(framing.near, framing.minDistance / 10);
          camera.far = far;
          controls!.minDistance = framing.minDistance;
          controls!.maxDistance = framing.maxDistance;
          needsRender = true;
          camera.updateProjectionMatrix();
          controls!.update();
          homePosition.copy(camera.position);
          homeTarget.copy(controls!.target);
        };
        const reset = () => {
          cameraAnimation = undefined;
          camera.position.copy(homePosition);
          controls!.target.copy(homeTarget);
          controls!.update();
        };
        const focusFloor = (floorId: string) => {
          const band = floorBands.get(floorId);
          if (!band) return;
          const center = band.getWorldPosition(new THREE.Vector3());
          const distance = Math.max(selectionWidth, selectionDepth) * 1.05;
          cameraAnimation = {
            started: performance.now(),
            fromPosition: camera.position.clone(),
            toPosition: new THREE.Vector3(
              center.x + distance,
              center.y + selectionFloorHeight * 1.7,
              center.z + distance,
            ),
            fromTarget: controls!.target.clone(),
            toTarget: center,
          };
        };
        actions.current = { reset, fit, focusFloor };
        fit();

        resize = new ResizeObserver(() => {
          if (!host.current || !renderer) return;
          const rect = host.current.getBoundingClientRect();
          setRendererSize(Math.max(1, rect.width), Math.max(1, rect.height));
          camera.aspect = Math.max(1, rect.width) / Math.max(1, rect.height);
          fit();
        });
        resize.observe(host.current);
        const render = () => {
          if (disposed || !renderer) return;
          for (const [id, material] of floorMaterials) {
            const active =
              id === selectedRef.current || id === hoveredRef.current;
            const opacity = active ? 0.62 : loadedModel ? 0.18 : 0.12;
            if (material.opacity !== opacity) needsRender = true;
            material.opacity = opacity;
            material.emissiveIntensity = active ? 1.1 : 0.2;
          }
          if (cameraAnimation) {
            needsRender = true;
            const elapsed = Math.min(
              1,
              (performance.now() - cameraAnimation.started) / 650,
            );
            const progress = 1 - Math.pow(1 - elapsed, 3);
            camera.position.lerpVectors(
              cameraAnimation.fromPosition,
              cameraAnimation.toPosition,
              progress,
            );
            controls!.target.lerpVectors(
              cameraAnimation.fromTarget,
              cameraAnimation.toTarget,
              progress,
            );
            if (elapsed === 1) cameraAnimation = undefined;
          }
          controls!.update();
          if (needsRender) {
            renderer.render(scene, camera);
            needsRender = false;
          }
          frame = requestAnimationFrame(render);
        };
        render();
        setPhase("ready");
      } catch (error) {
        console.warn("Interactive building renderer unavailable", error);
        if (!disposed) setPhase("fallback");
      }
    })();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resize?.disconnect();
      controls?.dispose();
      cleanups.forEach((cleanup) => cleanup());
      renderer?.dispose();
      actions.current = null;
    };
  }, [sceneKey]);

  return (
    <section
      className="building-3d"
      data-selected-floor-id={selectedFloorId || undefined}
      aria-label={t("Interactive building exterior")}
    >
      <div ref={host} className="building-3d-stage">
        {phase === "loading" && (
          <p role="status">
            {t("Loading interactive building")}
            {loadProgress ? t(" {{value0}}%", { value0: loadProgress }) : ""}…
          </p>
        )}
        {phase !== "fallback" ? (
          <canvas
            ref={canvas}
            data-testid="building-3d-canvas"
            aria-label={t("Interactive 3D representation of {{value0}}", {
              value0: building.name,
            })}
          />
        ) : (
          <div
            className="building-3d-fallback"
            role="img"
            aria-label={t("Building diagram fallback")}
          >
            {Array.from(
              { length: floorCount },
              (_, index) => floorCount - index,
            ).map((level) => {
              const floor = floors.find(
                (candidate) => number(candidate.floor_number, 0) === level,
              );
              return (
                <button
                  key={level}
                  disabled={!floor}
                  aria-pressed={floor?.id === selectedFloorId}
                  onClick={() => floor && onSelectFloor(floor.id)}
                >
                  {floor
                    ? floorDisplayName(floor)
                    : t("Floor {{value0}}", { value0: level })}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {!immersive && (
        <div className="building-3d-caption">
          <div>
            <strong>
              {modelSource === "bundled" && modelUrl
                ? t("ConnectLabs building model")
                : modelSource === "preview" && modelUrl
                  ? t("Admin building model preview")
                  : modelUrl
                    ? t("Owner-approved building model")
                    : t("Illustrative building representation")}
            </strong>
            <span>
              {modelSource === "bundled" && modelUrl
                ? t(
                    "Approximate exterior model; building details require owner verification.",
                  )
                : modelSource === "preview" && modelUrl
                  ? t(
                      "Preview only; saving and explicit owner approval are still required.",
                    )
                  : modelUrl
                    ? t(
                        "Interactive model uploaded and approved by the building owner.",
                      )
                    : t(
                        "Approximate massing and floor divisions; not verified architectural geometry.",
                      )}
            </span>
            {notice && <span role="status">{t(notice)}</span>}
          </div>
          <div className="building-floor-selector">
            {floors.map((floor) => (
              <button
                key={floor.id}
                aria-pressed={floor.id === selectedFloorId}
                onMouseEnter={() => setHoveredFloorId(floor.id)}
                onMouseLeave={() => setHoveredFloorId("")}
                onFocus={() => setHoveredFloorId(floor.id)}
                onClick={() => onSelectFloor(floor.id)}
              >
                {floorDisplayName(floor)}
              </button>
            ))}
          </div>
        </div>
      )}
      {displayFloor && !immersive && (
        <div className="building-floor-callout" role="status">
          <div>
            <span>{t("SELECTED FLOOR")}</span>
            <strong>{floorDisplayName(displayFloor)}</strong>
          </div>
          <button
            className="button primary"
            onClick={() => onEnterFloor(displayFloor.id)}
          >
            {t("Enter ConnectLabs")}
          </button>
        </div>
      )}
    </section>
  );
}
