import type { SchemaNode } from "./schema";

/**
 * JSON for a <script> tag: "<", ">" and "&" are escaped, so text from the
 * catalogue can never close the tag and inject markup.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/** Structured data for search engines, rendered in the server HTML. */
export function JsonLd({ graph }: { graph: readonly SchemaNode[] }) {
  const data = { "@context": "https://schema.org", "@graph": graph };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
