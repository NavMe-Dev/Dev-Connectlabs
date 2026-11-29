import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Texture,
} from "three";
import { BuildingSoftwareRenderer } from "./building-software-renderer";

function canvasFixture() {
  let output: ImageData | undefined;
  let source: { pixels: Uint8ClampedArray } | undefined;
  vi.stubGlobal("document", {
    createElement: () => ({
      width: 1,
      height: 1,
      style: {},
      getContext: () => ({
        createImageData: (width: number, height: number) =>
          ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          }) as ImageData,
        putImageData: (image: ImageData) => {
          output = image;
        },
        drawImage: (image: typeof source) => {
          source = image;
        },
        getImageData: () => ({ data: source!.pixels }),
      }),
    }),
  });
  const renderer = new BuildingSoftwareRenderer();
  renderer.setSize(16, 16);
  return {
    renderer,
    pixel: (x: number, y: number) => [
      ...output!.data.slice(
        (y * output!.width + x) * 4,
        (y * output!.width + x) * 4 + 4,
      ),
    ],
    allPixels: () => output!.data,
  };
}

function triangle(z: number, material: MeshBasicMaterial) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([-0.8, -0.8, z, 0.8, -0.8, z, 0, 0.8, z], 3),
  );
  geometry.setIndex([0, 1, 2]);
  return new Mesh(geometry, material);
}

function camera() {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.set(0, 0, 3);
  camera.lookAt(0, 0, 0);
  return camera;
}

afterEach(() => vi.unstubAllGlobals());

describe("software building renderer", () => {
  it.each([false, true])(
    "uses depth instead of submission order for overlapping opaque faces (near first: %s)",
    (nearFirst) => {
      const fixture = canvasFixture();
      const scene = new Scene();
      const near = triangle(0.5, new MeshBasicMaterial({ color: 0xff0000 }));
      const far = triangle(0, new MeshBasicMaterial({ color: 0x0000ff }));
      scene.add(...(nearFirst ? [near, far] : [far, near]));
      fixture.renderer.render(scene, camera());
      const [red, green, blue, alpha] = fixture.pixel(8, 8);
      expect(red).toBeGreaterThan(200);
      expect(green).toBe(0);
      expect(blue).toBe(0);
      expect(alpha).toBe(255);
    },
  );

  it("keeps transparent floor bands behind a nearer facade from painting over it", () => {
    const fixture = canvasFixture();
    const scene = new Scene();
    scene.add(
      triangle(
        0,
        new MeshBasicMaterial({
          color: 0x0000ff,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
        }),
      ),
    );
    scene.add(triangle(0.5, new MeshBasicMaterial({ color: 0xff0000 })));
    fixture.renderer.render(scene, camera());
    expect(fixture.pixel(8, 8)[0]).toBeGreaterThan(200);
    expect(fixture.pixel(8, 8)[2]).toBe(0);
  });

  it("clips a triangle crossing the near plane rather than dropping it or filling the screen", () => {
    const fixture = canvasFixture();
    const scene = new Scene();
    const mesh = triangle(0, new MeshBasicMaterial({ color: 0xff0000 }));
    mesh.geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0.8, 1.5, -1, -0.8, 0, 1, -0.8, 0], 3),
    );
    scene.add(mesh);
    const viewpoint = new PerspectiveCamera(60, 1, 1, 5);
    viewpoint.position.set(0, 0, 2);
    viewpoint.lookAt(0, 0, 0);
    fixture.renderer.render(scene, viewpoint);
    expect(fixture.pixel(8, 8)[0]).toBeGreaterThan(200);
    expect(fixture.pixel(8, 8)[1]).toBe(0);
    expect(fixture.pixel(8, 0)[1]).toBeGreaterThan(100);
  });

  it("reads embedded texture pixels while leaving the source texture and geometry intact", () => {
    const fixture = canvasFixture();
    const image = {
      width: 1,
      height: 1,
      pixels: new Uint8ClampedArray([0, 255, 0, 255]),
    };
    const texture = new Texture(image as unknown as HTMLImageElement);
    const mesh = triangle(
      0,
      new MeshBasicMaterial({ color: 0xffffff, map: texture }),
    );
    const original = mesh.geometry.getAttribute("position").array.slice();
    const scene = new Scene();
    scene.add(mesh);
    fixture.renderer.render(scene, camera());
    const [red, green, blue] = fixture.pixel(8, 8);
    expect(red).toBe(0);
    expect(green).toBeGreaterThan(200);
    expect(blue).toBe(0);
    expect(mesh.geometry.getAttribute("position").array).toEqual(original);
    expect(texture.image).toBe(image);
  });

  it("caps raster memory for large displays", () => {
    const fixture = canvasFixture();
    fixture.renderer.setSize(3840, 2160);
    expect(
      fixture.renderer.domElement.width * fixture.renderer.domElement.height,
    ).toBeLessThanOrEqual(901000);
  });
});
