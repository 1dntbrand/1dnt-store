"use client";
import { useEffect } from "react";
import { ErrorView } from "@/features/storefront/components/error-view";

// A page failed to render. The server already logged the error; the digest
// is the only link to that log entry, the message stays out of the browser.
export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    const digest =
      error instanceof Error && "digest" in error ? error.digest : undefined;
    console.error("Page failed", { digest });
  }, [error]);
  return <ErrorView retry={retry} textKey="errorPageText" />;
}
