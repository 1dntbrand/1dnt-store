import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { InstagramIcon } from "@/features/storefront/components/instagram-icon";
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
