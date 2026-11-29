import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Build-time utility only. Requires Python 3 + Pillow (including WebP support).
// Originals are retained and the application does not need Python at runtime.
const root = fileURLToPath(new URL("../", import.meta.url));
const result = spawnSync(
  "python3",
  [
    "-c",
    `
from pathlib import Path
from shutil import copyfile
from PIL import Image, ImageOps, features

if not features.check('webp'):
    raise SystemExit('Pillow was built without WebP support.')

output = Path('public/images/responsive')
output.mkdir(parents=True, exist_ok=True)
assets = [
    ('reception', Path('src/assets/reception-landing.png'), [480, 960, 1440, 1672], 100, True),
    ('pearl-l7', Path('public/blueprints/pearl-l7.webp'), [960, 1600, 2560, 4536], 100, True),
    ('navme', Path('src/assets/navme-logo.png'), [48, 96, 192], 92, True),
]
for name, source, widths, quality, lossless in assets:
    original = ImageOps.exif_transpose(Image.open(source))
    for width in widths:
        if width > original.width:
            raise SystemExit(f'Refusing to upscale {source} to {width}px.')
        destination = output / f'{name}-{width}.webp'
        if source.suffix == '.webp' and width == original.width:
            copyfile(source, destination)
        else:
            height = round(original.height * width / original.width)
            resized = original.resize((width, height), Image.Resampling.LANCZOS)
            resized.save(destination, 'WEBP', quality=quality, lossless=lossless, method=6)
        print(f'{destination}: {destination.stat().st_size:,} bytes')
`,
  ],
  { cwd: root, stdio: "inherit" },
);
if (result.error) {
  process.stderr.write(
    `Responsive image generation failed: ${result.error.message}\n`,
  );
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);
const crops = spawnSync(
  process.execPath,
  [fileURLToPath(new URL("./generate-reception-crops.mjs", import.meta.url))],
  { cwd: root, stdio: "inherit" },
);
if (crops.error) throw crops.error;
process.exit(crops.status ?? 1);
