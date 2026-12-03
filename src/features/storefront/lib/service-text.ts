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
  | { download: { label: string; href: string } };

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
  /**
   * The returns policy word for word, folded under the short steps on the
   * returns page: the steps are for reading, this is the text to rely on.
   */
  returnsPolicy: { title: string; sections: ServiceSection[] };
};
