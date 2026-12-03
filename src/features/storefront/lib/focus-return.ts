/**
 * Where focus goes back to when an overlay closes.
 *
 * Only a real control is restored: on iPhone a tap does not focus the
 * button, so the active element can be a container, and focusing that
 * paints a system focus ring around a whole section. Focus also never
 * scrolls the page; closing a dialog must leave the shopper where they are.
 */
const controls =
  "a[href], button, input, select, textarea, summary, [role='tab']";

export function captureReturnFocus(): HTMLElement | null {
  const element = document.activeElement;
  return element instanceof HTMLElement && element.matches(controls)
    ? element
    : null;
}

export function returnFocus(
  element: HTMLElement | null,
  overlay: HTMLElement | null,
) {
  if (element?.isConnected) {
    element.focus({ preventScroll: true });
    return;
  }
  // Nothing to return to: do not leave focus parked on a closed overlay.
  const active = document.activeElement;
  if (overlay && active instanceof HTMLElement && overlay.contains(active))
    active.blur();
}

/**
 * Dialogs open one from another (bag → checkout → returns page), and the
 * control that opened the next one closes with its dialog. Each dialog
 * remembers what opened it, so a full close can follow that chain back to
 * the control on the page where it all started.
 */
const openers = new WeakMap<HTMLDialogElement, HTMLElement | null>();
/** Dialogs opened and not yet closed. */
const showing = new Set<HTMLDialogElement>();

/** As a dialog opens: note the control it was opened from. */
export function rememberOpener(dialog: HTMLDialogElement) {
  // Run again while already showing (React's development re-run, or a
  // reopen mid-fade): focus now sits on the dialog itself, so keep what
  // was noted when it first opened.
  const already = showing.has(dialog);
  showing.add(dialog);
  // Back from a dialog that was opened from this one (the returns page
  // closing back to checkout): this dialog keeps its first opener.
  const returning = [...showing].some(
    (other) =>
      other !== dialog && other.open && isWithin(dialog, openers.get(other)),
  );
  if (returning && openers.has(dialog)) return;
  const opener = captureReturnFocus();
  // The same dialog drawn anew while open (the real checkout taking the
  // loading sheet's place): focus fell to the page with the old element,
  // the opener is the one the old element had.
  const replaced = [...showing].find(
    (other) => other !== dialog && other.id === dialog.id && !other.isConnected,
  );
  const fallback = already
    ? openers.get(dialog)
    : replaced && openers.get(replaced);
  openers.set(dialog, opener ?? fallback ?? null);
  // Removed from the page while open: nothing will close them.
  for (const other of showing) if (!other.isConnected) showing.delete(other);
}

/**
 * As a dialog closes: the control to go back to. One inside a dialog that
 * has closed too stands in for that dialog's own opener.
 */
export function openerOf(dialog: HTMLDialogElement): HTMLElement | null {
  showing.delete(dialog);
  const seen = new Set<HTMLDialogElement>([dialog]);
  let opener = openers.get(dialog) ?? null;
  for (;;) {
    const owner = opener?.closest("dialog");
    if (!opener || !owner || owner.open) return opener;
    if (seen.has(owner)) return null;
    seen.add(owner);
    opener = openers.get(owner) ?? null;
  }
}

function isWithin(
  container: HTMLElement,
  element: HTMLElement | null | undefined,
) {
  return !!element && container.contains(element);
}
