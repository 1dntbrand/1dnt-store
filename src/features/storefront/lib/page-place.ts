/**
 * Keeps the page where the shopper left it while a dialog is open.
 *
 * The page cannot be scrolled then, but iPhone Safari still slides it when
 * a field in the dialog brings up the keyboard, and leaves it there. It is
 * put back as soon as the keyboard is gone, while the dialog still covers
 * it, so closing the dialog moves nothing.
 */
export function keepPagePlace(dialog: HTMLDialogElement) {
  const top = window.scrollY;
  const hash = window.location.hash;
  const view = window.visualViewport;
  // Only a field moves the page. Anything else (a turned phone, a resized
  // window) re-flows it, and its old place means nothing then.
  let typed = false;
  const onFocus = (event: FocusEvent) => {
    if ((event.target as Element).matches("input, select, textarea"))
      typed = true;
  };
  const putBack = () => {
    // A link in the dialog that led elsewhere has the page scrolling there.
    if (!typed || window.location.hash !== hash) return;
    if (Math.abs(window.scrollY - top) > 1)
      window.scrollTo({ top, behavior: "instant" });
  };
  const onResize = () => {
    if (view && view.height * view.scale > window.innerHeight - 1) putBack();
  };
  dialog.addEventListener("focusin", onFocus);
  view?.addEventListener("resize", onResize);
  return () => {
    dialog.removeEventListener("focusin", onFocus);
    view?.removeEventListener("resize", onResize);
    putBack();
  };
}
