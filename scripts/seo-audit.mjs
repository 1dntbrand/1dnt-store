#!/usr/bin/env node
// SEO check of the store, with no dependencies beyond Node itself.
//
//   npm run seo:check                      source, then a local production build
//   npm run seo:check -- --source          source code only (no build needed)
//   npm run seo:check -- --url <address>   source, then a running site
//
// Every finding is critical, a warning or a pass. The score starts at 100:
// a critical finding costs 10 points, a warning 3. The command exits with
// code 1 when anything critical is found. SEO_GUIDE.md explains the rules.

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, styleText } from "node:util";

const root = fileURLToPath(new URL("..", import.meta.url));
const crawler =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const limits = { title: [10, 60], description: [140, 160] };
const penalty = { critical: 10, warning: 3 };

const { values: options } = parseArgs({
  options: {
    source: { type: "boolean", default: false },
    url: { type: "string" },
    port: { type: "string", default: "3999" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (options.help) {
  console.log(
    readFileSync(fileURLToPath(import.meta.url), "utf8")
      .split("\n")
      .slice(1, 10)
      .join("\n")
      .replace(/^\/\/ ?/gm, ""),
  );
  process.exit(0);
}

// The same environment files `next start` reads, so the config sees the
// same NEXT_PUBLIC_SITE_URL. Earlier files win, as in Next.js.
for (const file of [
  ".env.production.local",
  ".env.local",
  ".env.production",
  ".env",
]) {
  if (existsSync(join(root, file))) process.loadEnvFile(join(root, file));
}
// Node reads the TypeScript config directly; its note that package.json
// names no module type is noise here.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  const code = typeof rest[0] === "object" ? rest[0]?.code : rest[1];
  if (code !== "MODULE_TYPELESS_PACKAGE_JSON") emitWarning(warning, ...rest);
};
const { seoConfig, publicPaths } = await import(
  pathToFileURL(join(root, "src/config/seo.config.ts")).href
);
const languages = Object.keys(seoConfig.locales);

// ── Report ───────────────────────────────────────────────────────────────

const findings = [];
let section = "";
const record = (level, message) => findings.push({ section, level, message });
const pass = (message) => record("pass", message);
const warn = (message) => record("warning", message);
const fail = (message) => record("critical", message);
const paint = (format, text) =>
  styleText(format, text, { stream: process.stdout });

function begin(title) {
  section = title;
  console.log(`\n${paint("bold", title)}`);
}

function flush() {
  const marks = {
    pass: paint("green", "✔"),
    warning: paint("yellow", "⚠"),
    critical: paint("red", "✖"),
  };
  for (const finding of findings.filter(
    (item) => item.section === section && !item.printed,
  )) {
    console.log(`  ${marks[finding.level]} ${finding.message}`);
    finding.printed = true;
  }
}

function summary() {
  const count = (level) =>
    findings.filter((item) => item.level === level).length;
  const critical = count("critical");
  const warnings = count("warning");
  const score = Math.max(
    0,
    100 - critical * penalty.critical - warnings * penalty.warning,
  );
  const colour = critical ? "red" : warnings ? "yellow" : "green";
  console.log(
    `\n${paint(["bold", colour], `SEO score: ${score}/100`)}  ` +
      `${critical} critical, ${warnings} warning${warnings === 1 ? "" : "s"}, ${count("pass")} passed\n`,
  );
  return critical;
}

// ── Helpers ──────────────────────────────────────────────────────────────

const length = (text) => [...text].length;
const plural = (count, word, many = `${word}s`) =>
  `${count} ${count === 1 ? word : many}`;

function decode(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function attributes(tag) {
  const found = {};
  const body = tag.replace(/^<[\w-]+/, "").replace(/\/?>$/, "");
  for (const [, name, double, single, bare] of body.matchAll(
    /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
  )) {
    found[name.toLowerCase()] = decode(double ?? single ?? bare ?? "");
  }
  return found;
}

const tags = (html, name) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map(([tag]) =>
    attributes(tag),
  );

/** Visible markup only: scripts, styles, templates and comments removed. */
const markup = (html) =>
  html
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

function meta(html, key) {
  const tag = tags(html, "meta").find(
    (item) => item.name === key || item.property === key,
  );
  return tag?.content;
}

function isNoindex(html, headers) {
  const directives = [
    headers.get("x-robots-tag") ?? "",
    ...tags(html, "meta")
      .filter((item) => ["robots", "googlebot"].includes(item.name))
      .map((item) => item.content ?? ""),
  ].join(",");
  return /\b(noindex|none)\b/i.test(directives);
}

const trimSlash = (path) => (path.length > 1 ? path.replace(/\/+$/, "") : path);
/** A robots.txt path pattern as a RegExp: "*" is any text, "$" the end. */
const robotsPattern = (rule) =>
  new RegExp(
    `^${rule.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}`,
  );
const disallowed = (path) =>
  seoConfig.routes.disallow.some(
    (rule) => path === trimSlash(rule) || robotsPattern(rule).test(path),
  );
// A real address for a robots pattern: "*" becomes the default language.
const sample = (rule) =>
  trimSlash(rule.replace(/\*/g, seoConfig.defaultLanguage));
/** Every public address: each page of routes.public in each language. */
const publicAddresses = publicPaths().map(trimSlash);
/** The language of an address: "/en/..." → "en", else the default. */
const languageOf = (path) => {
  const first = path.split("/")[1];
  return languages.includes(first) ? first : seoConfig.defaultLanguage;
};

function walk(directory, keep) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory())
      return entry.name === "node_modules" ? [] : walk(path, keep);
    return keep(entry.name) ? [path] : [];
  });
}

/** Width and height of a PNG or JPEG, read from the file header. */
function imageSize(buffer) {
  if (buffer.toString("ascii", 1, 4) === "PNG")
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  let offset = 2;
  while (offset < buffer.length && buffer[offset] === 0xff) {
    const marker = buffer[offset + 1];
    const size = buffer.readUInt16BE(offset + 2);
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return {
        width: buffer.readUInt16BE(offset + 7),
        height: buffer.readUInt16BE(offset + 5),
      };
    offset += 2 + size;
  }
  return null;
}

// ── Source ───────────────────────────────────────────────────────────────

function checkSource() {
  begin("Source: routes");
  const app = join(root, "src/app");
  const pages = walk(app, (name) =>
    /^page\.(tsx|ts|jsx|js|mdx)$/.test(name),
  ).map((file) => {
    const segments = relative(app, file)
      .split(sep)
      .slice(0, -1)
      .filter(
        (segment) => !/^\(.*\)$/.test(segment) && !segment.startsWith("@"),
      );
    return `/${segments.join("/")}`;
  });
  // "/[lang]/x" stands for /pl/x, /en/x and the other languages.
  const expand = (route) =>
    route.includes("[lang]")
      ? languages.map((language) => route.replace("[lang]", language))
      : [route];
  const addresses = pages.flatMap(expand);
  const { noindex } = seoConfig.routes;
  const unlisted = pages.filter((route) =>
    expand(route).some(
      (address) =>
        !publicAddresses.includes(address) &&
        !noindex.includes(address) &&
        !disallowed(address),
    ),
  );
  for (const route of unlisted)
    fail(
      `${route} is not in routes.public, routes.noindex or routes.disallow (src/config/seo.config.ts)`,
    );
  if (!unlisted.length)
    pass(
      `${plural(pages.length, "page")} (${plural(addresses.length, "address", "addresses")}), each listed as public or private in seo.config.ts`,
    );
  for (const address of [...publicAddresses, ...noindex].filter(
    (address) => !addresses.includes(address),
  ))
    fail(
      `${address} is listed in seo.config.ts, but src/app has no page for it`,
    );
  for (const address of publicAddresses.filter(disallowed))
    fail(`${address} is public, yet robots.txt disallows it`);

  const special = {
    "robots.txt": /^robots\.(ts|js|txt)$/,
    "sitemap.xml": /^sitemap\.(ts|js|xml)$/,
  };
  for (const [name, pattern] of Object.entries(special)) {
    const found = readdirSync(app).some((file) => pattern.test(file));
    if (found) pass(`${name} is generated by src/app`);
    else fail(`${name}: no robots or sitemap file in src/app`);
  }
  const llms =
    existsSync(join(app, "llms.txt")) ||
    existsSync(join(root, "public/llms.txt"));
  if (llms) pass("llms.txt is generated by src/app or served from public/");
  else
    warn("llms.txt is missing (src/app/llms.txt/route.ts or public/llms.txt)");
  flush();

  begin("Source: texts and share image");
  for (const language of languages) {
    const { title, description } = seoConfig.home[language];
    checkLength(`home (${language}) title`, title, limits.title);
    checkLength(
      `home (${language}) description`,
      description,
      limits.description,
    );
  }
  const image = join(root, "public", seoConfig.ogImage.path);
  if (!existsSync(image))
    fail(`Share image ${seoConfig.ogImage.path} is not in public/`);
  else {
    const size = imageSize(readFileSync(image));
    const { width, height } = seoConfig.ogImage;
    if (size && (size.width !== width || size.height !== height))
      warn(
        `Share image is ${size.width}×${size.height}, the config says ${width}×${height}`,
      );
    else pass(`Share image ${seoConfig.ogImage.path} (${width}×${height})`);
    if (width < 1200 || height < 630)
      warn("Share image is smaller than 1200×630");
  }
  if (!seoConfig.ogImage.alt) warn("ogImage.alt is empty");
  flush();

  begin("Source: images");
  let images = 0;
  for (const file of walk(join(root, "src"), (name) =>
    /\.(tsx|jsx)$/.test(name),
  )) {
    const code = readFileSync(file, "utf8");
    for (const match of code.matchAll(/<(img|Image)\b/g)) {
      images += 1;
      const tag = jsxTag(code, match.index);
      const line = code.slice(0, match.index).split("\n").length;
      const where = `${relative(root, file)}:${line}`;
      if (/\balt=/.test(tag)) continue;
      if (/\{\s*\.\.\./.test(tag))
        warn(`${where}: <${match[1]}> spreads props; make sure they carry alt`);
      else
        fail(
          `${where}: <${match[1]}> has no alt (use alt="" for a decorative image)`,
        );
    }
  }
  if (
    !findings.some((item) => item.section === section && item.level !== "pass")
  )
    pass(`${plural(images, "image tag")} in src, each with alt`);
  flush();
}

/** The JSX opening tag starting at index, braces and strings respected. */
function jsxTag(code, index) {
  let depth = 0;
  let quote = null;
  for (let at = index + 1; at < code.length; at += 1) {
    const char = code[at];
    if (quote) {
      if (char === quote && code[at - 1] !== "\\") quote = null;
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    else if (char === ">" && depth === 0) return code.slice(index, at + 1);
  }
  return code.slice(index);
}

function checkLength(label, text, [min, max]) {
  const size = length(text ?? "");
  if (size < min || size > max)
    warn(`${label}: ${size} characters, aim for ${min}–${max}`);
  else pass(`${label}: ${size} characters`);
}

// ── Live site ────────────────────────────────────────────────────────────

let base = "";
let siteOrigin = "";

async function get(path, headers = {}) {
  const response = await fetch(new URL(path, base), {
    redirect: "manual",
    headers: { "User-Agent": crawler, ...headers },
  });
  return { response, body: await response.text() };
}

/** A URL of the public site, mapped onto the server being checked. */
const local = (url) => {
  const parsed = new URL(url, base);
  return parsed.origin === siteOrigin
    ? `${parsed.pathname}${parsed.search}`
    : parsed.href;
};

async function checkRobots() {
  begin("robots.txt");
  const { response, body } = await get("/robots.txt");
  if (response.status !== 200) {
    fail(`robots.txt answers ${response.status}`);
    flush();
    return { sitemaps: [] };
  }
  if (!/^text\/plain/.test(response.headers.get("content-type") ?? ""))
    fail(
      `robots.txt is served as ${response.headers.get("content-type")}, not text/plain`,
    );
  const rules = [];
  const sitemaps = [];
  let agents = [];
  let inRules = false;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [, field, value] = line.match(/^([\w-]+)\s*:\s*(.*)$/) ?? [];
    if (!field) continue;
    const key = field.toLowerCase();
    if (key === "user-agent") {
      if (inRules) agents = [];
      agents.push(value.toLowerCase());
      inRules = false;
    } else if (key === "allow" || key === "disallow") {
      inRules = true;
      if (agents.includes("*") && value)
        rules.push({ allow: key === "allow", path: value });
    } else if (key === "sitemap") sitemaps.push(value);
  }
  if (!/user-agent\s*:/i.test(body)) fail("robots.txt has no User-agent line");
  const blocks = (path) => {
    const match = rules
      .filter((rule) => robotsPattern(rule.path).test(path))
      .sort(
        (a, b) =>
          b.path.length - a.path.length || Number(b.allow) - Number(a.allow),
      )[0];
    return Boolean(match && !match.allow);
  };
  if (blocks("/")) fail("robots.txt closes the whole site (Disallow: /)");
  for (const path of publicAddresses)
    if (blocks(path)) fail(`robots.txt disallows the public page ${path}`);
  for (const rule of seoConfig.routes.disallow)
    if (!blocks(rule.replace(/\*/g, seoConfig.defaultLanguage)))
      fail(`robots.txt does not disallow ${rule}`);
  if (!sitemaps.length) fail("robots.txt names no Sitemap");
  for (const url of sitemaps)
    if (!/^https?:\/\//.test(url))
      fail(`Sitemap ${url} is not an absolute URL`);
  if (
    !findings.some(
      (item) => item.section === section && item.level === "critical",
    )
  )
    pass(
      `robots.txt: ${plural(rules.length, "rule")}, sitemap ${sitemaps.join(", ")}`,
    );
  flush();
  return { sitemaps };
}

async function checkSitemap(sitemaps) {
  begin("sitemap.xml");
  const address = sitemaps[0] ?? `${base}/sitemap.xml`;
  siteOrigin = new URL(address).origin;
  const { response, body } = await get(local(address));
  if (response.status !== 200) {
    fail(`sitemap.xml answers ${response.status}`);
    flush();
    return [];
  }
  if (!/xml/.test(response.headers.get("content-type") ?? ""))
    fail(`sitemap.xml is served as ${response.headers.get("content-type")}`);
  if (
    !/<urlset\b[^>]*sitemaps\.org\/schemas\/sitemap\/0\.9/.test(body) &&
    !/<sitemapindex\b/.test(body)
  )
    fail("sitemap.xml has no <urlset> in the sitemaps.org namespace");
  const locations = [...body.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(
    ([, url]) => decode(url),
  );
  const paths = [];
  for (const url of locations) {
    if (!/^https?:\/\//.test(url)) {
      fail(`${url} in sitemap.xml is not an absolute URL`);
      continue;
    }
    const parsed = new URL(url);
    if (parsed.origin !== siteOrigin) fail(`${url} is not on ${siteOrigin}`);
    const path = trimSlash(parsed.pathname);
    paths.push(path);
    if (disallowed(path) || seoConfig.routes.noindex.includes(path))
      fail(`${url} is private but listed in sitemap.xml`);
  }
  for (const path of publicAddresses)
    if (!paths.includes(path))
      fail(`Public page ${path} is missing from sitemap.xml`);
  for (const path of paths)
    if (!publicAddresses.includes(path))
      warn(`${path} is in sitemap.xml but not in routes.public`);
  // Each entry names every language and x-default (hreflang).
  for (const [, entry] of body.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = decode(entry.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1] ?? "");
    const named = [
      ...entry.matchAll(/<xhtml:link\b[^>]*hreflang="([^"]+)"/g),
    ].map(([, code]) => code);
    const missing = [...languages, "x-default"].filter(
      (code) => !named.includes(code),
    );
    if (missing.length)
      warn(`${loc} in sitemap.xml has no hreflang for ${missing.join(", ")}`);
  }
  if (siteOrigin !== seoConfig.siteUrl)
    warn(`The site serves ${siteOrigin}, the config says ${seoConfig.siteUrl}`);
  if (
    !findings.some((item) => item.section === section && item.level !== "pass")
  )
    pass(`sitemap.xml: ${plural(locations.length, "URL")} on ${siteOrigin}`);
  flush();
  return [...new Set(paths)];
}

async function checkLlms() {
  begin("llms.txt");
  const { response, body } = await get("/llms.txt");
  if (response.status !== 200) warn(`llms.txt answers ${response.status}`);
  else {
    if (
      !/^text\/(plain|markdown)/.test(
        response.headers.get("content-type") ?? "",
      )
    )
      warn(`llms.txt is served as ${response.headers.get("content-type")}`);
    if (!/^# \S/.test(body))
      warn("llms.txt does not start with a '# Name' heading");
    else if (!/^> \S/m.test(body)) warn("llms.txt has no '> summary' line");
    else
      pass(
        `llms.txt: ${plural(body.split("\n").length, "line")}, heading and summary present`,
      );
  }
  flush();
}

const organizationTypes = new Set([
  "Organization",
  "OnlineStore",
  "OnlineBusiness",
  "Store",
  "LocalBusiness",
  "Corporation",
  "Brand",
]);
const required = {
  WebSite: ["name", "url"],
  WebPage: ["url", "name"],
  BreadcrumbList: ["itemListElement"],
  ListItem: ["position", "name"],
  Product: ["name"],
  Offer: ["price", "priceCurrency"],
  AggregateOffer: ["lowPrice", "priceCurrency"],
  Article: ["headline"],
  BlogPosting: ["headline"],
};

/** Problems in one page's JSON-LD; an empty list means it is valid. */
function jsonLdProblems(html) {
  const blocks = [
    ...html.matchAll(
      /<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  const problems = [];
  const nodes = [];
  const ids = new Set();
  const references = new Set();
  const visit = (value, top) => {
    if (Array.isArray(value)) return value.forEach((item) => visit(item, top));
    if (!value || typeof value !== "object") return;
    const keys = Object.keys(value);
    if (value["@id"] && keys.length === 1) references.add(value["@id"]);
    else if (value["@id"]) ids.add(value["@id"]);
    if (value["@type"]) nodes.push(value);
    else if (top && !value["@graph"])
      problems.push("a top-level node has no @type");
    for (const [key, child] of Object.entries(value))
      if (key !== "@context") visit(child, key === "@graph");
  };
  for (const [, text] of blocks) {
    try {
      const data = JSON.parse(text);
      for (const item of Array.isArray(data) ? data : [data]) {
        if (!/schema\.org/.test(JSON.stringify(item["@context"] ?? "")))
          problems.push("@context is not https://schema.org");
        visit(item, true);
      }
    } catch (error) {
      problems.push(`invalid JSON (${error.message})`);
    }
  }
  for (const node of nodes) {
    const types = [node["@type"]].flat();
    const fields = types.flatMap((type) =>
      organizationTypes.has(type) ? ["name", "url"] : (required[type] ?? []),
    );
    for (const field of fields)
      if (node[field] === undefined || node[field] === "")
        problems.push(`${types.join("/")} has no ${field}`);
    if (
      types.includes("Product") &&
      !node.offers &&
      !node.review &&
      !node.aggregateRating
    )
      problems.push("Product needs offers, review or aggregateRating");
  }
  for (const reference of references)
    if (!ids.has(reference))
      problems.push(`@id ${reference} is referenced but not described`);
  return {
    count: blocks.length,
    types: [...new Set(nodes.map((node) => [node["@type"]].flat().join("/")))],
    problems,
  };
}

async function checkPage(path, language, seen) {
  const label = `${path} [${language}]`;
  const { response, body } = await get(path);
  if (response.status !== 200) {
    fail(`${label} answers ${response.status}`);
    return;
  }
  const visible = markup(body);
  const issues = { critical: [], warning: [] };
  const critical = (text) => issues.critical.push(text);
  const warning = (text) => issues.warning.push(text);

  if (isNoindex(body, response.headers))
    critical("is noindex, but it is a public page");
  const lang = body.match(/<html\b[^>]*\blang=["']?([\w-]+)/i)?.[1];
  if (!lang) warning("<html> has no lang");
  else if (lang.split("-")[0] !== language)
    warning(`<html lang="${lang}"> on a ${language} page`);

  // hreflang: every language and x-default, this page among them.
  const alternates = Object.fromEntries(
    tags(body, "link")
      .filter((item) => item.rel === "alternate" && item.hreflang)
      .map((item) => [item.hreflang, item.href]),
  );
  seen.set(`alternates:${path}`, alternates);
  const missingLanguages = [...languages, "x-default"].filter(
    (code) => !alternates[code],
  );
  if (missingLanguages.length)
    warning(`has no hreflang for ${missingLanguages.join(", ")}`);

  const title = decode(
    body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
  ).trim();
  const description = meta(body, "description")?.trim();
  if (!title) critical("has no <title>");
  else if (length(title) > limits.title[1] || length(title) < limits.title[0])
    warning(
      `title is ${length(title)} characters (aim for ${limits.title.join("–")})`,
    );
  if (!description) critical("has no meta description");
  else if (
    length(description) < limits.description[0] ||
    length(description) > limits.description[1]
  )
    warning(
      `description is ${length(description)} characters (aim for ${limits.description.join("–")})`,
    );
  for (const [kind, text] of [
    ["title", title],
    ["description", description],
  ]) {
    if (!text) continue;
    const key = `${language}:${kind}:${text}`;
    if (seen.has(key) && seen.get(key) !== path)
      warning(`same ${kind} as ${seen.get(key)}`);
    seen.set(key, path);
  }

  const canonical = tags(body, "link").find((item) =>
    item.rel?.split(/\s+/).includes("canonical"),
  )?.href;
  if (!canonical) critical("has no canonical link");
  else if (!/^https?:\/\//.test(canonical))
    warning(`canonical ${canonical} is not absolute`);
  else if (trimSlash(new URL(canonical).pathname) !== trimSlash(path))
    warning(`canonical points to ${canonical}`);
  else if (alternates[language] && alternates[language] !== canonical)
    warning(
      `hreflang ${language} is ${alternates[language]}, not the canonical`,
    );

  for (const key of [
    "og:title",
    "og:description",
    "og:image",
    "og:url",
    "twitter:card",
  ])
    if (!meta(body, key)) warning(`has no ${key}`);
  const ogImage = meta(body, "og:image");
  if (ogImage && !/^https?:\/\//.test(ogImage))
    warning("og:image is not an absolute URL");
  else if (ogImage && !seen.has(`image:${ogImage}`)) {
    seen.set(`image:${ogImage}`, path);
    const image = await fetch(new URL(local(ogImage), base), {
      headers: { "User-Agent": crawler },
    });
    if (!image.ok || !/^image\//.test(image.headers.get("content-type") ?? ""))
      warning(
        `og:image ${ogImage} answers ${image.status} ${image.headers.get("content-type")}`,
      );
  }

  const headings = [...visible.matchAll(/<h([1-6])\b/gi)].map(([, level]) =>
    Number(level),
  );
  const h1 = headings.filter((level) => level === 1).length;
  if (h1 !== 1) critical(`has ${h1} <h1> elements, expected exactly 1`);
  if (headings.length && headings[0] !== 1)
    warning(`the first heading is <h${headings[0]}>, not <h1>`);
  const skips = headings
    .map((level, index) =>
      index && level > headings[index - 1] + 1
        ? `h${headings[index - 1]}→h${level}`
        : null,
    )
    .filter(Boolean);
  if (skips.length)
    warning(`heading levels skip: ${[...new Set(skips)].join(", ")}`);

  const images = tags(visible, "img");
  const noAlt = images.filter((image) => !("alt" in image));
  if (noAlt.length)
    critical(
      `${plural(noAlt.length, "<img>")} without alt (${noAlt
        .slice(0, 3)
        .map((image) => image.src)
        .join(", ")})`,
    );

  const jsonLd = jsonLdProblems(body);
  if (!jsonLd.count) warning("has no JSON-LD structured data");
  for (const problem of jsonLd.problems) critical(`JSON-LD: ${problem}`);

  for (const text of issues.critical) fail(`${label} ${text}`);
  for (const text of issues.warning) warn(`${label} ${text}`);
  if (!issues.critical.length && !issues.warning.length)
    pass(
      `${label} “${title}” — ${length(title)}/${length(description)} chars, ` +
        `1 h1, ${plural(images.length, "image")} with alt, JSON-LD ${jsonLd.types.join(", ")}`,
    );
}

async function checkPrivate() {
  begin("Private addresses");
  // A noindex page must say so. A disallowed address is already closed by
  // robots.txt; it passes with noindex or a canonical link to a public page
  // (the coming-soon placeholder is "/" while the store is closed).
  for (const path of seoConfig.routes.noindex) {
    const { response, body } = await get(path);
    if (isNoindex(body, response.headers))
      pass(`${path} (${response.status}) is noindex`);
    else fail(`${path} (${response.status}) can be indexed: no noindex`);
  }
  for (const rule of seoConfig.routes.disallow) {
    const path = sample(rule);
    if (seoConfig.routes.noindex.includes(path)) continue;
    const { response, body } = await get(path);
    const canonical = tags(body, "link").find((item) =>
      item.rel?.split(/\s+/).includes("canonical"),
    )?.href;
    const canonicalPath =
      canonical && trimSlash(new URL(canonical, base).pathname);
    if (isNoindex(body, response.headers))
      pass(`${path} (${response.status}) is noindex`);
    else if (
      canonicalPath &&
      publicAddresses.includes(canonicalPath) &&
      canonicalPath !== path
    )
      pass(
        `${path} (${response.status}) points its canonical to ${canonicalPath}`,
      );
    else
      warn(
        `${path} (${response.status}) is closed only by robots.txt: add noindex`,
      );
  }
  // A made-up address, and one under a language: both must be real 404s.
  const missing = `seo-check-missing-${Date.now()}`;
  for (const probe of [
    `/${missing}`,
    `/${seoConfig.defaultLanguage}/${missing}`,
  ]) {
    const { response, body } = await get(probe);
    const noindex = isNoindex(body, response.headers);
    const canonical = tags(body, "link").find((item) =>
      item.rel?.split(/\s+/).includes("canonical"),
    )?.href;
    const merged =
      canonical &&
      publicAddresses.includes(trimSlash(new URL(canonical, base).pathname));
    if (response.status === 404)
      pass(`${probe} answers 404${noindex ? ", noindex" : ""}`);
    else if (noindex)
      warn(`${probe} answers ${response.status}, not 404 (soft 404), noindex`);
    else if (merged)
      warn(
        `${probe} answers ${response.status} (soft 404); its canonical ${canonical} keeps it out of search`,
      );
    else fail(`${probe} answers ${response.status} and can be indexed`);
  }
  flush();
}

async function checkLanguageRedirect() {
  begin("Language addresses");
  // "/" sends each visitor to their language, and to x-default without one.
  const cases = [
    [undefined, seoConfig.defaultLanguage],
    ...languages.map((language) => [language, language]),
  ];
  for (const [accept, expected] of cases) {
    const { response } = await get(
      "/",
      accept ? { "Accept-Language": accept } : {},
    );
    const location = response.headers.get("location");
    const target = location && trimSlash(new URL(location, base).pathname);
    const who = accept ? `Accept-Language ${accept}` : "no language";
    if (response.status < 300 || response.status >= 400)
      fail(`/ answers ${response.status} for ${who}, expected a redirect`);
    else if (target !== `/${expected}`)
      fail(`/ sends ${who} to ${target}, expected /${expected}`);
    else pass(`/ sends ${who} to /${expected} (${response.status})`);
  }
  flush();
}

/** Every hreflang link must be answered by a link back (reciprocity). */
function checkReciprocity(seen, pages) {
  const canonicalOf = (path) =>
    seen.get(`alternates:${path}`)?.[languageOf(path)];
  for (const path of pages) {
    const alternates = seen.get(`alternates:${path}`) ?? {};
    for (const [code, url] of Object.entries(alternates)) {
      if (code === "x-default") continue;
      const other = trimSlash(new URL(url).pathname);
      if (other === path) continue;
      const back = seen.get(`alternates:${other}`);
      if (!back)
        warn(
          `${path} → hreflang ${code} ${other}, a page that was not checked`,
        );
      else if (!Object.values(back).includes(canonicalOf(path)))
        warn(`${other} does not link back to ${path} (hreflang)`);
    }
  }
}

async function checkSite() {
  const { sitemaps } = await checkRobots();
  const paths = await checkSitemap(sitemaps);
  await checkLlms();
  await checkLanguageRedirect();
  begin("Public pages");
  const seen = new Map();
  const pages = [...new Set([...paths, ...publicAddresses])];
  for (const path of pages) await checkPage(path, languageOf(path), seen);
  checkReciprocity(seen, pages);
  flush();
  await checkPrivate();
}

// ── Local server ─────────────────────────────────────────────────────────

async function startServer() {
  if (!existsSync(join(root, ".next/BUILD_ID"))) {
    begin("Local build");
    fail("No production build: run `npm run build` first, or pass --url");
    flush();
    return null;
  }
  const port = options.port;
  const next = spawn(
    process.execPath,
    [join(root, "node_modules/next/dist/bin/next"), "start", "-p", port],
    {
      cwd: root,
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, NODE_ENV: "production" },
    },
  );
  let errors = "";
  next.stderr.on("data", (chunk) => (errors += chunk));
  base = `http://localhost:${port}`;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (next.exitCode !== null) break;
    try {
      await fetch(`${base}/robots.txt`);
      return next;
    } catch {
      await sleep(250);
    }
  }
  next.kill();
  begin("Local build");
  fail(
    `next start did not answer on port ${port}${errors ? `: ${errors.trim().split("\n")[0]}` : ""}`,
  );
  flush();
  return null;
}

// ── Run ──────────────────────────────────────────────────────────────────

console.log(
  paint("bold", "SEO check"),
  paint("dim", `— ${seoConfig.brand.name}, ${seoConfig.siteUrl}`),
);
checkSource();

if (!options.source) {
  let server = null;
  if (options.url) base = new URL(options.url).origin;
  else server = await startServer();
  if (base && (options.url || server)) {
    console.log(
      paint(
        "dim",
        `\nChecking ${base}${server ? " (local production build)" : ""}`,
      ),
    );
    siteOrigin = seoConfig.siteUrl;
    try {
      await checkSite();
    } catch (error) {
      begin("Site");
      fail(`The check stopped: ${error.message}`);
      flush();
    } finally {
      server?.kill();
    }
  }
}

process.exitCode = summary() ? 1 : 0;
