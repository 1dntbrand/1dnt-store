import { flushSync } from "react-dom";
import { EASE_MOVE, MOTION, prefersReducedMotion } from "./motion";

const GLIDE = "bag-glide";
const TIMING = { id: GLIDE, duration: MOTION.slow, easing: EASE_MOVE };
/** Once what moves has mostly passed: nothing shows through it. */
const FADE_IN = {
  ...TIMING,
  duration: MOTION.base,
  delay: MOTION.slow - MOTION.base,
  fill: "backwards",
} as const;

interface Place {
  left: number;
  top: number;
  width: number;
}

function place(element: HTMLElement): Place {
  const { left, top, width } = element.getBoundingClientRect();
  return { left, top, width };
}

const blocksIn = (bag: HTMLElement) => [
  ...bag.querySelectorAll<HTMLElement>("[data-bag-block]"),
];
const partsIn = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>("[data-bag-part]"),
];
const blockAround = (element: HTMLElement) =>
  element.parentElement?.closest<HTMLElement>("[data-bag-block]") ?? null;

/** Moves an element in from where it was; only drawn, the layout is done. */
function glide(element: HTMLElement, x: number, y: number, scale = 1) {
  if (Math.abs(x) < 1 && Math.abs(y) < 1 && scale === 1) return;
  element.animate(
    [
      {
        transform: `translate(${x}px, ${y}px) scale(${scale})`,
        transformOrigin: "0 0",
      },
      { transform: "none", transformOrigin: "0 0" },
    ],
    TIMING,
  );
}

/**
 * Makes a change to the bag and shows where everything went. The pieces
 * regroup on their own (a set without its collar is a leash again), so
 * without this the bag would simply look different.
 *
 * In the markup, data-bag-block names what keeps its identity (a set, a
 * piece in it, a line) and data-bag-part a photo or a name that can pass
 * from one block to another. Then:
 * - a block that stays glides from its old place to the new one;
 * - a line left over from a set takes its photo and name out of the set's
 *   card, while the tint of the set fades behind it;
 * - anything else new fades in.
 *
 * Every place is measured once before and once after; the rest is drawn
 * by transforms alone, so nothing is laid out while it moves.
 */
export function rearrange(bag: HTMLElement | null, change: () => void) {
  if (!bag || prefersReducedMotion()) return change();

  const before = new Map(
    blocksIn(bag).map((block) => [block.dataset.bagBlock, place(block)]),
  );
  const partsBefore = partsIn(bag).map((part) => ({
    name: part.dataset.bagPart,
    block: blockAround(part)?.dataset.bagBlock,
    place: place(part),
  }));
  flushSync(change);
  // A glide still running would falsify the new places.
  for (const animation of bag.getAnimations({ subtree: true }))
    if (animation.id === GLIDE) animation.cancel();

  const blocks = blocksIn(bag).map((block) => ({ block, now: place(block) }));
  const names = new Set(blocks.map(({ block }) => block.dataset.bagBlock));
  /** Photos and names whose block is gone: a new line may take them over. */
  const released = partsBefore.filter((part) => !names.has(part.block));

  function arrive(block: HTMLElement) {
    const origin = new Map<HTMLElement, Place>();
    if (!block.closest(".cart-set"))
      for (const part of partsIn(block)) {
        const from = released.findIndex(
          ({ name }) => name === part.dataset.bagPart,
        );
        if (from >= 0) origin.set(part, released.splice(from, 1)[0].place);
      }
    if (!origin.size) {
      block.animate([{ opacity: 0 }, { opacity: 1 }], FADE_IN);
      return;
    }
    block.animate(
      [
        {
          backgroundColor: "var(--surface)",
          borderRadius: "var(--media-radius)",
        },
        { backgroundColor: "transparent", borderRadius: "0" },
      ],
      TIMING,
    );
    const pieces = [...block.children].map((child) => {
      const element = child as HTMLElement;
      return { element, now: place(element), from: origin.get(element) };
    });
    for (const { element, now, from } of pieces)
      if (from)
        glide(
          element,
          from.left - now.left,
          from.top - now.top,
          // A photo grows to its new size; a name keeps its letters' size.
          element.matches(".cart-photo") ? from.width / now.width : 1,
        );
      else element.animate([{ opacity: 0 }, { opacity: 1 }], FADE_IN);
  }

  const shifts = new Map<HTMLElement, { x: number; y: number }>();
  for (const { block, now } of blocks) {
    const was = before.get(block.dataset.bagBlock);
    const around = blockAround(block);
    if (was) {
      const shift = { x: was.left - now.left, y: was.top - now.top };
      shifts.set(block, shift);
      // What moves with the block around it does not move twice.
      const base = (around && shifts.get(around)) ?? { x: 0, y: 0 };
      glide(block, shift.x - base.x, shift.y - base.y);
    }
    // What is inside something new comes in with it.
    else if (!around || shifts.has(around)) arrive(block);
  }
}
