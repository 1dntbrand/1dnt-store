import { Arimo, Gelasio } from "next/font/google";

// The store's two typefaces, downloaded at build time and served from the
// site itself (no request to Google from the browser). Each is a metric
// copy of the system font the design was drawn in, so every device shows
// the same letters at the same widths: Android has neither Arial nor
// Georgia. Both root layouts and the two global pages put these variables
// on <html>; the CSS reads them through --font-body and --font-accent
// (tokens.css).

/** Body text: Arimo, Arial's widths, with real 500 and 600 weights. Latin
 * and Latin Extended (Polish, and the "ł" of every price) are preloaded;
 * the Cyrillic file loads on the Russian and Ukrainian pages. */
export const sans = Arimo({
  subsets: ["latin", "latin-ext"],
  variable: "--font-sans",
  display: "swap",
  fallback: ["Arial", "Helvetica", "sans-serif"],
});

/** The italic accent: Gelasio, Georgia's widths. It has no Cyrillic, so
 * Russian and Ukrainian letters fall back to Georgia itself, which it
 * copies; no generated fallback face, so that is the next font tried. */
export const serif = Gelasio({
  subsets: ["latin"],
  weight: "400",
  style: "italic",
  variable: "--font-serif",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Georgia", "serif"],
});

/** For <html className>: both variables. */
export const fontVariables = `${sans.variable} ${serif.variable}`;
