import {
  Color,
  Matrix3,
  Matrix4,
  Vector3,
  Vector4,
  RepeatWrapping,
  MirroredRepeatWrapping,
  type Camera,
  type Material,
  type Mesh,
  type Scene,
  type Texture,
} from "three";

type Vertex = {
  x: number;
  y: number;
  z: number;
  w: number;
  u: number;
  v: number;
  light: number;
};
type Surface = Material & {
  color?: Color;
  emissive?: Color;
  emissiveIntensity?: number;
  map?: Texture;
};
type Pixels = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  matrix: Matrix3;
};
type Triangle = { vertices: Vertex[]; material: Surface; depth: number };
const fields = ["x", "y", "z", "w", "u", "v", "light"] as const;
const lightDirection = new Vector3(8, 15, 10).normalize();

// Clip homogeneous coordinates before dividing by W; this also handles a
// building intersecting the near plane while the visitor zooms or orbits.
function clip(vertices: Vertex[], distance: (vertex: Vertex) => number) {
  const result: Vertex[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % vertices.length];
    const da = distance(a),
      db = distance(b);
    if (da >= 0) result.push(a);
    if (da >= 0 !== db >= 0) {
      const amount = da / (da - db);
      const intersection = {} as Vertex;
      for (const field of fields)
        intersection[field] = a[field] + amount * (b[field] - a[field]);
      result.push(intersection);
    }
  }
  return result;
}

function wrap(value: number, mode: number) {
  if (mode === RepeatWrapping) return value - Math.floor(value);
  if (mode === MirroredRepeatWrapping) {
    const repeated = value - Math.floor(value);
    return Math.abs(Math.floor(value)) % 2 ? 1 - repeated : repeated;
  }
  return Math.max(0, Math.min(1, value));
}

/** Depth-buffered rendering of the exterior's static meshes without WebGL.
 * Uses the original positions, UVs and embedded images; no source data changes.
 * Lighting is diffuse rather than the GPU renderer's physical glass shading.
 */
export class BuildingSoftwareRenderer {
  readonly domElement = document.createElement("canvas");
  outputColorSpace = "srgb";
  private context = this.domElement.getContext("2d");
  private background = new Color(0xe8eef1);
  private alpha = 1;
  private pixels!: ImageData;
  private depth!: Float32Array;
  private texturePixels = new WeakMap<Texture, Pixels | null>();

  constructor() {
    if (!this.context) throw new Error("Canvas rendering is unavailable.");
    this.setSize(1, 1);
  }

  setClearColor(color: Color, alpha: number) {
    this.background.copy(color);
    this.alpha = alpha;
  }

  setSize(width: number, height: number, updateStyle = false) {
    const scale = Math.min(1, Math.sqrt(900000 / Math.max(1, width * height)));
    this.domElement.width = Math.max(1, Math.round(width * scale));
    this.domElement.height = Math.max(1, Math.round(height * scale));
    if (updateStyle) {
      this.domElement.style.width = `${width}px`;
      this.domElement.style.height = `${height}px`;
    }
    this.pixels = this.context!.createImageData(
      this.domElement.width,
      this.domElement.height,
    );
    this.depth = new Float32Array(
      this.domElement.width * this.domElement.height,
    );
  }

  private texture(texture: Texture): Pixels | null {
    if (this.texturePixels.has(texture))
      return this.texturePixels.get(texture)!;
    let result: Pixels | null = null;
    try {
      const image = texture.image as CanvasImageSource & {
        width: number;
        height: number;
      };
      if (image?.width && image.height) {
        const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        result = {
          data: context.getImageData(0, 0, canvas.width, canvas.height).data,
          width: canvas.width,
          height: canvas.height,
          matrix: texture.matrixAutoUpdate
            ? new Matrix3().setUvTransform(
                texture.offset.x,
                texture.offset.y,
                texture.repeat.x,
                texture.repeat.y,
                texture.rotation,
                texture.center.x,
                texture.center.y,
              )
            : texture.matrix.clone(),
        };
      }
    } catch {
      // A cross-origin image can prohibit CPU pixel reads. Its material color
      // remains usable, and the rest of the actual mesh still renders.
    }
    this.texturePixels.set(texture, result);
    return result;
  }

  private triangle(vertices: Vertex[], material: Surface) {
    const clipped = clip(
      clip(vertices, (p) => p.z + p.w),
      (p) => p.w - p.z,
    );
    for (let i = 1; i < clipped.length - 1; i++)
      this.rasterize([clipped[0], clipped[i], clipped[i + 1]], material);
  }

  private rasterize(vertices: Vertex[], material: Surface) {
    const width = this.domElement.width,
      height = this.domElement.height;
    if (
      vertices.some(
        (p) => !fields.every((key) => Number.isFinite(p[key])) || p.w <= 0,
      )
    )
      return;
    const points = vertices.map((p) => ({
      ...p,
      x: ((p.x / p.w + 1) * width) / 2,
      y: ((1 - p.y / p.w) * height) / 2,
      z: p.z / p.w,
    }));
    const [a, b, c] = points;
    const area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(area) < 1e-8) return;
    const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))),
      maxX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))),
      maxY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    const color = (material.color || new Color(1, 1, 1))
      .clone()
      .convertLinearToSRGB();
    const emissive = (material.emissive || new Color(0x000000))
      .clone()
      .convertLinearToSRGB()
      .multiplyScalar(material.emissiveIntensity ?? 1);
    const image = material.map ? this.texture(material.map) : null;
    const data = this.pixels.data;
    const invA = 1 / a.w,
      invB = 1 / b.w,
      invC = 1 / c.w;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const wa =
          ((b.y - c.y) * (x + 0.5 - c.x) + (c.x - b.x) * (y + 0.5 - c.y)) /
          area;
        const wb =
          ((c.y - a.y) * (x + 0.5 - c.x) + (a.x - c.x) * (y + 0.5 - c.y)) /
          area;
        const wc = 1 - wa - wb;
        if (wa < -1e-7 || wb < -1e-7 || wc < -1e-7) continue;
        const z = wa * a.z + wb * b.z + wc * c.z;
        const index = y * width + x;
        if (z >= this.depth[index] || z < -1 || z > 1) continue;
        const denominator = wa * invA + wb * invB + wc * invC;
        const pa = (wa * invA) / denominator,
          pb = (wb * invB) / denominator,
          pc = (wc * invC) / denominator;
        let tr = 1,
          tg = 1,
          tb = 1,
          alpha = material.opacity;
        if (image && material.map) {
          const uv = image.matrix.elements;
          const u = pa * a.u + pb * b.u + pc * c.u,
            v = pa * a.v + pb * b.v + pc * c.v;
          const tx = wrap(uv[0] * u + uv[3] * v + uv[6], material.map.wrapS);
          let ty = wrap(uv[1] * u + uv[4] * v + uv[7], material.map.wrapT);
          if (material.map.flipY) ty = 1 - ty;
          const offset =
            (Math.min(image.height - 1, Math.floor(ty * image.height)) *
              image.width +
              Math.min(image.width - 1, Math.floor(tx * image.width))) *
            4;
          tr = image.data[offset] / 255;
          tg = image.data[offset + 1] / 255;
          tb = image.data[offset + 2] / 255;
          alpha *= image.data[offset + 3] / 255;
        }
        if (alpha < material.alphaTest) continue;
        if (!material.transparent) alpha = 1;
        if (alpha <= 0) continue;
        const light = pa * a.light + pb * b.light + pc * c.light;
        const offset = index * 4;
        const red = Math.min(255, (color.r * tr * light + emissive.r) * 255);
        const green = Math.min(255, (color.g * tg * light + emissive.g) * 255);
        const blue = Math.min(255, (color.b * tb * light + emissive.b) * 255);
        data[offset] = red * alpha + data[offset] * (1 - alpha);
        data[offset + 1] = green * alpha + data[offset + 1] * (1 - alpha);
        data[offset + 2] = blue * alpha + data[offset + 2] * (1 - alpha);
        data[offset + 3] =
          (alpha + (data[offset + 3] / 255) * (1 - alpha)) * 255;
        if (material.depthWrite) this.depth[index] = z;
      }
    }
  }

  render(scene: Scene, camera: Camera) {
    const color = this.background.clone().convertLinearToSRGB();
    const packed =
      Math.round(color.r * 255) |
      (Math.round(color.g * 255) << 8) |
      (Math.round(color.b * 255) << 16) |
      (Math.round(this.alpha * 255) << 24);
    new Uint32Array(this.pixels.data.buffer).fill(packed);
    this.depth.fill(Infinity);
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    const viewProjection = new Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    const transparent: Triangle[] = [];
    scene.traverseVisible((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const geometry = mesh.geometry,
        positions = geometry.getAttribute("position");
      if (!positions) return;
      const normals = geometry.getAttribute("normal"),
        uvs = geometry.getAttribute("uv");
      const transform = new Matrix4().multiplyMatrices(
        viewProjection,
        mesh.matrixWorld,
      );
      const normalTransform = new Matrix3().getNormalMatrix(mesh.matrixWorld);
      const normal = new Vector3(),
        projected = new Vector4();
      const vertices: Vertex[] = [];
      for (let i = 0; i < positions.count; i++) {
        projected
          .set(positions.getX(i), positions.getY(i), positions.getZ(i), 1)
          .applyMatrix4(transform);
        const light = normals
          ? 0.58 +
            0.42 *
              Math.max(
                0,
                normal
                  .fromBufferAttribute(normals, i)
                  .applyMatrix3(normalTransform)
                  .normalize()
                  .dot(lightDirection),
              )
          : 0.85;
        vertices.push({
          x: projected.x,
          y: projected.y,
          z: projected.z,
          w: projected.w,
          u: uvs?.getX(i) || 0,
          v: uvs?.getY(i) || 0,
          light,
        });
      }
      const index = geometry.index;
      const count = index?.count || positions.count;
      const groups = geometry.groups.length
        ? geometry.groups
        : [{ start: 0, count, materialIndex: 0 }];
      for (const group of groups) {
        const material = (
          Array.isArray(mesh.material)
            ? mesh.material[group.materialIndex || 0]
            : mesh.material
        ) as Surface;
        if (!material || !material.visible) continue;
        const start = Math.max(group.start, geometry.drawRange.start);
        const end = Math.min(
          count,
          group.start + group.count,
          geometry.drawRange.start + geometry.drawRange.count,
        );
        for (let i = start; i + 2 < end; i += 3) {
          const triangle = [0, 1, 2].map(
            (offset) => vertices[index ? index.getX(i + offset) : i + offset],
          );
          if (material.transparent)
            transparent.push({
              vertices: triangle,
              material,
              depth: triangle.reduce(
                (sum, vertex) => sum + vertex.z / vertex.w,
                0,
              ),
            });
          else this.triangle(triangle, material);
        }
      }
    });
    transparent.sort((a, b) => b.depth - a.depth);
    for (const triangle of transparent)
      this.triangle(triangle.vertices, triangle.material);
    this.context!.putImageData(this.pixels, 0, 0);
  }

  dispose() {
    this.texturePixels = new WeakMap();
    this.domElement.width = this.domElement.height = 1;
    this.depth = new Float32Array(0);
  }
}
