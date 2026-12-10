"use client";

import Image from "next/image";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { blurProps } from "../lib/image-placeholder";
import { pageReady } from "../lib/fade-on-change";

/**
 * A carousel photo that never pops in: a blurred preview (or a sharper
 * copy already on screen elsewhere) fills its place, and a photo that
 * arrives after the page has shown fades in once it is decoded.
 */
export function SlidePhoto({
  src,
  alt = "",
  sizes,
  position = "50% 50%",
  fit = "cover",
  preview,
  eager = false,
  children,
}: {
  src: string;
  /**
   * What the photo shows, for image search. Inside a button with its own
   * aria-label it changes nothing for screen readers; leave it empty for
   * a photo that only decorates.
   */
  alt?: string;
  sizes: string;
  /** Which part of the photo stays in view when the frame crops it. */
  position?: string;
  fit?: "cover" | "contain";
  /** A copy already loaded elsewhere, shown until this one arrives. */
  preview?: string;
  eager?: boolean;
  children?: ReactNode;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const blur = blurProps(src).blurDataURL;

  useLayoutEffect(() => {
    const wrapper = frame.current;
    const image = wrapper?.querySelector("img");
    if (!wrapper || !image || image.complete) return;
    // The photo the page opens with shows as it loads, like any image, so
    // nothing delays the first paint; every later one fades in.
    const onScreenAtLoad =
      !pageReady() &&
      (image.checkVisibility?.({ visibilityProperty: true }) ?? true);
    if (onScreenAtLoad) return;
    wrapper.dataset.pending = "";
    const show = () =>
      image
        .decode()
        .catch(() => {})
        .then(() => delete wrapper.dataset.pending);
    image.addEventListener("load", show);
    image.addEventListener("error", show);
    return () => {
      image.removeEventListener("load", show);
      image.removeEventListener("error", show);
    };
  }, []);

  const layer = { backgroundPosition: position, backgroundSize: fit };
  return (
    <span className="photo" ref={frame} data-fit={fit}>
      {blur && (
        <span
          className="photo-blur"
          style={{ ...layer, backgroundImage: `url("${blur}")` }}
        />
      )}
      {preview && (
        <span
          className="photo-preview"
          style={{ ...layer, backgroundImage: `url("${preview}")` }}
        />
      )}
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        loading={eager ? "eager" : "lazy"}
        draggable={false}
        style={{ objectFit: fit, objectPosition: position }}
      />
      {children}
    </span>
  );
}
