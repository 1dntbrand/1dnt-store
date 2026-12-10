// Builds the link preview picture and the app icons.
// Run: node scripts/media/generate-brand-images.mjs
//
// The preview goes where src/config/seo.config.ts points (ogImage.path, in
// public/); its alt text lives in that config too. The icons go to src/app
// (Next.js file conventions).
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

const app = join(process.cwd(), "src/app");
const { seoConfig } = await import(
  pathToFileURL(join(process.cwd(), "src/config/seo.config.ts")).href
);
const preview = join(process.cwd(), "public", seoConfig.ogImage.path);
const INK = "#252622";
const PAPER = "#f7f4ed";
const MUTED = "#56594d";

/* Link preview: brand statement on the left, Tyubik on the right. */
const photo = await sharp(join(process.cwd(), "public/assets/tyubik-hero.jpg"))
  .rotate()
  .extract({ left: 0, top: 300, width: 1152, height: 1240 })
  .resize(560, 630, { fit: "cover", position: "centre" })
  .toBuffer();

const copy =
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="${PAPER}"/>
<g font-family="Arial, Helvetica, sans-serif" fill="${INK}">
  <text x="72" y="104" font-size="30" font-weight="700" letter-spacing="-1">1D</text>
  <text x="72" y="132" font-size="30" font-weight="700" letter-spacing="-1">NT</text>
  <rect x="124" y="82" width="1.5" height="54" fill="#d5d4cd"/>
  <text x="142" y="117" font-size="17" font-weight="600" letter-spacing="2.4">ONE IDENTITY</text>
  <text x="68" y="300" font-size="76" letter-spacing="-4">Your dog.</text>
  <text x="68" y="384" font-size="76" letter-spacing="-4">Your style.</text>
  <text x="66" y="470" font-size="82" font-family="Georgia, serif" font-style="italic" letter-spacing="-3">One identity.</text>
  <text x="72" y="548" font-size="22" fill="${MUTED}">Handmade BioThane® collars, leashes and harnesses</text>
</g>
</svg>`);

await sharp(copy)
  .composite([{ input: photo, left: 640, top: 0 }])
  .jpeg({ quality: 86, mozjpeg: true })
  .toFile(preview);

/* App icon: the stacked 1D/NT mark on ink. */
const icon = (size) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
<rect width="100" height="100" rx="22" fill="${INK}"/>
<g font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="38" fill="${PAPER}" text-anchor="middle" letter-spacing="-2">
  <text x="50" y="47">1D</text>
  <text x="50" y="80">NT</text>
</g>
</svg>`);

await sharp(icon(512)).png().toFile(join(app, "icon.png"));
await sharp(icon(180)).png().toFile(join(app, "apple-icon.png"));
console.log(`${seoConfig.ogImage.path}, icon.png, apple-icon.png`);
