import { variantLimit } from "@/domain/commerce/availability";
import {
  variantColours,
  variantSizes,
  type Collection,
  type ProductKind,
} from "@/domain/commerce/catalog";
import {
  defaultFields,
  withMadeSizes,
  type FieldName,
  type Fields,
} from "./storage";

interface SetPiece {
  collection: Collection;
  kind: ProductKind;
  colour: FieldName;
  /** Absent for the Elegant leash: it has one length. */
  size?: FieldName;
}

/** A product's colour → the other pieces its set builder offers with it. */
const setPieces: Partial<Record<FieldName, readonly SetPiece[]>> = {
  collarColour: [
    {
      collection: "base",
      kind: "leash",
      colour: "collarSetLeashColour",
      size: "collarSetLeashLength",
    },
  ],
  leashColour: [
    {
      collection: "base",
      kind: "collar",
      colour: "collarBundleColour",
      size: "collarSize",
    },
  ],
  harnessColour: [
    {
      collection: "base",
      kind: "leash",
      colour: "harnessSetLeashColour",
      size: "harnessSetLeashLength",
    },
    {
      collection: "base",
      kind: "collar",
      colour: "tripleCollarColour",
      size: "tripleCollarSize",
    },
  ],
  elegantCollarColour: [
    {
      collection: "elegant",
      kind: "leash",
      colour: "elegantCollarSetLeashColour",
    },
  ],
  elegantLeashColour: [
    {
      collection: "elegant",
      kind: "collar",
      colour: "elegantLeashSetCollarColour",
      size: "elegantLeashSetCollarSize",
    },
  ],
  elegantHarnessColour: [
    {
      collection: "elegant",
      kind: "leash",
      colour: "elegantHarnessSetLeashColour",
    },
    {
      collection: "elegant",
      kind: "collar",
      colour: "elegantTripleCollarColour",
      size: "elegantTripleCollarSize",
    },
  ],
};

/**
 * The piece's colour that goes with `colour`: the same one or, where the
 * piece is not made in two colours, the first of the two ("khaki-orange" →
 * "khaki"). Only a colour that can be bought now.
 */
function matchingColour({ collection, kind }: SetPiece, colour: string) {
  const made = variantColours(collection, kind);
  return [colour, colour.split("-")[0]].find(
    (candidate) =>
      made.includes(candidate) &&
      variantSizes({ collection, kind, colour: candidate }).some(
        (size) =>
          variantLimit({ collection, kind, colour: candidate, size }) > 0,
      ),
  );
}

/**
 * Sets a field. When it is a product's colour, the other pieces of its set
 * change to match, except a piece whose colour the shopper changed: that
 * choice stays.
 */
export function withField(
  fields: Fields,
  name: FieldName,
  value: string,
): Fields {
  const next = { ...fields, [name]: value };
  for (const piece of setPieces[name] ?? []) {
    const { collection, kind, colour, size } = piece;
    const before = matchingColour(piece, fields[name]);
    const after = matchingColour(piece, value);
    if (!after || (before && fields[colour] !== before)) continue;
    // A two-colour leash comes in one length only, so that length was not the
    // shopper's choice: the next colour starts from the usual one again.
    if (
      size &&
      !variantSizes({ collection, kind, colour: fields[colour] }).includes(
        defaultFields[size],
      )
    )
      next[size] = defaultFields[size];
    next[colour] = after;
  }
  return withMadeSizes(next);
}
