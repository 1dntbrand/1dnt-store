import { useSyncExternalStore } from "react";
import { phoneLayoutQuery } from "./motion";

// Phone layout: the checkout folds the order summary and moves the steps
// out of the title row.

function subscribe(listener: () => void) {
  const query = window.matchMedia(phoneLayoutQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
const snapshot = () => window.matchMedia(phoneLayoutQuery).matches;
const serverSnapshot = () => false;

/** Whether the screen uses the phone layout; follows resizes. */
export function useCompactLayout(): boolean {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
