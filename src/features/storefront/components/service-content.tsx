"use client";
import { useStorefront } from "../storefront-context";
import { documentIds, serviceIds } from "../lib/service-text";
import { ServiceDocument } from "./service-document";
import { ServiceSections } from "./service-sections";

export function ServiceContent() {
  const { service, serviceIndex } = useStorefront((state) => ({
    service: state.service,
    serviceIndex: state.serviceIndex,
  }));
  const documentId = documentIds.find((id) => id === serviceIds[serviceIndex]);
  return (
    <div id="serviceContent">
      <ServiceSections
        sections={service.pages[serviceIndex]}
        pending={service.pending}
      />
      {documentId && <ServiceDocument id={documentId} />}
    </div>
  );
}
