"use client";
import { ErrorView } from "@/features/storefront/components/error-view";
import { fontVariables } from "@/features/storefront/fonts";
import "./globals.css";

// The root layout itself failed: this page replaces the whole document, so
// it brings its own <html> and the site's styles.
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        <title>ONE IDENTITY</title>
        <ErrorView retry={retry} textKey="errorPageText" fromDocument={false} />
      </body>
    </html>
  );
}
