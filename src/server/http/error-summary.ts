/**
 * What may be logged about an error: its class and its machine code, never
 * its message. A Postgres message can quote the failing row (the order
 * snapshot with the shopper's contacts); a fetch message can carry a URL
 * with a token.
 */
export type ErrorSummary = { name: string; code?: string };

export function errorSummary(error: unknown): ErrorSummary {
  if (!(error instanceof Error)) return { name: typeof error };
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[\w.-]{1,64}$/.test(code)
    ? { name: error.name, code }
    : { name: error.name };
}
