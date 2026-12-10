"use client";
import { useEffect } from "react";
import { ErrorView } from "@/features/storefront/components/error-view";

// The result page could not read the order (Postgres or Stripe failed).
// The shopper has just paid: say first that the order is safe.
export default function ResultError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    const digest =
      error instanceof Error && "digest" in error ? error.digest : undefined;
    console.error("Result page failed", { digest });
  }, [error]);
  return <ErrorView retry={retry} textKey="resultErrorText" />;
}
