/**
 * The address the visit statistics may see: without the query and the
 * fragment. The order page's link carries the order number and a signed
 * token, and none of them belongs in statistics.
 */
export function pageAddress(url: string): string {
  return url.split(/[?#]/, 1)[0];
}
