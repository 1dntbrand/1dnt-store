import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import robots from "../../src/app/robots";
import sitemap from "../../src/app/sitemap";
import { seoConfig } from "../../src/config/seo.config";
import { variantPrices } from "../../src/domain/commerce/catalog";
import { serializeJsonLd } from "../../src/features/seo/json-ld";
import { llmsText } from "../../src/features/seo/llms";
import {
  breadcrumbSchema,
  organizationSchema,
  productSchema,
} from "../../src/features/seo/schema";

const environment = process.env.VERCEL_ENV;
afterEach(() => {
  if (environment === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = environment;
});

test("Production robots.txt closes private addresses and names the sitemap", () => {
  process.env.VERCEL_ENV = "production";
  const result = robots();
  assert.deepEqual(result.rules, {
    userAgent: "*",
    allow: "/",
    disallow: [...seoConfig.routes.disallow],
  });
  assert.equal(result.sitemap, `${seoConfig.siteUrl}/sitemap.xml`);
});

test("Preview and Development deployments close the whole site", () => {
  for (const name of ["preview", "development"]) {
    process.env.VERCEL_ENV = name;
    assert.deepEqual(robots(), { rules: { userAgent: "*", disallow: "/" } });
  }
});

test("the sitemap lists every public page in every language", () => {
  const entries = sitemap();
  const urls = entries.map((entry) => new URL(entry.url).pathname);
  for (const path of [
    ...seoConfig.routes.noindex,
    ...seoConfig.routes.disallow,
  ])
    assert.ok(!urls.includes(path), `${path} must stay out of the sitemap`);
  assert.deepEqual(urls, ["/en", "/pl", "/ru", "/uk"]);
  assert.deepEqual(entries[0].alternates?.languages, {
    en: `${seoConfig.siteUrl}/en`,
    pl: `${seoConfig.siteUrl}/pl`,
    ru: `${seoConfig.siteUrl}/ru`,
    uk: `${seoConfig.siteUrl}/uk`,
    "x-default": `${seoConfig.siteUrl}/pl`,
  });
});

test("JSON-LD text cannot close its script tag", () => {
  const html = serializeJsonLd({ name: "</script><script>alert(1)</script>&" });
  assert.ok(!html.includes("<") && !html.includes(">") && !html.includes("&"));
  assert.deepEqual(JSON.parse(html), {
    name: "</script><script>alert(1)</script>&",
  });
});

test("a product with several sizes is offered as a price range in złoty", () => {
  const product = productSchema({
    path: "/products/collar",
    name: "Collar Base BioThane®",
    description: "A collar.",
    images: ["/assets/collar.jpg"],
    prices: Object.values(variantPrices("base", "collar")),
    inStock: true,
  });
  assert.deepEqual(product.offers, {
    "@type": "AggregateOffer",
    lowPrice: "150.00",
    highPrice: "190.00",
    offerCount: 3,
    url: `${seoConfig.siteUrl}/products/collar`,
    priceCurrency: "PLN",
    availability: "https://schema.org/InStock",
    itemCondition: "https://schema.org/NewCondition",
    seller: { "@id": `${seoConfig.siteUrl}/#organization` },
  });
});

test("breadcrumbs count from 1 with absolute addresses", () => {
  const trail = breadcrumbSchema([
    { name: "Home", path: "/" },
    { name: "Collars", path: "/collars" },
  ]);
  assert.deepEqual(trail.itemListElement, [
    {
      "@type": "ListItem",
      position: 1,
      name: "Home",
      item: `${seoConfig.siteUrl}/`,
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Collars",
      item: `${seoConfig.siteUrl}/collars`,
    },
  ]);
});

test("the store describes itself in the visitor's language", () => {
  const store = organizationSchema("pl");
  assert.equal(store.description, seoConfig.home.pl.description);
  assert.equal(store.email, seoConfig.contacts.email);
});

test("llms.txt takes prices and delivery from the commerce rules", () => {
  const text = llmsText();
  assert.match(text, /^# ONE IDENTITY\n\n> /);
  assert.match(text, /- Collars: Sizes S, M, L; 150 zł–190 zł/);
  assert.match(text, /- Harnesses: Sizes S, M, L; 230 zł–310 zł/);
  assert.match(text, /InPost pickup points in Poland: 16\.99 zł per order/);
});
