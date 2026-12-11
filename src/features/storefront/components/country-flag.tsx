"use client";

import { useEffect, useState } from "react";

// Pictures, not flag emoji: Windows draws those as two letters. All flags
// come in one file of their own, asked for when the checkout opens.
type Flags = Map<string, string>;
let flags: Flags | null = null;
let loading: Promise<Flags> | null = null;

function loadFlags() {
  loading ??= import("country-flag-icons/string/3x2").then(
    (all) =>
      (flags = new Map(
        Object.entries(all).map(([country, picture]) => [
          country,
          `url("data:image/svg+xml,${encodeURIComponent(picture)}")`,
        ]),
      )),
    (error: unknown) => {
      // Offline for a moment: the next flag asks again.
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** A country's flag; a plain patch until the flags have loaded. */
export function CountryFlag({ country }: { country: string }) {
  const [all, setAll] = useState(flags);
  useEffect(() => {
    if (all) return;
    let gone = false;
    loadFlags().then(
      (loaded) => {
        if (!gone) setAll(loaded);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [all]);
  const picture = all?.get(country);
  return (
    <span
      className="country-flag"
      aria-hidden="true"
      style={picture ? { backgroundImage: picture } : undefined}
    />
  );
}
