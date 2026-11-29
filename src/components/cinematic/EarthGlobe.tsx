import { useEffect, useRef } from "react";
import { t, useTranslation } from "../../i18n";
import * as THREE from "three";
import { PEARL_LOCATION, smooth } from "./sequence";

// SphereGeometry's equirectangular UV convention, Greenwich on +X.
function geographicPoint(latitude: number, longitude: number, radius = 1) {
  const lat = THREE.MathUtils.degToRad(latitude);
  const lon = THREE.MathUtils.degToRad(longitude);
  return new THREE.Vector3(
    Math.cos(lat) * Math.cos(lon),
    Math.sin(lat),
    -Math.cos(lat) * Math.sin(lon),
  ).multiplyScalar(radius);
}

export default function EarthGlobe({
  elapsed,
  onFailure,
}: {
  elapsed: number;
  onFailure: () => void;
}) {
  useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const time = useRef(elapsed);
  time.current = elapsed;
  const failure = useRef(onFailure);
  failure.current = onFailure;
  useEffect(() => {
    if (!host.current) return;
    let disposed = false;
    let needsRender = true;
    let textureReady = false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: "low-power",
      });
    } catch {
      failure.current();
      return;
    }
    const container = host.current;
    // Never expose an untextured white sphere or a cleared drawing buffer.
    renderer.setClearColor(0x0b1420, 1);
    renderer.domElement.style.visibility = "hidden";
    container.dataset.ready = "false";
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    const geometry = new THREE.SphereGeometry(1, 64, 32);
    const material = new THREE.MeshPhongMaterial({
      color: 0x19334a,
      shininess: 8,
    });
    const earth = new THREE.Mesh(geometry, material);
    scene.add(earth);
    const texture = new THREE.TextureLoader().load(
      "/cinematic/earth.jpg",
      (loaded) => {
        if (disposed) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = THREE.SRGBColorSpace;
        material.map = loaded;
        material.color.set(0xffffff);
        textureReady = true;
        material.needsUpdate = true;
        needsRender = true;
      },
      undefined,
      () => {
        if (!disposed) failure.current();
      },
    );
    const glowMaterial = new THREE.ShaderMaterial({
      uniforms: {},
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader:
        "varying vec3 n; varying vec3 v; void main(){vec4 p=modelViewMatrix*vec4(position,1.0); n=normalize(normalMatrix*normal);v=normalize(-p.xyz);gl_Position=projectionMatrix*p;}",
      fragmentShader:
        "varying vec3 n; varying vec3 v; void main(){float a=pow(max(0.0,1.0-abs(dot(n,v))),3.0);gl_FragColor=vec4(0.2,0.55,1.0,a*0.55);}",
    });
    const atmosphere = new THREE.Mesh(geometry, glowMaterial);
    atmosphere.scale.setScalar(1.04);
    scene.add(atmosphere);
    scene.add(new THREE.AmbientLight(0xffffff, 1.5));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2);
    sun.position.set(0, 4, 5);
    scene.add(sun);
    const pinGeometry = new THREE.SphereGeometry(0.012, 12, 8);
    const pinMaterial = new THREE.MeshBasicMaterial({ color: "#F36B21" });
    const pin = new THREE.Mesh(pinGeometry, pinMaterial);
    pin.position.copy(
      geographicPoint(PEARL_LOCATION.lat, PEARL_LOCATION.lng, 1.012),
    );
    scene.add(pin);
    const starsGeometry = new THREE.BufferGeometry();
    const points: number[] = [];
    for (let i = 0; i < 350; i++) {
      const a = i * 2.399963,
        y = 1 - (i / 349) * 2,
        r = Math.sqrt(1 - y * y);
      points.push(12 * r * Math.cos(a), 12 * y, 12 * r * Math.sin(a));
    }
    starsGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(points, 3),
    );
    const starsMaterial = new THREE.PointsMaterial({
      color: 0xc3d9ee,
      size: 0.018,
    });
    scene.add(new THREE.Points(starsGeometry, starsMaterial));
    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      renderer.setSize(width, height);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      needsRender = true;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    let frame = 0;
    let previous = -1;
    const render = () => {
      frame = requestAnimationFrame(render);
      if (!textureReady || (time.current === previous && !needsRender)) return;
      needsRender = false;
      previous = time.current;
      const approach = smooth(time.current / 6000);
      const direction = geographicPoint(
        22 + (PEARL_LOCATION.lat - 22) * approach,
        -20 + (PEARL_LOCATION.lng + 20) * approach,
      );
      camera.position.copy(
        direction.multiplyScalar(
          (camera.aspect < 1 ? 6.7 : 3.8) * (1 - approach) + 1.65 * approach,
        ),
      );
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      renderer.domElement.style.visibility = "visible";
      container.dataset.ready = "true";
    };
    const lost = (event: Event) => {
      event.preventDefault();
      renderer.domElement.style.visibility = "hidden";
      failure.current();
    };
    renderer.domElement.addEventListener("webglcontextlost", lost);
    render();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", lost);
      texture.dispose();
      geometry.dispose();
      material.dispose();
      glowMaterial.dispose();
      pinGeometry.dispose();
      pinMaterial.dispose();
      starsGeometry.dispose();
      starsMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);
  return (
    <div
      className="arrival-renderer"
      ref={host}
      aria-label={t("Earth approaching Charlotte")}
      role="img"
    />
  );
}
