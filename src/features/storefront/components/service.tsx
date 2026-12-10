"use client";
import { TERMS_VERSION } from "@/domain/commerce/terms";
import { useStorefront } from "../storefront-context";
import { Dialog } from "./dialog";
import { CloseButton } from "./close-button";
import { ServiceContent } from "./service-content";

export function Service() {
  const { t, closeDialog, service, serviceIndex } = useStorefront((state) => ({
    t: state.t,
    closeDialog: state.closeDialog,
    service: state.service,
    serviceIndex: state.serviceIndex,
  }));
  return (
    <Dialog
      id="serviceDialog"
      className="modal-sheet service-dialog"
      labelledBy="serviceTitle"
    >
      <div className="panel-top">
        <h2 id="serviceTitle">{service.labels[serviceIndex]}</h2>
        <CloseButton label={t("guideClose")} onClick={closeDialog} />
      </div>
      <div className="modal-body">
        {/* Shown only while the terms are a draft; a final TERMS_VERSION
            hides it. */}
        {TERMS_VERSION.startsWith("draft") && (
          <p className="service-draft">{service.draft}</p>
        )}
        <ServiceContent />
      </div>
    </Dialog>
  );
}
