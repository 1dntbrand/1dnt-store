// llms.txt (https://llmstxt.org): a short Markdown summary of the store for
// AI assistants and answer engines. Built from the SEO config, the
// catalogue and the storefront's own texts, so it never drifts from them.

import { absoluteUrl, localizedPath, seoConfig } from "@/config/seo.config";
import {
  collections,
  variantPrices,
  type Collection,
  type ProductKind,
} from "@/domain/commerce/catalog";
import { SHIPPING_PRICE } from "@/domain/commerce/shipping";
import messages from "@/features/storefront/data/messages.json";

// AI assistants get the English texts, whatever the store's default.
const language = "en";
const text = (key: keyof typeof messages) => messages[key][language];

const collectionText: Record<
  Collection,
  { title: keyof typeof messages; about: keyof typeof messages }
> = {
  base: { title: "collectionTitle", about: "baseDescription" },
  elegant: { title: "elegantCollectionTitle", about: "elegantFullDescription" },
};

const kinds: { kind: ProductKind; label: string; sizes: string }[] = [
  { kind: "collar", label: "Collars", sizes: "Sizes" },
  { kind: "leash", label: "Leashes", sizes: "Lengths (m)" },
  { kind: "harness", label: "Harnesses", sizes: "Sizes" },
];

const zloty = (minorUnits: number) =>
  `${(minorUnits / 100).toFixed(2).replace(/\.00$/, "")} zł`;

function priceRange(values: number[]) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? zloty(low) : `${zloty(low)}–${zloty(high)}`;
}

function collectionSection(collection: Collection) {
  const { title, about } = collectionText[collection];
  const lines = kinds.map(({ kind, label, sizes }) => {
    const prices = variantPrices(collection, kind);
    return `- ${label}: ${sizes} ${Object.keys(prices).join(", ")}; ${priceRange(Object.values(prices))}`;
  });
  return [`### ${text(title)}`, "", text(about), "", ...lines].join("\n");
}

export function llmsText(): string {
  const { brand, contacts, home } = seoConfig;
  return [
    `# ${brand.name}`,
    "",
    `> ${home[language].description}`,
    "",
    `${brand.name} (${brand.shortName}) makes dog collars, leashes and harnesses by hand from BioThane®, founded in ${brand.foundingYear}. The online store is available in English, Polish, Russian and Ukrainian. Prices are in Polish złoty and include 23% VAT.`,
    "",
    "## Store",
    "",
    `- [Online store](${absoluteUrl(localizedPath("en", "/"))}): the full catalogue with colours and sizes, size guides, FAQ, delivery, payment and return terms. Also in Polish (${absoluteUrl(localizedPath("pl", "/"))}), Russian (${absoluteUrl(localizedPath("ru", "/"))}) and Ukrainian (${absoluteUrl(localizedPath("uk", "/"))})`,
    "",
    "## Collections",
    "",
    ...collections.map(collectionSection).join("\n\n").split("\n"),
    "",
    `Sets: ${text("catalogSetOffer")}`,
    "",
    "## Delivery",
    "",
    `- InPost pickup points in Poland: ${zloty(SHIPPING_PRICE)} per order`,
    "",
    "## Contact",
    "",
    `- Email: ${contacts.email}`,
    `- Phone: ${contacts.phone}`,
    ...Object.entries(seoConfig.social)
      .filter(([, url]) => url !== "")
      .map(
        ([name, url]) => `- ${name[0].toUpperCase()}${name.slice(1)}: ${url}`,
      ),
    "",
  ].join("\n");
}
