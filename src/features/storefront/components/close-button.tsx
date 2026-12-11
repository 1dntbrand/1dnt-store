"use client";
import { lineIcon } from "./icons";

/** One close control for every dialog: same size, icon and hover state. */
export function CloseButton({
  label,
  onClick,
  className = "",
}: {
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-button dialog-close ${className}`}
      aria-label={label}
      onClick={onClick}
    >
      <svg {...lineIcon} strokeWidth={1.65}>
        <path d="m6 6 12 12M6 18 18 6" />
      </svg>
    </button>
  );
}
