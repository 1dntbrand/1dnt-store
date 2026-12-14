// Verifies a pickup point against InPost before the order is created.
// The browser sends only the id; everything the order keeps comes from InPost.
// Points API (public, no token): https://api-shipx-pl.easypack24.net/v1/points/{id}

/** What the order keeps about the pickup point. */
export type VerifiedPickupPoint = {
  id: string;
  country: "PL";
  /** InPost point type, e.g. "parcel_locker" or "pop". */
  type: string;
  /** "line1, line2" as InPost returns it. */
  address: string;
};

export type PickupVerification =
  | { ok: true; point: VerifiedPickupPoint }
  // Unknown, closed, foreign or not taking parcels: choose another point.
  | { ok: false; code: "pickup_unsupported" }
  // InPost did not answer: the shopper can try again.
  | { ok: false; code: "pickup_unavailable" };

/** The part of an InPost point reply this store reads. */
export type InpostPoint = {
  name: string;
  status: string;
  type: string[];
  functions: string[];
  address: { line1: string; line2: string };
  address_details: { post_code: string };
};

/** Finds a point by id. Resolves null when InPost does not know it;
 * rejects when InPost cannot be reached. */
export type PointLookup = (id: string) => Promise<InpostPoint | null>;

export const POINTS_URL = "https://api-shipx-pl.easypack24.net/v1/points";
const LOOKUP_TIMEOUT_MS = 5_000;

// The checkout offers these outside Production when there is no GeoWidget
// token (src/features/storefront/lib/inpost-geowidget.ts).
const demoPoints: Record<string, InpostPoint> = {
  "WAW-DEMO": demoPoint("WAW-DEMO", "Adres testowy 1", "00-001", "Warszawa"),
  "KRK-DEMO": demoPoint("KRK-DEMO", "Adres testowy 2", "30-001", "Kraków"),
};

function demoPoint(
  name: string,
  street: string,
  postCode: string,
  city: string,
): InpostPoint {
  return {
    name,
    status: "Operating",
    type: ["parcel_locker"],
    functions: ["parcel_collect"],
    address: { line1: street, line2: `${postCode} ${city}` },
    address_details: { post_code: postCode },
  };
}

const demoLookup: PointLookup = async (id) => demoPoints[id] ?? null;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** Whether an answer has every field of a point this store reads. */
export function isInpostPoint(value: unknown): value is InpostPoint {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.status === "string" &&
    isTextList(value.type) &&
    isTextList(value.functions) &&
    isRecord(value.address) &&
    typeof value.address.line1 === "string" &&
    typeof value.address.line2 === "string" &&
    isRecord(value.address_details) &&
    typeof value.address_details.post_code === "string"
  );
}

/**
 * Asks the InPost points API about one point. InPost answers an unknown
 * point with 200 and key "point_not_found". Any other answer without the
 * fields this store reads means the API changed: that rejects like an
 * outage, so the shopper may try again and the developer hears of it.
 */
export const shipxLookup: PointLookup = async (id) => {
  const response = await fetch(`${POINTS_URL}/${encodeURIComponent(id)}`, {
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`InPost points API replied ${response.status}`);
  }

  const body: unknown = await response.json();
  if (isRecord(body) && body.key === "point_not_found") return null;
  if (!isInpostPoint(body)) {
    throw new Error("InPost points API answered in an unknown shape");
  }
  return body;
};

/** Applies the store's rules to a point InPost knows. null: the point
 * cannot take this store's parcels. */
export function toVerifiedPoint(
  point: InpostPoint,
): VerifiedPickupPoint | null {
  if (
    point.status !== "Operating" ||
    !point.functions.includes("parcel_collect") ||
    !/^\d{2}-\d{3}$/.test(point.address_details.post_code)
  ) {
    return null;
  }

  return {
    id: point.name,
    country: "PL",
    type: point.type[0] ?? "unknown",
    address: [point.address.line1, point.address.line2]
      .filter(Boolean)
      .join(", "),
  };
}

// Demo points are accepted only outside Production; there the real API
// answers for everything else, so a preview can also use a real point.
const defaultLookup: PointLookup = (id) =>
  process.env.VERCEL_ENV !== "production" && id in demoPoints
    ? demoLookup(id)
    : shipxLookup(id);

/** Checks the point the shopper picked. Payment opens only after ok: true. */
export async function verifyPickupPoint(
  pointId: string,
  lookup: PointLookup = defaultLookup,
): Promise<PickupVerification> {
  let point: InpostPoint | null;
  try {
    point = await lookup(pointId);
  } catch (error) {
    console.error("InPost point lookup failed", {
      pointId,
      error: String(error),
    });
    return { ok: false, code: "pickup_unavailable" };
  }

  if (point === null) {
    return { ok: false, code: "pickup_unsupported" };
  }

  const verified = toVerifiedPoint(point);
  if (verified === null) {
    return { ok: false, code: "pickup_unsupported" };
  }
  return { ok: true, point: verified };
}
