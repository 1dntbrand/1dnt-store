// Turns a folder of shoot photos into web-ready product photos.
// Run: node scripts/media/import-product-photos.mjs <folder with the shoot>
//
// Every JPEG in the folder and its subfolders becomes
// public/assets/products/<file name>.webp, at most 2000 px on the long side.
// The same shot in two folders is written once. List the new files in
// src/features/storefront/data/product-photos.ts, then rebuild the blurred
// previews: node scripts/media/generate-image-placeholders.mjs
import { mkdir, readdir, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import sharp from "sharp";

const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/media/import-product-photos.mjs <folder>");
  process.exit(1);
}
const output = join(process.cwd(), "public/assets/products");
await mkdir(output, { recursive: true });

/**
 * Fixes for single shots: a turn the file lacks, or an upright 4:5 cut of a
 * landscape shot. `left` is where the cut starts, as a share of the width.
 */
const adjustments = {
  dscf5761: { rotate: -90 },
  dscf5823: { left: 0.21 },
  dscf5854: { left: 0.12 },
  dscf6195: { left: 0.17 },
};

const files = (await readdir(source, { recursive: true }))
  .filter((name) => /\.jpe?g$/i.test(name))
  .sort();
const written = new Set();
let bytes = 0;

for (const file of files) {
  const name = basename(file, extname(file)).toLowerCase();
  if (written.has(name)) continue;
  written.add(name);
  const target = join(output, `${name}.webp`);
  const { rotate = 0, left } = adjustments[name] ?? {};
  // A turn needs the upright pixels first; a lossless step keeps the quality.
  let photo = rotate
    ? sharp(await sharp(join(source, file)).rotate().png().toBuffer()).rotate(
        rotate,
      )
    : sharp(join(source, file)).rotate();
  if (left !== undefined) {
    const { width, height } = await photo.metadata();
    const cut = Math.round(height * 0.8);
    photo = photo.extract({
      left: Math.min(width - cut, Math.round(width * left)),
      top: 0,
      width: cut,
      height,
    });
  }
  await photo
    .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80, effort: 6 })
    .toFile(target);
  bytes += (await stat(target)).size;
}

console.log(
  `${written.size} photos → ${output} (${(bytes / 1024 / 1024).toFixed(1)} MB)`,
);
