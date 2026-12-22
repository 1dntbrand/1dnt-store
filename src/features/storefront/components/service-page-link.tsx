"use client";
import { useStorefront } from "../storefront-context";
import type { ServiceId } from "../lib/service-text";

/**
 * Turns to another customer-care page in the same dialog. Closing it still
 * goes back to where the first page was opened from (e.g. the checkout).
 */
export function ServicePageLink({
  id,
  label,
}: {
  id: ServiceId;
  label: string;
}) {
  const { openService, serviceReturn } = useStorefront((state) => ({
    openService: state.openService,
    serviceReturn: state.serviceReturn,
  }));
  return (
    <button
      type="button"
      className="text-button service-page-link"
      onClick={(event) => {
        // This button leaves with its page; the focus stays in the dialog.
        event.currentTarget.closest("dialog")?.focus({ preventScroll: true });
        openService(id, serviceReturn ?? undefined);
      }}
    >
      {label}
    </button>
  );
}
