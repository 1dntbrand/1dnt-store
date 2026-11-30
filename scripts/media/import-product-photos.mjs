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
  await sharp(join(source, file))
    .rotate()
    .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80, effort: 6 })
    .toFile(target);
  bytes += (await stat(target)).size;
}

console.log(
  `${written.size} photos → ${output} (${(bytes / 1024 / 1024).toFixed(1)} MB)`,
);
