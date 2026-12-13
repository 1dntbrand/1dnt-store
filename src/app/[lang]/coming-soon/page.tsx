import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { seoConfig } from "@/config/seo.config";
import { JsonLd } from "@/features/seo/json-ld";
import { publicPageMetadata } from "@/features/seo/metadata";
import { organizationSchema, websiteSchema } from "@/features/seo/schema";
import { BrandMark } from "@/features/storefront/components/brand-mark";
import { InstagramIcon } from "@/features/storefront/components/instagram-icon";
import { brandLinks } from "@/features/storefront/data/brand";
import { blurProps } from "@/features/storefront/lib/image-placeholder";
import { isLanguage } from "@/features/storefront/lib/language";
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

// The browser bar matches the page's olive.
export const viewport: Viewport = {
  themeColor: "#62684f",
};

const heroPhoto = "/assets/tyubik-hero.jpg";

export default function ComingSoonPage() {
  return (
    // One screen, English only, whatever language the shopper prefers.
    <main className="coming-soon" lang="en">
      <JsonLd graph={[organizationSchema("en"), websiteSchema("en")]} />
      <div className="coming-soon-copy">
        <span className="brand" role="img" aria-label="ONE IDENTITY">
          <BrandMark />
          <span className="brand-name" aria-hidden="true">
            ONE IDENTITY
          </span>
        </span>

        <div className="coming-soon-message">
          <h1>
            Opening <br />
            soon
          </h1>
          {/* Lines break between sentences, never inside one. */}
          <p>
            <span>Your dog.</span> <span>Your style.</span>{" "}
            <span>One identity.</span>
          </p>
        </div>

        {brandLinks.instagram && (
          <a
            className="coming-soon-instagram"
            href={brandLinks.instagram}
            target="_blank"
            rel="noopener noreferrer"
          >
            <InstagramIcon />
            Follow us on Instagram
          </a>
        )}
      </div>

      <div className="coming-soon-photo">
        <Image
          src={heroPhoto}
          {...blurProps(heroPhoto)}
          alt="A dog wearing a Military Olive collar on a walk"
          fill
          loading="eager"
          fetchPriority="high"
          sizes="(max-aspect-ratio: 4/5) 100vw, 50vw"
        />
      </div>
    </main>
  );
}
