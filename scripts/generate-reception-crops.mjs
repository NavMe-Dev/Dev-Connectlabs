import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Build-time asset optimization, not a different image or lower-resolution
// preview. Each output is an exact center window of the existing source.
const result = spawnSync(
  "python3",
  [
    "-c",
    `
from pathlib import Path
from PIL import Image, ImageChops

source = Image.open('public/images/responsive/reception-1672.webp').convert('RGB')
assert source.size == (1672, 941)
for width in (472, 568, 1520):
    left = (source.width - width) // 2
    crop = source.crop((left, 0, left + width, source.height))
    destination = Path(f'public/images/responsive/reception-crop-{width}.webp')
    crop.save(destination, 'WEBP', lossless=True, quality=100, method=6)
    decoded = Image.open(destination).convert('RGB')
    assert decoded.size == crop.size
    assert ImageChops.difference(crop, decoded).getbbox() is None
    print(f'{destination}: {destination.stat().st_size:,} bytes; exact source pixels')
`,
  ],
  { cwd: fileURLToPath(new URL("../", import.meta.url)), stdio: "inherit" },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
