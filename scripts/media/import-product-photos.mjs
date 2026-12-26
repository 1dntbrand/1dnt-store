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
 * `widen` is for a whole product on a plain backdrop: the gallery's 4:5 frame
 * would cut its ends off, so the backdrop at both sides is stretched until
 * the whole shot is 4:5. The product itself stays as it is.
 * `deepen` is for a black product lit until it looks grey: everything darker
 * than the backdrop gets darker, so black reads as black again.
 * `warmBackdrop` gives a cold backdrop the warm grey of the other studio
 * shots; coloured straps keep their colour.
 */
const adjustments = {
  dscf5761: { rotate: -90 },
  dscf5823: { left: 0.21 },
  dscf5854: { left: 0.12 },
  dscf6949: { widen: true },
  dscf6998: { widen: true },
  dscf7044: { widen: true },
  dscf7101: { widen: true },
  dscf7160: { widen: true },
  dscf7231: { widen: true },
  dscf7273: { widen: true },
  dscf7321: { widen: true },
  dscf7360: { deepen: true },
  dscf7461: { widen: true, warmBackdrop: true },
  dscf7476: { widen: true, warmBackdrop: true },
  dscf7536: { widen: true, warmBackdrop: true },
  dscf7577: { widen: true, deepen: true },
  dscf7589: { widen: true, deepen: true },
  dscf7595: { widen: true, warmBackdrop: true },
};

/** Stretches the outer 7% at each side of an upright shot to make it 4:5. */
async function widen(photo) {
  const { data, info } = await photo
    .resize(2000, 2000, { fit: "inside" })
    .png()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const edge = Math.round(width * 0.07);
  const added = Math.round((height * 0.8 - width) / 2);
  const side = (left) =>
    sharp(data)
      .extract({ left, top: 0, width: edge, height })
      .resize(edge + added, height, { fit: "fill" })
      .png()
      .toBuffer();
  const middle = await sharp(data)
    .extract({ left: edge, top: 0, width: width - edge * 2, height })
    .png()
    .toBuffer();
  return sharp({
    create: {
      width: width + added * 2,
      height,
      channels: 3,
      background: "#fff",
    },
  }).composite([
    { input: await side(0), left: 0, top: 0 },
    { input: middle, left: edge + added, top: 0 },
    { input: await side(width - edge), left: width + added - edge, top: 0 },
  ]);
}

/** Repaints a shot pixel by pixel: `change` gets and returns [r, g, b]. */
async function repaint(photo, change) {
  const { data, info } = await photo
    .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let at = 0; at < data.length; at += 3) {
    const pixel = change([data[at], data[at + 1], data[at + 2]]);
    for (let channel = 0; channel < 3; channel++)
      data[at + channel] = Math.min(255, Math.round(pixel[channel]));
  }
  const { width, height } = info;
  return sharp(data, { raw: { width, height, channels: 3 } });
}

const brightness = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Tones below the backdrop's (about 172) sink; lighter ones stay. */
function deepen(pixel) {
  const light = brightness(pixel);
  if (light === 0 || light >= 172) return pixel;
  const share = (light / 172) ** 0.45;
  return pixel.map((value) => value * share);
}

/** The backdrop of the leash shots: its red, green and blue by brightness. */
const warmGrey = [1.011, 1, 0.972];

/** Greys take the warm tint in full, clearly coloured pixels not at all. */
function warmBackdrop(pixel) {
  const high = Math.max(...pixel);
  const saturation = high ? (high - Math.min(...pixel)) / high : 0;
  const grey = Math.min(1, Math.max(0, (0.26 - saturation) / 0.12));
  const light = brightness(pixel);
  return pixel.map(
    (value, channel) => value * (1 - grey) + light * warmGrey[channel] * grey,
  );
}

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
  const fix = adjustments[name] ?? {};
  const { rotate = 0, left } = fix;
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
  // A composite is drawn after a resize, so the widened shot is flattened.
  if (fix.widen) photo = sharp(await (await widen(photo)).png().toBuffer());
  if (fix.deepen) photo = await repaint(photo, deepen);
  if (fix.warmBackdrop) photo = await repaint(photo, warmBackdrop);
  await photo
    .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80, effort: 6 })
    .toFile(target);
  bytes += (await stat(target)).size;
}

console.log(
  `${written.size} photos → ${output} (${(bytes / 1024 / 1024).toFixed(1)} MB)`,
);
