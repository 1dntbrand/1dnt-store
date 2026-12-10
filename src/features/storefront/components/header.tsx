"use client";
import { brandLinks } from "../data/brand";
import { languageMarks, languageNames, languages } from "../lib/catalog";
import { useStorefront } from "../storefront-context";
import { InstagramIcon } from "./instagram-icon";
import { flushSync } from "react-dom";
import { keepReadingPlace } from "../lib/keep-reading-place";

export function Header() {
  const { t, language, setLanguage, openDialog, cartCount, lastAdded } =
    useStorefront((state) => ({
      t: state.t,
      language: state.language,
      setLanguage: state.setLanguage,
      openDialog: state.openDialog,
      cartCount: state.cartCount,
      lastAdded: state.lastAdded,
    }));
  // Each add remounts the bag and its count, which replays their motion.
  // Siblings need keys of their own.
  const addKey = lastAdded?.stamp ?? "idle";
  return (
    <header className="site-header">
      <div className="header-left">
        <button
          className="icon-button menu-trigger"
          type="button"
          data-panel="menuPanel"
          aria-label={t("menuOpen")}
          onClick={() => openDialog("menuPanel")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        {brandLinks.instagram && (
          <a
            className="icon-button instagram-link"
            href={brandLinks.instagram}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram — 1DNT"
          >
            <InstagramIcon />
          </a>
        )}
      </div>
      <a className="brand" href="#" aria-label="ONE IDENTITY">
        <span className="mark">
          <span>1D</span>
          <span>NT</span>
        </span>
        <span className="brand-name">ONE IDENTITY</span>
      </a>
      <div className="header-tools">
        <select
          className="language-select select-control"
          aria-label={t("languageLabel")}
          value={language}
          // A mouse or touch choice leaves no focus ring; the keyboard brings it back.
          onPointerDown={(event) => {
            event.currentTarget.dataset.pointer = "";
          }}
          onKeyDown={(event) => {
            delete event.currentTarget.dataset.pointer;
          }}
          onChange={(event) => {
            const next = event.target.value;
            // Same place on the page in the new language.
            keepReadingPlace(() => flushSync(() => setLanguage(next)));
          }}
        >
          {languages.map((code) => (
            <option
              key={code}
              value={code}
              lang={code}
              aria-label={languageNames[code]}
            >
              {languageMarks[code]}
            </option>
          ))}
        </select>
        <button
          className="cart-button"
          type="button"
          data-panel="cartPanel"
          aria-label={`${t("bagAction")} (${cartCount})`}
          onClick={() => openDialog("cartPanel")}
        >
          {/* The handles reach inside the bag, so they stay attached when
              they lift on hover. */}
          <svg
            key={`bag-${addKey}`}
            className="cart-bag"
            data-bump={lastAdded ? true : undefined}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M5 8h14l1 13H4L5 8Z" />
            <path
              className="cart-bag-handles"
              d="M9 10.5V6a3 3 0 0 1 6 0v4.5"
            />
          </svg>
          <span className="cart-label">{t("bagAction")}</span>
          <span
            className="cart-count"
            key={`count-${addKey}`}
            data-bump={lastAdded ? true : undefined}
          >
            {cartCount}
          </span>
        </button>
      </div>
    </header>
  );
}
