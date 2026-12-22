"use client";
import { useStorefront } from "../storefront-context";
import { isLanguage } from "../lib/language";
import type { DocumentId } from "../lib/service-text";
import { useServiceDocuments } from "../lib/use-service-documents";
import { Disclosure } from "./disclosure";
import { ServiceBlocks, ServiceSections } from "./service-sections";

/**
 * A legal document word for word, under the store's own short facts. The
 * terms are long: their sections fold, so the list of titles is also the
 * table of contents.
 */
export function ServiceDocument({ id }: { id: DocumentId }) {
  const { language, service } = useStorefront((state) => ({
    language: state.language,
    service: state.service,
  }));
  const { documents, failed, retry } = useServiceDocuments(
    isLanguage(language) ? language : "en",
  );
  const { pending, documents: copy } = service;
  const { title, download } = copy[id];
  const sections = documents?.[id];
  return (
    <section className="service-document">
      <div className="service-section">
        <h3>{title}</h3>
        <ServiceBlocks blocks={[copy.note, { download }]} pending={pending} />
        <div role="status">
          {!sections && <p>{failed ? copy.error : copy.loading}</p>}
        </div>
        {failed && (
          <button type="button" className="btn btn-secondary" onClick={retry}>
            {copy.retry}
          </button>
        )}
      </div>
      {sections &&
        (id === "terms" ? (
          sections.map(({ title, blocks }) => (
            <Disclosure
              key={title}
              className="service-clause"
              summary={<span>{title}</span>}
              contentClassName="service-section"
            >
              <ServiceBlocks blocks={blocks} pending={pending} />
            </Disclosure>
          ))
        ) : (
          <ServiceSections sections={sections} pending={pending} heading="h4" />
        ))}
    </section>
  );
}
