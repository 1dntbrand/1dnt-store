"use client";

import { useLayoutEffect, useState, type RefObject } from "react";
import { prefersReducedMotion } from "./motion";

/**
 * A looping photo carousel, built the way dependable sliders are: one
 * index is the truth, slides are stacked and moved with transforms (never
 * a scroll position the browser may reset or re-snap), a finger drags the
 * photo 1:1 and a flick carries on with its own speed into a calm spring.
 *
 * - Next and previous always slide, in the same direction, round the end.
 * - A jump over several photos (a thumbnail) or a new photo set (another
 *   colour) crossfades: the photo on screen, the very same element, stays
 *   until the new one can be painted, then fades away over it.
 */

interface Keyed {
  src: string;
}

interface Config {
  count: number;
  onIndexChange: (index: number) => void;
  /** No dragging or wheel (a zoomed photo pans instead). */
  locked: boolean;
  onCrossfadeEnd: () => void;
}

const mod = (value: number, count: number) => ((value % count) + count) % count;
/** A slide's offset from the shown position, the short way round. */
const wrap = (value: number, count: number) =>
  mod(value + count / 2, count) - count / 2;

// A critically damped spring: no bounce, visibly settled in about 0.4 s.
const STIFFNESS = 300;
const DAMPING = 2 * Math.sqrt(STIFFNESS);
/** Movement before a press becomes a drag (or is left to the page). */
const DRAG_START = 8;
/** A flick faster than this (photos per second) turns the page. */
const FLICK = 0.6;
/** A slow drag past this share of the photo turns the page. */
const PULL = 0.33;
const FADE_MS = 360;
const FADE_EASE = "cubic-bezier(0.4, 0, 0.2, 1)";
/** How long a slow photo may keep the previous one on screen. */
const MAX_HOLD = 700;

/** Whether a slide is the shown one or next to it, counting around the end. */
export function nearSlide(slide: number, index: number, count: number) {
  const distance = Math.abs(slide - index);
  return distance <= 1 || distance === count - 1;
}

/** The slides to render: the set itself plus a photo still fading out. */
export function carouselSlides<Photo extends Keyed>(
  photos: readonly Photo[],
  ghost: Photo | null,
) {
  const slides = photos.map((photo, slide) => ({
    photo,
    slide: slide as number | null,
  }));
  if (ghost && !photos.some((photo) => photo.src === ghost.src))
    slides.push({ photo: ghost, slide: null });
  return slides;
}

function createEngine() {
  // Both are handed over from effects, never read during render.
  const viewport: { current: HTMLElement | null } = { current: null };
  const config: { current: Config } = {
    current: {
      count: 0,
      onIndexChange: () => {},
      locked: false,
      onCrossfadeEnd: () => {},
    },
  };
  let pos = 0;
  let velocity = 0;
  let target = 0;
  let frame = 0;
  let shown: { key: string; srcs: readonly string[] } | null = null;
  // The photo held over the frame during a crossfade, by key.
  let leaving: string | null = null;
  let fade: Animation | null = null;
  let token = 0;
  let holdTimer = 0;
  let drag: {
    id: number;
    x: number;
    y: number;
    from: number;
    active: boolean;
    caught: boolean;
    samples: { t: number; x: number }[];
  } | null = null;
  let suppressClick = false;
  const wheel = { last: -Infinity, total: 0, used: false };

  const slides = () =>
    Array.from(viewport.current?.children ?? []) as HTMLElement[];
  const byKey = (key: string | null) =>
    key === null
      ? null
      : (slides().find((slide) => slide.dataset.key === key) ?? null);
  const hidden = () => !viewport.current?.offsetWidth;

  /** Puts every slide where the current position says. */
  function apply() {
    const { count } = config.current;
    const moving = frame !== 0 || Boolean(drag?.active);
    for (const slide of slides()) {
      const key = slide.dataset.key;
      if (key === undefined) continue;
      const style = slide.style;
      if (key === leaving) {
        style.transform = "none";
        style.visibility = "visible";
        style.zIndex = "2";
        style.willChange = "";
        continue;
      }
      style.zIndex = "";
      if (slide.dataset.slide === undefined || !count) {
        style.visibility = "hidden";
        continue;
      }
      const offset =
        count > 1 ? wrap(Number(slide.dataset.slide) - pos, count) : 0;
      // Neighbours stay painted just off the frame, so they slide in
      // already decoded and can take focus.
      const near = Math.abs(offset) <= 1;
      style.visibility = near ? "visible" : "hidden";
      style.transform =
        offset === 0 ? "none" : `translate3d(${offset * 100}%, 0, 0)`;
      style.willChange = moving && near ? "transform" : "";
    }
    const element = viewport.current;
    if (element) {
      element.toggleAttribute("data-crossfading", leaving !== null);
      element.toggleAttribute("data-dragging", Boolean(drag?.active));
    }
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function settle() {
    const { count } = config.current;
    stop();
    velocity = 0;
    pos = target = count ? mod(target, count) : 0;
    apply();
  }

  function animate() {
    stop();
    if (prefersReducedMotion() || hidden()) return settle();
    let last = 0;
    const step = (now: number) => {
      const dt = last ? Math.min(0.032, (now - last) / 1000) : 1 / 60;
      last = now;
      velocity += (-STIFFNESS * (pos - target) - DAMPING * velocity) * dt;
      pos += velocity * dt;
      if (Math.abs(pos - target) < 0.0005 && Math.abs(velocity) < 0.02)
        return settle();
      apply();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  function endCrossfade() {
    token++;
    window.clearTimeout(holdTimer);
    const held = byKey(leaving);
    fade?.cancel();
    fade = null;
    if (held) held.style.opacity = "";
    leaving = null;
    apply();
    // Always: a photo kept for a crossfade that never ran (no photos to
    // fade to, a hidden gallery) must not linger for the next one.
    config.current.onCrossfadeEnd();
  }

  /** Holds the photo on screen over the frame until `index` can be painted. */
  function crossfade(outgoing: string | undefined, index: number) {
    const incoming = slides().find(
      (slide) => slide.dataset.slide === String(index),
    );
    // A photo already held stays: it is still what the shopper sees.
    if (!byKey(leaving)) leaving = outgoing ?? null;
    const held = byKey(leaving);
    if (!held || held === incoming || hidden()) return endCrossfade();
    // A fade under way pauses where it is and resumes once the newest
    // photo is ready, so nothing flashes back.
    if (fade) {
      held.style.opacity = getComputedStyle(held).opacity;
      fade.cancel();
      fade = null;
    }
    apply();
    const run = ++token;
    window.clearTimeout(holdTimer);
    // Runs once, whichever comes first (the photo or the time limit), and
    // always from the opacity on screen, so the held photo never flashes.
    const reveal = () => {
      if (run !== token || fade) return;
      window.clearTimeout(holdTimer);
      if (prefersReducedMotion()) return endCrossfade();
      fade = held.animate(
        [{ opacity: Number(getComputedStyle(held).opacity) }, { opacity: 0 }],
        { duration: FADE_MS, easing: FADE_EASE, fill: "forwards" },
      );
      fade.finished.then(
        () => run === token && endCrossfade(),
        () => {},
      );
    };
    holdTimer = window.setTimeout(reveal, MAX_HOLD);
    const image = incoming?.querySelector("img");
    (image ? image.decode() : Promise.resolve()).then(reveal, reveal);
  }

  /** Follows the index and photo set given from outside. */
  function sync(index: number, key: string) {
    const srcs = key ? key.split("|") : [];
    const count = srcs.length;
    const previous = shown;
    shown = { key, srcs };
    if (!previous || !count || !previous.srcs.length) {
      stop();
      endCrossfade();
      pos = target = index;
      velocity = 0;
      return apply();
    }
    const visible = (list: readonly string[]) =>
      list[mod(Math.round(pos), list.length)];
    if (previous.key !== key) {
      const outgoing = visible(previous.srcs);
      stop();
      drag = null;
      pos = target = index;
      velocity = 0;
      return crossfade(outgoing, index);
    }
    if (mod(target, count) === index) return;
    let delta = mod(index - mod(target, count), count);
    if (delta > count / 2) delta -= count;
    if (Math.abs(delta) === 1) {
      endCrossfade();
      target += delta;
      return animate();
    }
    const outgoing = visible(srcs);
    stop();
    pos = target = index;
    velocity = 0;
    crossfade(outgoing, index);
  }

  /** One photo forward or back, always sliding, round the end. */
  function go(step: number) {
    const { count, onIndexChange } = config.current;
    if (count < 2) return;
    endCrossfade();
    target = Math.round(target) + step;
    onIndexChange(mod(target, count));
    animate();
  }

  function finishDrag(time: number, cancelled: boolean) {
    const current = drag;
    drag = null;
    if (!current) return;
    if (!current.active) {
      // A press that caught a moving photo only stops it: no click.
      if (current.caught) {
        suppressClick = true;
        animate();
      }
      return;
    }
    suppressClick = true;
    const { count, onIndexChange } = config.current;
    const width = viewport.current?.offsetWidth || 1;
    const recent = current.samples.filter((sample) => time - sample.t < 100);
    let speed = 0;
    if (!cancelled && recent.length > 1) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const seconds = (last.t - first.t) / 1000;
      if (seconds > 0) speed = -(last.x - first.x) / width / seconds;
    }
    velocity = speed;
    const base = Math.round(current.from);
    // A flick turns the page even if it travelled a little; a slow drag
    // turns it once it has been pulled a third of the way.
    const travel = pos - base;
    let next =
      Math.abs(speed) > FLICK
        ? speed > 0
          ? Math.ceil(pos)
          : Math.floor(pos)
        : Math.abs(travel) > PULL
          ? base + Math.sign(travel) * Math.max(1, Math.round(Math.abs(travel)))
          : base;
    next = Math.max(base - 1, Math.min(base + 1, next));
    const changed = mod(next, count) !== mod(target, count);
    target = next;
    if (changed) onIndexChange(mod(target, count));
    animate();
  }

  function attach() {
    const element = viewport.current;
    if (!element) return () => {};

    const onPointerDown = (event: PointerEvent) => {
      const { count, locked } = config.current;
      suppressClick = false;
      if (locked || count < 2 || event.button !== 0 || !event.isPrimary) return;
      // A finger on a visibly moving photo stops it where it is; the last
      // invisible fraction of a settle never swallows a tap.
      const width = element.offsetWidth || 1;
      const caught = frame !== 0 && Math.abs(pos - target) * width > 8;
      if (caught) stop();
      else if (frame) settle();
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        from: pos,
        active: false,
        caught,
        samples: [{ t: event.timeStamp, x: event.clientX }],
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (!drag.active) {
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (Math.abs(dx) < DRAG_START && Math.abs(dy) < DRAG_START) return;
        // Mostly vertical: the page scrolls, the photos stay.
        if (Math.abs(dy) > Math.abs(dx)) {
          finishDrag(event.timeStamp, true);
          return;
        }
        // Start from here, so the photo does not jump by the threshold.
        drag.active = true;
        drag.x = event.clientX;
        drag.from = pos;
        endCrossfade();
        element.setPointerCapture(event.pointerId);
      }
      const width = element.offsetWidth || 1;
      pos = drag.from - (event.clientX - drag.x) / width;
      drag.samples.push({ t: event.timeStamp, x: event.clientX });
      if (drag.samples.length > 8) drag.samples.shift();
      apply();
    };

    const onPointerUp = (event: PointerEvent) => {
      if (drag && event.pointerId === drag.id)
        finishDrag(event.timeStamp, false);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (drag && event.pointerId === drag.id)
        finishDrag(event.timeStamp, true);
    };

    const onClick = (event: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    };

    // A trackpad swipe turns one photo, however long its momentum runs.
    const onWheel = (event: WheelEvent) => {
      if (config.current.locked || config.current.count < 2) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (event.timeStamp - wheel.last > 200) {
        wheel.total = 0;
        wheel.used = false;
      }
      wheel.last = event.timeStamp;
      if (wheel.used) return;
      wheel.total += event.deltaX;
      if (Math.abs(wheel.total) < 30) return;
      wheel.used = true;
      go(Math.sign(wheel.total));
    };

    const onDragStart = (event: DragEvent) => event.preventDefault();

    element.addEventListener("pointerdown", onPointerDown);
    element.addEventListener("pointermove", onPointerMove);
    element.addEventListener("pointerup", onPointerUp);
    element.addEventListener("pointercancel", onPointerCancel);
    element.addEventListener("click", onClick, true);
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("dragstart", onDragStart);
    return () => {
      stop();
      drag = null;
      token++;
      window.clearTimeout(holdTimer);
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerup", onPointerUp);
      element.removeEventListener("pointercancel", onPointerCancel);
      element.removeEventListener("click", onClick, true);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("dragstart", onDragStart);
    };
  }

  return {
    apply,
    sync,
    go,
    configure(next: Config) {
      config.current = next;
    },
    attach(element: HTMLElement | null) {
      viewport.current = element;
      return attach();
    },
  };
}

export function useCarousel<Photo extends Keyed>(
  viewport: RefObject<HTMLElement | null>,
  {
    photos,
    index,
    onIndexChange,
    locked = false,
  }: {
    photos: readonly Photo[];
    index: number;
    onIndexChange: (index: number) => void;
    locked?: boolean;
  },
) {
  const count = photos.length;
  const setKey = photos.map((photo) => photo.src).join("|");
  const active = photos[index];

  // When the set changes, the photo that was on screen stays mounted (the
  // same element, so it never reloads) until the new one is ready. The set
  // seen and the photo held change together in one state, so a render that
  // React restarts can never keep one and lose the other.
  const [shown, setShown] = useState<{
    key: string;
    photo: Photo | undefined;
    ghost: Photo | null;
  }>({ key: setKey, photo: active, ghost: null });
  if (shown.key !== setKey) {
    const outgoing = shown.ghost ?? shown.photo;
    setShown({
      key: setKey,
      photo: active,
      ghost:
        outgoing && !photos.some((photo) => photo.src === outgoing.src)
          ? outgoing
          : null,
    });
  } else if (shown.photo?.src !== active?.src) {
    setShown({ ...shown, photo: active });
  }
  const ghost = shown.ghost;

  const [engine] = useState(createEngine);
  useLayoutEffect(() => {
    engine.configure({
      count,
      onIndexChange,
      locked,
      onCrossfadeEnd: () =>
        setShown((current) =>
          current.ghost ? { ...current, ghost: null } : current,
        ),
    });
  });
  // The viewport appears once a product has photos.
  const hasPhotos = count > 0;
  useLayoutEffect(
    () => engine.attach(viewport.current),
    [engine, viewport, hasPhotos],
  );
  useLayoutEffect(() => engine.sync(index, setKey), [engine, index, setKey]);
  // New slides take their places before they are painted.
  useLayoutEffect(() => engine.apply());

  return { ghost, go: engine.go };
}
