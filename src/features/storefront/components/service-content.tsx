"use client";
import { useStorefront } from "../storefront-context";
import { serviceIds } from "../store";
import { Disclosure } from "./disclosure";
import { ServiceSections } from "./service-sections";

const returnsIndex = serviceIds.indexOf("returns");

export function ServiceContent() {
  const { service, serviceIndex } = useStorefront((state) => ({
    service: state.service,
    serviceIndex: state.serviceIndex,
  }));
  return (
    <div id="serviceContent">
      <ServiceSections
        sections={service.pages[serviceIndex]}
        pending={service.pending}
      />
      {serviceIndex === returnsIndex && (
        <Disclosure
          className="service-policy"
          summary={service.returnsPolicy.title}
        >
          <ServiceSections
            sections={service.returnsPolicy.sections}
            pending={service.pending}
            heading="h4"
          />
        </Disclosure>
      )}
    </div>
  );
}
