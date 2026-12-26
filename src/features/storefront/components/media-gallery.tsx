"use client";

import { ArrowIcon } from "./icons";
import Image from "next/image";
import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { blurProps } from "../lib/image-placeholder";
import { useStorefront } from "../storefront-context";
import { Lightbox } from "./lightbox";
import { carouselSlides, useCarousel } from "../lib/use-carousel";
import { SlidePhoto } from "./slide-photo";
import { useFadeOnChange } from "../lib/fade-on-change";

export interface GalleryPhoto {
  src: string;
  alt: string;
  label: string;
  /** Which part of the photo stays in view when the frame crops it. */
  position?: string;
}

/** The photos a carousel already shows, to stand in while larger copies load. */
export function loadedCopies(viewport: HTMLElement | null) {
  const copies: Record<string, string> = {};
  viewport?.querySelectorAll<HTMLElement>("[data-key]").forEach((slide) => {
    const image = slide.querySelector("img");
    if (slide.dataset.key && image?.complete && image.naturalWidth)
      copies[slide.dataset.key] = image.currentSrc;
  });
  return copies;
}

/**
 * Product photos: swipe or drag, arrows, keys and thumbnails, and a
 * fullscreen view with zoom on click or tap.
 */
export function MediaGallery({
  photos,
  index,
  onIndexChange,
  sizes,
  className,
  missing,
}: {
  photos: readonly GalleryPhoto[];
  index: number;
  onIndexChange: (index: number) => void;
  sizes: string;
  className?: string;
  /** Names the product in the "photo coming soon" frame shown without photos. */
  missing: string;
}) {
  const t = useStorefront((state) => state.t);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const active = Math.max(0, Math.min(index, photos.length - 1));
  const multiple = photos.length > 1;
  const viewport = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  // A variant with photos after one without (or back) eases in.
  useFadeOnChange(stage, photos.length > 0);
  const carousel = useCarousel(viewport, {
    photos,
    index: active,
    onIndexChange,
  });
  const setKey = photos.map((photo) => photo.src).join("|");
  // Once the shopper turns to this gallery (or picks another colour), all
  // of its photos load, so no swipe or thumbnail lands on a blur. Galleries
  // in hidden tabs load nothing extra.
  const [firstSet] = useState(setKey);
  const [engaged, setEngaged] = useState(false);
  const engage = () => setEngaged(true);
  const loadAll = engaged || setKey !== firstSet;

  function openLightbox() {
    setPreviews(loadedCopies(viewport.current));
    setLightboxOpen(true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!multiple) return;
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    carousel.go(step);
    // Keep focus on the photo being shown, not on the one that just left.
    const track = viewport.current;
    const next = (active + step + photos.length) % photos.length;
    if (event.target instanceof Node && track?.contains(event.target))
      track
        .querySelector<HTMLElement>(`[data-slide="${next}"] .media-slide`)
        ?.focus({ preventScroll: true });
  }

  if (!photos.length)
    return (
      <div className={`media-gallery ${className ?? ""}`}>
        <div className="media-stage" ref={stage}>
          <p className="photo-missing">
            <span>{t("photoMissing")}</span>
            <span className="photo-missing-detail">{missing}</span>
          </p>
        </div>
      </div>
    );

  return (
    <div
      className={`media-gallery ${className ?? ""}`}
      onPointerEnter={engaged ? undefined : engage}
      onTouchStart={engaged ? undefined : engage}
      onFocus={engaged ? undefined : engage}
    >
      <div className="media-stage" ref={stage} onKeyDown={onKeyDown}>
        <div className="carousel" ref={viewport}>
          {carouselSlides(photos, carousel.ghost).map(({ photo, slide }) => (
            // Keyed by photo: a new colour brings new elements, while the
            // photo leaving keeps its own and never reloads.
            <div
              key={photo.src}
              className="carousel-slide"
              data-key={photo.src}
              data-slide={slide ?? undefined}
              data-active={slide === active || undefined}
              aria-hidden={slide !== active}
            >
              <button
                type="button"
                className="media-slide"
                aria-label={`${photo.alt}, ${t("galleryOpen")}`}
                tabIndex={slide === active ? 0 : -1}
                onClick={openLightbox}
              >
                <SlidePhoto
                  src={photo.src}
                  alt={photo.alt}
                  sizes={sizes}
                  position={photo.position}
                  eager={loadAll || slide === null}
                />
              </button>
            </div>
          ))}
        </div>
        {multiple && (
          <>
            <button
              type="button"
              className="media-arrow media-arrow-prev"
              aria-label={t("galleryPrev")}
              onClick={() => carousel.go(-1)}
            >
              <ArrowIcon direction="left" />
            </button>
            <button
              type="button"
              className="media-arrow media-arrow-next"
              aria-label={t("galleryNext")}
              onClick={() => carousel.go(1)}
            >
              <ArrowIcon />
            </button>
            <div
              className="media-dots"
              role="group"
              aria-label={t("productPhotos")}
            >
              {photos.map((photo, slide) => (
                <button
                  key={photo.src}
                  type="button"
                  aria-label={t("galleryPhotoOf", {
                    number: String(slide + 1),
                    total: String(photos.length),
                  })}
                  aria-pressed={slide === active}
                  onClick={() => onIndexChange(slide)}
                />
              ))}
            </div>
          </>
        )}
      </div>
      {multiple && (
        <div
          className="gallery-thumbs"
          style={{ "--thumbs": photos.length } as CSSProperties}
          role="group"
          aria-label={t("productPhotos")}
        >
          {photos.map((photo, slide) => (
            <button
              key={photo.src}
              type="button"
              className="gallery-thumb"
              aria-label={photo.label}
              aria-pressed={slide === active}
              onClick={() => onIndexChange(slide)}
            >
              <Image
                src={photo.src}
                alt=""
                fill
                sizes="72px"
                {...blurProps(photo.src)}
              />
            </button>
          ))}
        </div>
      )}
      <Lightbox
        open={lightboxOpen}
        previews={previews}
        photos={photos}
        index={active}
        onIndexChange={onIndexChange}
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}
