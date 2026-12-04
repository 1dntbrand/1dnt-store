import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { brandLinks } from "@/features/storefront/data/brand";
import { blurProps } from "@/features/storefront/lib/image-placeholder";
import "./coming-soon.css";

// Shown on 1dnt.eu until the store opens (see src/proxy.ts).
export const metadata: Metadata = {
  title: "ONE IDENTITY — Opening soon",
};

// The browser bar matches the page's olive.
export const viewport: Viewport = {
  themeColor: "#62684f",
};

const heroPhoto = "/assets/tyubik-hero.jpg";

export default function ComingSoonPage() {
  return (
    // One screen, English only, whatever language the shopper prefers.
    <main className="coming-soon" lang="en">
      <div className="coming-soon-copy">
        <span className="brand" role="img" aria-label="ONE IDENTITY">
          <span className="mark" aria-hidden="true">
            <span>1D</span>
            <span>NT</span>
          </span>
          <span className="brand-name" aria-hidden="true">
            ONE IDENTITY
          </span>
        </span>

        <h1>
          Opening <br />
          soon
        </h1>

        <div className="coming-soon-foot">
          <p>Your dog. Your style. One identity.</p>
          {brandLinks.instagram && (
            <a
              href={brandLinks.instagram}
              target="_blank"
              rel="noopener noreferrer"
            >
              Follow us on Instagram
            </a>
          )}
        </div>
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
