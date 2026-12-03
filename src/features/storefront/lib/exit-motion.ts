import { EASE_IN, EASE_OUT, MOTION, prefersReducedMotion } from "./motion";

const EXIT_MS = MOTION.exit;
const EXIT_EASE = EASE_IN;

/** Where a closing overlay goes: back the way it came in. */
function exitTransform(element: HTMLElement) {
  if (element.classList.contains("left-panel")) return "translateX(-24px)";
  if (element.classList.contains("site-panel")) return "translateX(24px)";
  if (element.classList.contains("lightbox")) return "none";
  const phone = window.matchMedia("(max-width: 640px)").matches;
  if (element.classList.contains("modal-sheet") && phone)
    return "translateY(32px)";
  return "translateY(8px)";
}

/**
 * The fade on each dialog's ::backdrop. element.getAnimations() leaves
 * pseudo-elements out, so cancelling "all" of a dialog's animations missed
 * it: held at opacity 0, the next opening showed no dimmed backdrop.
 */
const backdropFades = new WeakMap<HTMLDialogElement, Animation>();

/** Stops a dialog's exit, the backdrop's fade included. */
export function cancelDialogExit(dialog: HTMLDialogElement) {
  backdropFades.get(dialog)?.cancel();
  backdropFades.delete(dialog);
  dialog.getAnimations().forEach((animation) => animation.cancel());
}

/**
 * Plays a short exit on a dialog (and its backdrop) before it closes.
 * Resolves immediately when the shopper prefers reduced motion.
 */
export function playDialogExit(dialog: HTMLDialogElement): Animation | null {
  if (prefersReducedMotion()) return null;
  const options = { duration: EXIT_MS, easing: EXIT_EASE, fill: "forwards" };
  try {
    backdropFades.set(
      dialog,
      dialog.animate([{ opacity: 0 }], {
        ...options,
        pseudoElement: "::backdrop",
      } as KeyframeAnimationOptions),
    );
  } catch {
    /* Older browsers cannot animate ::backdrop; the panel still fades. */
  }
  const running = dialog.animate(
    [{ opacity: 0, transform: exitTransform(dialog) }],
    options as KeyframeAnimationOptions,
  );
  // A fading sheet takes no more taps; reopening cancels the fade and the
  // mark goes with it.
  dialog.dataset.leaving = "";
  running.finished.finally(() => delete dialog.dataset.leaving).catch(() => {});
  return running;
}

/** Folds an element away (height and opacity), then runs `done`. */
export function foldAway(element: HTMLElement | null, done: () => void) {
  if (!element || prefersReducedMotion()) return done();
  if (element.dataset.leaving) return;
  element.dataset.leaving = "";
  const height = element.getBoundingClientRect().height;
  element.style.overflow = "hidden";
  element
    .animate(
      [
        { height: `${height}px`, opacity: 1 },
        { height: "0px", opacity: 0, paddingBlock: "0px", marginBlock: "0px" },
      ],
      {
        duration: MOTION.base,
        easing: EASE_OUT,
        fill: "forwards",
      },
    )
    .finished.then(done, done);
}

/** A short fade on something that is about to disappear. */
export function fadeAway(element: HTMLElement | null, done: () => void) {
  if (!element || prefersReducedMotion()) return done();
  // A second trigger (timer and close at once) must not finish it twice.
  if (element.dataset.leaving) return;
  element.dataset.leaving = "";
  element
    .animate([{ opacity: 0, transform: "translateY(6px)" }], {
      duration: EXIT_MS,
      easing: EXIT_EASE,
      fill: "forwards",
    })
    .finished.then(done, done);
}
