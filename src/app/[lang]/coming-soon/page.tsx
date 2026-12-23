import type { Metadata, Viewport } from "next";
import { getImageProps } from "next/image";
import { seoConfig } from "@/config/seo.config";
import { JsonLd } from "@/features/seo/json-ld";
import { publicPageMetadata } from "@/features/seo/metadata";
import { organizationSchema, websiteSchema } from "@/features/seo/schema";
import { BrandMark } from "@/features/storefront/components/brand-mark";
import { InstagramIcon } from "@/features/storefront/components/instagram-icon";
import { brandLinks } from "@/features/storefront/data/brand";
import { isLanguage } from "@/features/storefront/lib/language";
import { WalkScene } from "./walk-scene";
import "./coming-soon.css";

// Shown on 1dnt.eu until the store opens (see src/proxy.ts): /pl, /en and
// the other public addresses show it in place of the store. It is what
// those addresses are while closed, so it stays indexable and names them
// as its own; robots.txt closes /pl/coming-soon and the like.
export async function generateMetadata({
  params,
}: PageProps<"/[lang]/coming-soon">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return publicPageMetadata({
    page: "/",
    language: lang,
    // As in the store: "Dog Gear" next to the logo in the browser tab.
    title: "Dog Gear — Opening soon | 1DNT",
    description: seoConfig.home[lang].description,
  });
}

// The browser bar matches the top of the photo.
export const viewport: Viewport = {
  themeColor: "#171715",
};

// One photo in two layers, so the headline can stand on the wall behind the
// person: the whole scene, then the person alone. Upright screens get their
// own cut, with more wall above.
const uprightScreen = "(max-aspect-ratio: 19/20)";

function WalkPhoto({ layer, alt }: { layer: "scene" | "person"; alt: string }) {
  const suffix = layer === "person" ? "-front" : "";
  // The usual quality smooths the grain and the dog's coat into paint.
  const quality = 90;
  const wide = getImageProps({
    src: `/assets/coming-soon/walk${suffix}.webp`,
    alt,
    width: 2880,
    height: 1920,
    quality,
    // On screens taller than 3:2 the photo is wider than the screen.
    sizes: "max(100vw, 150vh)",
    loading: "eager",
    fetchPriority: layer === "scene" ? "high" : undefined,
  }).props;
  const upright = getImageProps({
    src: `/assets/coming-soon/walk-tall${suffix}.webp`,
    alt,
    width: 1500,
    height: 3052,
    quality,
    sizes: "100vw",
  }).props;
  return (
    <picture>
      <source
        media={uprightScreen}
        srcSet={upright.srcSet}
        sizes={upright.sizes}
      />
      {/* The optimised sources come from getImageProps above. */}
      <img {...wide} alt={alt} className="coming-soon-photo" />
    </picture>
  );
}

export default function ComingSoonPage() {
  return (
    // One screen, English only, whatever language the shopper prefers.
    <div className="coming-soon" lang="en">
      <JsonLd graph={[organizationSchema("en"), websiteSchema("en")]} />
      <header className="site-header">
        <span className="brand" role="img" aria-label="ONE IDENTITY">
          <BrandMark />
          <span className="brand-name" aria-hidden="true">
            ONE IDENTITY
          </span>
        </span>
        {brandLinks.instagram && (
          <a
            className="coming-soon-instagram"
            href={brandLinks.instagram}
            aria-label="Follow us on Instagram"
            target="_blank"
            rel="noopener noreferrer"
          >
            <InstagramIcon />
            Follow us
          </a>
        )}
      </header>

      <WalkScene>
        <WalkPhoto
          layer="scene"
          alt="A woman in an orange beanie walks her dog on an orange leash and harness"
        />
        <h1>
          Out <em>soon</em>
        </h1>
        <p>Handmade dog gear</p>
        <WalkPhoto layer="person" alt="" />
      </WalkScene>
    </div>
  );
}
