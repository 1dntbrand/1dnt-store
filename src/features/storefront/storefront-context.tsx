"use client";

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { createStorefrontStore, type StorefrontState } from "./store";
import { CART_STORAGE_KEY, validCategory } from "./lib/storage";
import { markPageReady } from "./lib/fade-on-change";
import { scrollBehavior } from "./lib/motion";
import type { Language } from "./lib/catalog";
import { showLanguageInAddress } from "./lib/language";
import { isPlainClick } from "./lib/category-nav";
import {
  dropOverlayEntry,
  forgetStaleOverlayEntry,
  onOverlayBack,
  pushOverlayEntry,
} from "./lib/back-closes";

const StorefrontContext = createContext<ReturnType<
  typeof createStorefrontStore
> | null>(null);

export function StorefrontProvider({
  initialLanguage,
  titles,
  children,
}: {
  initialLanguage: Language;
  /** The page's title in each language, for the tab after a switch. */
  titles?: Readonly<Record<Language, string>>;
  children: ReactNode;
}) {
  const [store] = useState(() => createStorefrontStore(initialLanguage));
  // Saved choices (category, colours, bag) apply before the first paint, so
  // the page never shows defaults first and then rearranges itself.
  useLayoutEffect(() => {
    store.getState().restore();
    markPageReady();
  }, [store]);
  useEffect(() => {
    // An overlay entry restored with the page after a reload has no overlay.
    forgetStaleOverlayEntry();
    let pendingScroll = 0;
    // A reload or Back/Forward restores the shopper's own scroll position;
    // only a fresh visit to a shared #collection/... address, or a link
    // followed on the page, should move.
    const navigation = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    const freshVisit = !navigation || navigation.type === "navigate";
    let linkFollowed = -Infinity;
    function syncHash(arriving = false) {
      window.cancelAnimationFrame(pendingScroll);
      const [section, requested] = window.location.hash.slice(1).split("/");
      const state = store.getState();
      state.closeAllDialogs();
      const collection =
        section === "collection"
          ? "base"
          : section === "elegant"
            ? "elegant"
            : null;
      if (collection) {
        if (validCategory(collection, requested))
          state.setCategory(collection, requested);
        if (arriving ? freshVisit : performance.now() - linkFollowed < 500)
          pendingScroll = window.requestAnimationFrame(() =>
            document.getElementById(section)?.scrollIntoView({
              block: "start",
              // Arriving on a shared link lands there; a click glides.
              behavior: arriving ? "instant" : scrollBehavior(),
            }),
          );
      }
    }
    // Links are told by their click: popstate comes for them as well as for
    // Back and Forward.
    const onLink = (event: MouseEvent) => {
      const link =
        event.target instanceof Element &&
        event.target.closest<HTMLAnchorElement>("a[href^='#']");
      if (!link || !isPlainClick(event)) return;
      linkFollowed = performance.now();
      // Already at this address: no hashchange will follow.
      if (link.hash === window.location.hash) syncHash();
    };
    document.addEventListener("click", onLink);
    syncHash(true);
    const onHashChange = () => syncHash();
    document.documentElement.lang = store.getState().language;
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.language !== previous.language) {
        document.documentElement.lang = state.language;
        // The address and the tab follow the language, without a reload:
        // /pl#collection becomes /en#collection, the reading place stays.
        const language = state.language as Language;
        showLanguageInAddress(language);
        if (titles) document.title = titles[language];
      }
      // One history entry per open overlay, whichever dialog is showing.
      if (state.activeDialog && !previous.activeDialog) pushOverlayEntry();
      if (!state.activeDialog && previous.activeDialog) dropOverlayEntry();
    });
    const stopBack = onOverlayBack(() => {
      if (!store.getState().activeDialog) return;
      store.getState().closeDialog();
      // Back from a page opened over another dialog returns to that dialog,
      // which needs a history entry of its own for the next Back.
      if (store.getState().activeDialog) pushOverlayEntry();
    });
    window.addEventListener("hashchange", onHashChange);
    // Another tab changed the bag: paid it, added to it, or cleared the
    // site's data (key null). Without this, the next change here would save
    // this tab's old bag over it and bring paid items back.
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === CART_STORAGE_KEY)
        store.getState().syncCart();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener("storage", onStorage);
      stopBack();
      window.cancelAnimationFrame(pendingScroll);
      window.removeEventListener("hashchange", onHashChange);
      document.removeEventListener("click", onLink);
    };
  }, [store, titles]);
  return (
    <StorefrontContext.Provider value={store}>
      {children}
    </StorefrontContext.Provider>
  );
}

export function useStorefront<T>(selector: (state: StorefrontState) => T): T {
  const store = useContext(StorefrontContext);
  if (!store) throw new Error("StorefrontProvider is required");
  return useStore(store, useShallow(selector));
}
