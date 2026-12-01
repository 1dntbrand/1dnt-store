"use client";

import { ArrowIcon } from "./icons";
import Image from "next/image";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { useStorefront } from "../storefront-context";
import { CloseButton } from "./close-button";
import { playDialogExit } from "../lib/exit-motion";
import { captureReturnFocus, returnFocus } from "../lib/focus-return";
import type { GalleryPhoto } from "./media-gallery";
import { carouselSlides, nearSlide, useCarousel } from "../lib/use-carousel";
import { SlidePhoto } from "./slide-photo";
import { EASE_OUT, MOTION, prefersReducedMotion } from "../lib/motion";
import {
  dropOverlayEntry,
  onOverlayBack,
  pushOverlayEntry,
} from "../lib/back-closes";

const ZOOM = 2.2;

/** With a mouse, the zoomed photo follows the cursor across the screen. */
function followsPointer() {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Where a photo shown whole ("contain") sits inside its frame. */
function photoRect(frame: HTMLElement) {
  const box = frame.getBoundingClientRect();
  const image = frame.querySelector("img");
  if (!image?.naturalWidth) return box;
  const scale = Math.min(
    box.width / image.naturalWidth,
    box.height / image.naturalHeight,
  );
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  return new DOMRect(
    box.left + (box.width - width) / 2,
    box.top + (box.height - height) / 2,
    width,
    height,
  );
}

interface Zoom {
  slide: number;
  /** The zoomed photo's size: only the photo pans, never empty margins. */
  width: number;
  height: number;
}

/**
 * Pans a zoomed photo to (x, y): with `follow`, fractions of the screen
 * mapped onto the whole photo (a mouse); otherwise the fraction of the
 * photo to centre (a tap).
 */
function panTo(scroller: HTMLElement, x: number, y: number, follow: boolean) {
  const { scrollWidth, scrollHeight, clientWidth, clientHeight } = scroller;
  scroller.scrollLeft = follow
    ? x * (scrollWidth - clientWidth)
    : x * scrollWidth - clientWidth / 2;
  scroller.scrollTop = follow
    ? y * (scrollHeight - clientHeight)
    : y * scrollHeight - clientHeight / 2;
}

/** Fullscreen photos: swipe or arrows between photos, tap to zoom and pan. */
export function Lightbox({
  open,
  previews,
  photos,
  index,
  onIndexChange,
  onClose,
}: {
  open: boolean;
  /** Gallery copies already loaded, shown while the full-size ones load. */
  previews: Readonly<Record<string, string>>;
  photos: readonly GalleryPhoto[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const t = useStorefront((state) => state.t);
  const dialog = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const zoomed = zoom?.slide ?? null;
  const multiple = photos.length > 1;
  const viewport = useRef<HTMLDivElement>(null);
  const carousel = useCarousel(viewport, {
    photos,
    index,
    onIndexChange: (next) => {
      setZoom(null);
      onIndexChange(next);
    },
    // A zoomed photo pans under the finger instead of turning.
    locked: zoomed !== null,
  });

  useEffect(() => {
    const element = dialog.current;
    if (!element || !open) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = captureReturnFocus();
    element.getAnimations().forEach((animation) => animation.cancel());
    if (!element.open) element.showModal();
    // As in every dialog: start on the lightbox itself, so a tap shows no
    // ring on the close button; Tab and the arrow keys work from here.
    element.focus({ preventScroll: true });
    pushOverlayEntry();
    const stopBack = onOverlayBack(onClose);
    document.body.style.overflow = "hidden";
    return () => {
      stopBack();
      dropOverlayEntry();
      document.body.style.overflow = previousOverflow;
      // Fade out over the photo as it is (zoom included), then close and
      // reset, so nothing snaps during the fade.
      const finish = () => {
        setZoom(null);
        element.close();
        element.getAnimations().forEach((animation) => animation.cancel());
        returnFocus(previousFocus, element);
      };
      const running = playDialogExit(element);
      if (running) running.finished.then(finish, () => {});
      else finish();
    };
    // Opening and closing only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function go(step: number) {
    setZoom(null);
    carousel.go(step);
  }

  function toggleZoom(event: MouseEvent<HTMLButtonElement>, slide: number) {
    const frame = event.currentTarget;
    const scroller = frame.parentElement;
    if (!scroller) return;
    const zoomIn = zoomed !== slide;
    const first = photoRect(frame);
    const follow = followsPointer();
    // A mouse maps the whole screen onto the photo; a tap (or Enter, in the
    // middle) picks the point of the photo to centre.
    const area = follow ? scroller.getBoundingClientRect() : first;
    const keyboard = event.detail === 0;
    const x = keyboard ? 0.5 : clamp((event.clientX - area.left) / area.width);
    const y = keyboard ? 0.5 : clamp((event.clientY - area.top) / area.height);
    flushSync(() =>
      setZoom(
        zoomIn
          ? { slide, width: first.width * ZOOM, height: first.height * ZOOM }
          : null,
      ),
    );
    if (zoomIn) panTo(scroller, x, y, follow);
    if (prefersReducedMotion()) return;
    // The photo grows from (or shrinks back to) where it was, around the
    // point that was tapped, instead of jumping.
    const frameBox = frame.getBoundingClientRect();
    const last = photoRect(frame);
    const scale = first.width / last.width;
    const dx = first.left - frameBox.left - scale * (last.left - frameBox.left);
    const dy = first.top - frameBox.top - scale * (last.top - frameBox.top);
    frame.animate(
      [
        {
          transformOrigin: "0 0",
          transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
        },
        { transformOrigin: "0 0", transform: "none" },
      ],
      { duration: MOTION.slow, easing: EASE_OUT },
    );
  }

  function followPointer(event: PointerEvent<HTMLDivElement>, slide: number) {
    if (zoomed !== slide || event.pointerType !== "mouse") return;
    if (!followsPointer()) return;
    const scroller = event.currentTarget;
    const box = scroller.getBoundingClientRect();
    panTo(
      scroller,
      clamp((event.clientX - box.left) / box.width),
      clamp((event.clientY - box.top) / box.height),
      true,
    );
  }

  return (
    <dialog
      ref={dialog}
      className="lightbox"
      aria-label={t("productPhotos")}
      tabIndex={-1}
      data-zoomed={zoomed !== null || undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (!multiple) return;
        const step =
          event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const next = (index + step + photos.length) % photos.length;
        go(step);
        const track = viewport.current;
        if (event.target instanceof Node && track?.contains(event.target))
          track
            .querySelector<HTMLElement>(
              `[data-slide="${next}"] .lightbox-frame`,
            )
            ?.focus({ preventScroll: true });
      }}
    >
      <div className="lightbox-top">
        <span className="lightbox-count" aria-live="polite">
          {index + 1} / {photos.length}
        </span>
        <CloseButton
          className="lightbox-close"
          label={t("guideClose")}
          onClick={onClose}
        />
      </div>
      <div className="carousel lightbox-carousel" ref={viewport}>
        {carouselSlides(photos, carousel.ghost).map(({ photo, slide }) => (
          <div
            key={photo.src}
            className="carousel-slide lightbox-slide"
            data-key={photo.src}
            data-slide={slide ?? undefined}
            data-active={slide === index || undefined}
            aria-hidden={slide !== index}
            onPointerMove={(event) =>
              slide !== null && followPointer(event, slide)
            }
          >
            <button
              type="button"
              className="lightbox-frame"
              style={
                zoom && zoom.slide === slide
                  ? { width: zoom.width, height: zoom.height }
                  : undefined
              }
              aria-label={`${photo.alt} · ${t(zoomed === slide ? "galleryZoomOut" : "galleryZoomIn")}`}
              tabIndex={slide === index ? 0 : -1}
              onClick={(event) => slide !== null && toggleZoom(event, slide)}
            >
              <SlidePhoto
                src={photo.src}
                sizes="100vw"
                fit="contain"
                preview={previews[photo.src]}
                eager={
                  open &&
                  slide !== null &&
                  nearSlide(slide, index, photos.length)
                }
              >
                {zoom && zoom.slide === slide && (
                  // The sharp copy settles over the enlarged one once it
                  // has loaded; until then the photo stays on screen.
                  <Image
                    className="lightbox-detail"
                    src={photo.src}
                    alt=""
                    fill
                    sizes={`${Math.ceil(zoom.width)}px`}
                    draggable={false}
                    style={{ objectFit: "contain" }}
                  />
                )}
              </SlidePhoto>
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
            onClick={() => go(-1)}
          >
            <ArrowIcon direction="left" />
          </button>
          <button
            type="button"
            className="media-arrow media-arrow-next"
            aria-label={t("galleryNext")}
            onClick={() => go(1)}
          >
            <ArrowIcon />
          </button>
        </>
      )}
    </dialog>
  );
}
