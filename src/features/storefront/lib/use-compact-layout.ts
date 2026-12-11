import { useCallback, useSyncExternalStore } from "react";
import { foldedSummaryQuery, phoneLayoutQuery } from "./motion";

/** Whether a media query matches; follows resizes. */
function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Phone layout: the checkout moves its steps out of the title row. */
export function useCompactLayout(): boolean {
  return useMediaQuery(phoneLayoutQuery);
}

/** Phones and narrow windows: the checkout folds the order summary into
 * one line above the form. */
export function useFoldedSummary(): boolean {
  return useMediaQuery(foldedSummaryQuery);
}
