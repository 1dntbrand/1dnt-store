/** The customer-care pages, in the order of the footer and of `pages`. */
export const serviceIds = [
  "contact",
  "delivery",
  "returns",
  "safety",
  "terms",
  "privacy",
  "cookies",
] as const;
export type ServiceId = (typeof serviceIds)[number];

/** Pages that end with a legal document, word for word. */
export const documentIds = ["terms", "privacy", "cookies"] as const;
export type DocumentId = (typeof documentIds)[number];

/** One language of data/documents/, loaded when such a page is opened. */
export type ServiceDocuments = Record<DocumentId, ServiceSection[]>;

/**
 * Customer-care copy is structured, not free text: details such as an
 * address or NIP sit in label/value rows, procedures are numbered steps,
 * and anything still unknown is a row without a value, shown as "to be
 * confirmed" in one place instead of being written into every sentence.
 */
export type ServiceRow = [label: string, value: string | null];

export type ServiceBlock =
  | string
  | { rows: ServiceRow[] }
  | { list: string[] }
  | { steps: string[] }
  | { address: string }
  /** A file to download, served from public/ under the same path in every language. */
  | { download: ServiceDownload }
  /** A button to another customer-care page. */
  | { page: { label: string; id: ServiceId } }
  | { clauses: ServiceClauses };

export type ServiceDownload = { label: string; href: string };

/**
 * A numbered list of a legal document. The numbers come from the page, the
 * same as in the document: other clauses refer to them ("§ 11, clause 1").
 */
export type ServiceClauses = {
  style: ClauseStyle;
  items: (string | { text: string; clauses: ServiceClauses })[];
};
/** 1. · 1) · a. · a) · A. · • */
export type ClauseStyle =
  | "decimal"
  | "decimal-paren"
  | "alpha"
  | "alpha-paren"
  | "upper-alpha"
  | "bullet";

export type ServiceSection = { title: string; blocks: ServiceBlock[] };

export type ServiceText = {
  heading: string;
  close: string;
  draft: string;
  /** Shown for a row whose value is not known yet. */
  pending: string;
  labels: string[];
  pages: ServiceSection[][];
  safetyTitle: string;
  safetyMore: string;
  /** What stands around the legal documents; their text is in documents/. */
  documents: {
    note: string;
    loading: string;
    error: string;
    retry: string;
  } & Record<DocumentId, { title: string; download: ServiceDownload }>;
};
