"use client";

import type { CountryCode } from "libphonenumber-js/max";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useStorefront } from "../storefront-context";
import {
  commonCountries,
  findCountries,
  phoneCountries,
} from "../lib/phone-countries";
import { CloseButton } from "./close-button";
import { CountryFlag } from "./country-flag";

/** Phones show the list on the whole screen; CSS uses the same width. */
const fullScreenQuery = "(max-width: 640px)";
const LIST_HEIGHT = 400;
const GAP = 4;

/**
 * The list of countries for the phone field: flags, a search by name or
 * code. Under the field on wide screens, the whole screen on phones.
 */
export function PhoneCountryPicker({
  anchor,
  selected,
  onPick,
  onClose,
}: {
  /** The field the list opens under. */
  anchor: RefObject<HTMLElement | null>;
  selected: CountryCode;
  onPick: (country: CountryCode) => void;
  onClose: () => void;
}) {
  const { t, language } = useStorefront((state) => ({
    t: state.t,
    language: state.language,
  }));
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const pressedOutside = useRef(false);
  const all = useMemo(() => phoneCountries(language), [language]);
  const [search, setSearch] = useState("");
  const found = useMemo(() => findCountries(all, search), [all, search]);
  // The row Enter picks: the country of the number, then the best match.
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      all.findIndex(({ code }) => code === selected),
    ),
  );
  const close = useEffectEvent(onClose);

  useLayoutEffect(() => {
    const element = dialog.current;
    const field = anchor.current;
    if (!element || !field) return;
    const onPhone = window.matchMedia(fullScreenQuery).matches;
    if (!onPhone) {
      // Under the field, or over it where there is more room above.
      const box = field.getBoundingClientRect();
      const below = window.innerHeight - box.bottom - GAP * 3;
      const above = box.top - GAP * 3;
      const up = below < Math.min(LIST_HEIGHT, 280) && above > below;
      const width = Math.min(Math.max(box.width, 320), window.innerWidth - 32);
      element.style.width = `${width}px`;
      element.style.left = `${Math.max(16, Math.min(box.left, window.innerWidth - width - 16))}px`;
      element.style.maxHeight = `${Math.min(LIST_HEIGHT, up ? above : below)}px`;
      if (up) element.style.bottom = `${window.innerHeight - box.top + GAP}px`;
      else element.style.top = `${box.bottom + GAP}px`;
    }
    if (!element.open) element.showModal();
    // Ready to type where there is a keyboard; on a touch screen it would
    // cover half of the list.
    const typing = window.matchMedia("(hover: hover) and (pointer: fine)");
    const start = !onPhone && typing.matches ? searchBox.current : element;
    start?.focus({ preventScroll: true });
    const row = list.current?.querySelector<HTMLElement>(
      '[aria-selected="true"]',
    );
    if (row && list.current)
      list.current.scrollTop =
        row.offsetTop - (list.current.clientHeight - row.offsetHeight) / 2;

    // The window turned or resized: the list no longer fits its place.
    const { innerWidth } = window;
    const onResize = () => {
      if (window.innerWidth !== innerWidth) close();
    };
    // Back closes the checkout; the list does not outlive it.
    const onBack = () => close();
    // Room under the last row for the phone's own keyboard.
    const view = window.visualViewport;
    const onView = () => {
      const hidden = view ? window.innerHeight - view.height * view.scale : 0;
      element.style.setProperty("--keyboard", `${Math.max(0, hidden)}px`);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("popstate", onBack);
    view?.addEventListener("resize", onView);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("popstate", onBack);
      view?.removeEventListener("resize", onView);
      element.close();
    };
  }, [anchor]);

  const rowId = (code: string) => `${id}-${code}`;

  // The row the arrows are on stays in sight. Not scrollIntoView: it may
  // move what is behind the list too.
  const moved = useRef(false);
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>("[data-active]");
    if (!moved.current || !box || !row) return;
    moved.current = false;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight)
      box.scrollTop = bottom - box.clientHeight;
  }, [active]);

  function look(text: string) {
    setSearch(text);
    const first = text.trim()
      ? 0
      : all.findIndex(({ code }) => code === selected);
    setActive(Math.max(0, first));
    if (list.current) list.current.scrollTop = 0;
  }

  function onKeyDown(event: KeyboardEvent) {
    // Inside the checkout's form: its own keys (Enter sends it) stay out.
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      if ((event.target as HTMLElement).closest("button")) return;
      event.preventDefault();
      const country = found[active];
      if (country) onPick(country.code);
      return;
    }
    const last = found.length - 1;
    const steps: Record<string, number> = {
      ArrowDown: active === last ? 0 : active + 1,
      ArrowUp: active === 0 ? last : active - 1,
      PageDown: Math.min(last, active + 7),
      PageUp: Math.max(0, active - 7),
    };
    const next = steps[event.key];
    if (next === undefined || last < 0) return;
    event.preventDefault();
    moved.current = true;
    setActive(next);
  }

  const isOutside = (event: {
    target: EventTarget;
    clientX: number;
    clientY: number;
  }) => {
    const element = dialog.current;
    if (!element || event.target !== element) return false;
    const box = element.getBoundingClientRect();
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    );
  };

  return (
    <dialog
      ref={dialog}
      className="phone-countries"
      aria-label={t("phoneCountry")}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // Escape and Android's Back close a native dialog by themselves.
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = isOutside(event);
      }}
      onClick={(event) => {
        if (pressedOutside.current && isOutside(event)) onClose();
      }}
    >
      <div className="panel-top">
        <h2>{t("phoneCountry")}</h2>
        <CloseButton label={t("guideClose")} onClick={onClose} />
      </div>
      <div className="phone-countries-search">
        <input
          ref={searchBox}
          type="text"
          role="combobox"
          aria-label={t("phoneCountrySearch")}
          placeholder={t("phoneCountrySearch")}
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={
            found[active] ? rowId(found[active].code) : undefined
          }
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          value={search}
          onChange={(event) => look(event.target.value)}
        />
      </div>
      <ul
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label={t("phoneCountry")}
        tabIndex={-1}
        data-all={!search.trim() || undefined}
      >
        {found.map(({ code, name, dial }, index) => (
          <li
            key={code}
            id={rowId(code)}
            role="option"
            aria-selected={code === selected}
            data-active={index === active || undefined}
            data-last-common={
              code === commonCountries[commonCountries.length - 1] || undefined
            }
            // One highlight for the arrows and the mouse.
            onMouseMove={() => {
              if (index !== active) setActive(index);
            }}
            // The search keeps the focus.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(code)}
          >
            <CountryFlag country={code} />
            <span className="phone-countries-name">{name}</span>
            <span className="phone-countries-code">+{dial}</span>
          </li>
        ))}
      </ul>
      <p className="phone-countries-none" role="status">
        {found.length === 0 && t("phoneCountryNone")}
      </p>
    </dialog>
  );
}
