import type { Metadata } from "next";
import Image from "next/image";
import { BrandText } from "@/features/storefront/components/brand-text";
import { InstagramIcon } from "@/features/storefront/components/instagram-icon";
import { brandLinks } from "@/features/storefront/data/brand";
import { blurProps } from "@/features/storefront/lib/image-placeholder";
import "./coming-soon.css";

// Shown on 1dnt.eu until the store opens (see src/proxy.ts).
export const metadata: Metadata = {
  title: "ONE IDENTITY — Opening soon",
};

const email = "1dntbrand@gmail.com";
const heroPhoto = "/assets/tyubik-hero.jpg";

// The category covers from the storefront catalogue. The name under each
// photo says what it is, so the photos are decorative (alt="").
const firstPieces = [
  {
    name: "Collars",
    src: "/assets/products/dscf6080.webp",
  },
  {
    name: "Leashes",
    src: "/assets/products/dscf5947.webp",
  },
  {
    name: "Harnesses",
    src: "/assets/products/dscf6630.webp",
  },
];

export default function ComingSoonPage() {
  return (
    // The page is English only, whatever language the shopper prefers.
    <div className="coming-soon" lang="en">
      <header className="coming-soon-header">
        <span className="brand" role="img" aria-label="ONE IDENTITY">
          <span className="mark" aria-hidden="true">
            <span>1D</span>
            <span>NT</span>
          </span>
          <span className="brand-name" aria-hidden="true">
            ONE IDENTITY
          </span>
        </span>
      </header>

      <main>
        <section className="hero coming-soon-hero">
          <div className="hero-copy">
            <h1>
              <span>Your dog.</span>
              <br />
              <span>Your style.</span>
              <br />
              <em>One identity.</em>
            </h1>
            <p className="coming-soon-news">Our online store opens soon.</p>
            <p className="coming-soon-lead">
              <BrandText>
                Handmade BioThane® collars, leashes and harnesses for dogs.
                Follow us on Instagram to see new pieces and hear first when we
                open.
              </BrandText>
            </p>
            <div className="coming-soon-actions">
              {brandLinks.instagram && (
                <a
                  className="btn"
                  href={brandLinks.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <InstagramIcon />
                  Follow on Instagram
                </a>
              )}
              <a
                className="text-link coming-soon-email"
                href={`mailto:${email}`}
              >
                {email}
              </a>
            </div>
          </div>
          <div className="hero-art">
            <Image
              src={heroPhoto}
              {...blurProps(heroPhoto)}
              alt="A dog wearing a Military Olive collar on a walk"
              fetchPriority="high"
              width={1152}
              height={2048}
              sizes="(max-width: 540px) 100vw, 50vw"
              loading="eager"
            />
          </div>
        </section>

        <section
          className="coming-soon-pieces"
          aria-labelledby="first-collection"
        >
          <h2 id="first-collection">
            <BrandText>The first collection: Base BioThane®</BrandText>
          </h2>
          <ul>
            {firstPieces.map((piece) => (
              <li key={piece.name}>
                <Image
                  src={piece.src}
                  {...blurProps(piece.src)}
                  alt=""
                  width={1333}
                  height={2000}
                  sizes="(max-width: 540px) 31vw, (max-width: 1480px) 31vw, 424px"
                />
                <p>{piece.name}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="site-footer coming-soon-footer">
        <div className="footer-top">
          <div className="footer-brand">
            <div className="footer-title">Everyday, together.</div>
            {brandLinks.instagram && (
              <a
                className="instagram-footer"
                aria-label="Instagram — 1DNT"
                href={brandLinks.instagram}
                target="_blank"
                rel="noopener noreferrer"
              >
                <InstagramIcon />
              </a>
            )}
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 1DNT</span>
          <span>Your dog. Your style. One identity.</span>
        </div>
      </footer>
    </div>
  );
}
