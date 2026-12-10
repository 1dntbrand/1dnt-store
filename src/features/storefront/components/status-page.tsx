import Link from "next/link";
import type { ReactNode } from "react";
import "./checkout-result.css";

// A page that only says what happened and where to go: not found, or an
// error. The same frame as the payment result page (checkout-result.css),
// so every page outside the shop looks like one family. No hooks: it
// renders on the server (not found) and in error boundaries alike.

const icons = {
  question: (
    <>
      <path d="M9.5 9.2a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.2-2.5 3.8" />
      <path d="M12 17.2v.1" />
    </>
  ),
  alert: (
    <>
      <path d="M12 7.5v5.5" />
      <path d="M12 16.8v.1" />
    </>
  ),
};

export function StatusPage({
  icon,
  title,
  text,
  help,
  children,
}: {
  icon: keyof typeof icons;
  title: string;
  text: string;
  help: string;
  /** The page's buttons. */
  children: ReactNode;
}) {
  return (
    <div className="result-page">
      <header className="result-top">
        <Link href="/" className="result-brand" aria-label="ONE IDENTITY">
          <span className="mark" aria-hidden="true">
            <span>1D</span>
            <span>NT</span>
          </span>
          <span className="result-brand-name" aria-hidden="true">
            ONE IDENTITY
          </span>
        </Link>
      </header>
      <main className="result-card">
        <span
          className="result-mark"
          data-status="not_found"
          data-icon={icon}
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="result-mark-icon"
          >
            {icons[icon]}
          </svg>
        </span>
        <h1>{title}</h1>
        <p className="result-text">{text}</p>
        {children}
        <p className="result-help">{help}</p>
      </main>
    </div>
  );
}
