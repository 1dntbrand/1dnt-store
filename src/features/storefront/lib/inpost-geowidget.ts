import type { DetailedHTMLProps, HTMLAttributes } from "react";

// InPost GeoWidget v5 (PL market).
// Docs: https://dokumentacja-inpost.atlassian.net/wiki/spaces/PL/pages/50069505/Geowidget+v5+PL+Market
// API: https://geowidget.inpost.pl/docs/interfaces/ApiInterface.html

/** What the checkout keeps: the id goes to the server, the rest is for display
 * until the server verifies the point (exercise 09). */
export type PickupPoint = {
  id: string;
  address: string;
  description: string;
};

/** The part of the widget's PointInterface this store uses. */
type GeowidgetPoint = {
  name: string;
  address?: { line1?: string; line2?: string };
  location_description?: string;
};

type GeowidgetApi = {
  addPointSelectedCallback: (callback: (point: GeowidgetPoint) => void) => void;
};

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "inpost-geowidget": DetailedHTMLProps<
        HTMLAttributes<HTMLElement>,
        HTMLElement
      > & { token: string; language: string; config: string };
    }
  }
}

const token = process.env.NEXT_PUBLIC_INPOST_GEOWIDGET_TOKEN ?? "";
const isProduction = process.env.NEXT_PUBLIC_VERCEL_ENV === "production";

/**
 * widget — the real map.
 * demo — no token outside Production: a labelled list of test points, so the
 *   checkout can be built and tested before Nadya's InPost account exists.
 * unavailable — no token in Production: nothing to choose from; the server
 *   (exercise 09) would reject a demo point anyway.
 */
export const pickupMode: "widget" | "demo" | "unavailable" = token
  ? "widget"
  : isProduction
    ? "unavailable"
    : "demo";

// The production widget everywhere: its token allows 1dnt.eu and *.1dnt.eu
// (InPost Manager), so dev.1dnt.eu shows the real map too. The points are
// real and the server checks them in InPost's production API. Localhost is
// not on the token's list: Development gets no token and uses demo points.
const widgetHost = "https://geowidget.inpost.pl";

export const demoPickupPoints: readonly PickupPoint[] = [
  {
    id: "WAW-DEMO",
    address: "Adres testowy 1, 00-001 Warszawa",
    description: "Punkt testowy A",
  },
  {
    id: "KRK-DEMO",
    address: "Adres testowy 2, 30-001 Kraków",
    description: "Punkt testowy B",
  },
];

// The widget speaks pl, en and uk; Russian-speaking shoppers get English.
export const widgetLanguage = (language: string) =>
  language === "pl" || language === "uk" ? language : "en";

let loading: Promise<void> | null = null;

/** Loads the widget script and styles once per page. A failed load is not
 * cached, so «Try again» really retries. */
function loadGeowidget(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = `${widgetHost}/inpost-geowidget.css`;
    document.head.append(style);

    const script = document.createElement("script");
    script.src = `${widgetHost}/inpost-geowidget.js`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      style.remove();
      loading = null;
      reject(new Error("InPost GeoWidget failed to load"));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Puts a map into `container` and reports every point the shopper picks.
 * Resolves once the script is loaded; rejects if it cannot be loaded.
 * Returns a cleanup that removes the map.
 *
 * The element is created with its listener attached before it is inserted,
 * so the widget's init event cannot fire before anyone listens, whether the
 * script is loaded for the first time or was loaded by an earlier opening.
 */
export async function mountGeowidget(
  container: HTMLElement,
  options: { language: string; onPoint: (point: PickupPoint) => void },
): Promise<() => void> {
  await loadGeowidget();

  const widget = document.createElement("inpost-geowidget");
  widget.setAttribute("token", token);
  widget.setAttribute("language", widgetLanguage(options.language));
  // Pickup points for prepaid parcels: Paczkomat and PaczkoPunkt.
  widget.setAttribute("config", "parcelCollect");
  widget.addEventListener("inpost.geowidget.init", (event) => {
    const api = (event as CustomEvent<{ api: GeowidgetApi }>).detail.api;
    api.addPointSelectedCallback((point) =>
      options.onPoint(toPickupPoint(point)),
    );
  });
  container.replaceChildren(widget);

  return () => widget.remove();
}

function toPickupPoint(point: GeowidgetPoint): PickupPoint {
  return {
    id: point.name,
    address: [point.address?.line1, point.address?.line2]
      .filter(Boolean)
      .join(", "),
    description: point.location_description ?? "",
  };
}
