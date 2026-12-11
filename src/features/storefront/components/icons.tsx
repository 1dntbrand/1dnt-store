/**
 * Every line icon: one 24px grid, round ends, and one weight of line on the
 * screen, 1.5px at 20px and up and about 1.25px below. The stroke is in the
 * grid's units, so an icon shown larger or smaller than these sets its own
 * (the line wanted × 24 / its size).
 */
export const lineIcon = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/**
 * The stroke's length is 1, so motion.css can draw it like a pen stroke
 * where the check confirms something the shopper just did.
 */
export function CheckIcon({ className = "icon" }: { className?: string }) {
  return (
    <svg {...lineIcon} className={className}>
      <path
        className="check-stroke"
        pathLength={1}
        d="m5 12.5 4.5 4.5L19 7.5"
      />
    </svg>
  );
}

export function ArrowIcon({
  direction = "right",
  className = "icon",
}: {
  direction?: "left" | "right";
  className?: string;
}) {
  return (
    <svg {...lineIcon} className={className}>
      <path
        d={
          direction === "right"
            ? "M5 12h13M13 6.5l5.5 5.5-5.5 5.5"
            : "M19 12H6M11 6.5 5.5 12l5.5 5.5"
        }
      />
    </svg>
  );
}

/** Takes a piece out of the bag. */
export function TrashIcon({ className = "icon" }: { className?: string }) {
  return (
    <svg {...lineIcon} className={className}>
      <path d="M4.5 7h15M9.5 7V5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7" />
      <path d="m6.5 7 .7 11a1.6 1.6 0 0 0 1.6 1.5h6.4a1.6 1.6 0 0 0 1.6-1.5l.7-11M10.25 11v4.5M13.75 11v4.5" />
    </svg>
  );
}

export function CloseIcon({ className = "icon" }: { className?: string }) {
  return (
    <svg {...lineIcon} className={className}>
      <path d="m6.5 6.5 11 11M6.5 17.5l11-11" />
    </svg>
  );
}

/** A crossed circle: this option cannot be ordered right now. */
export function UnavailableIcon({
  className = "icon",
}: {
  className?: string;
}) {
  return (
    <svg {...lineIcon} className={className}>
      <circle cx="12" cy="12" r="8" />
      <path d="M6.5 17.5 17.5 6.5" />
    </svg>
  );
}

export function PlayIcon({ className = "icon" }: { className?: string }) {
  return (
    <svg {...lineIcon} className={className}>
      <path d="M9 6.5v11l8.5-5.5z" fill="currentColor" />
    </svg>
  );
}

/** YouTube's mark in the icon set's own line weight, for links to a video. */
export function YouTubeIcon({ className = "icon" }: { className?: string }) {
  return (
    <svg {...lineIcon} className={className}>
      <rect x="2.75" y="5.75" width="18.5" height="12.5" rx="3.75" />
      <path d="M10.25 9.25v5.5l4.75-2.75z" fill="currentColor" stroke="none" />
    </svg>
  );
}
