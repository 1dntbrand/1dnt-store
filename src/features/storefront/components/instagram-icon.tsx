import { lineIcon } from "./icons";
export function InstagramIcon() {
  return (
    <svg {...lineIcon} strokeWidth={1.65}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.5" cy="6.5" r=".9" fill="currentColor" stroke="none" />
    </svg>
  );
}
