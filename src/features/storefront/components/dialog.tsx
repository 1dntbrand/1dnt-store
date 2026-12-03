"use client";
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { useStorefront } from "../storefront-context";
import { openerOf, rememberOpener, returnFocus } from "../lib/focus-return";
import { cancelDialogExit, playDialogExit } from "../lib/exit-motion";

export function Dialog({
  id,
  labelledBy,
  className,
  children,
}: {
  id: string;
  labelledBy: string;
  className: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Only a press that both starts and ends on the backdrop closes the
  // dialog; selecting text inside and releasing outside must not.
  const pressedBackdrop = useRef(false);
  const { activeDialog, closeDialog } = useStorefront((state) => ({
    activeDialog: state.activeDialog,
    closeDialog: state.closeDialog,
  }));
  const isOpen = activeDialog === id;
  const exit = useRef<Animation | null>(null);
  // Whether the store still wants this dialog shown: a close that waits a
  // moment must not shut a dialog that was opened again meanwhile.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = isOpen;
    const dialog = ref.current;
    if (!dialog || !isOpen) return;
    const previousOverflow = document.body.style.overflow;
    const pageScroll = window.scrollY;
    const pageHash = window.location.hash;
    // Reopened while it was still fading out: keep it, drop the exit.
    exit.current?.cancel();
    exit.current = null;
    cancelDialogExit(dialog);
    // Before showModal: the dialog this one replaces is still open, and so
    // is the control that opened this one.
    rememberOpener(dialog);
    if (!dialog.open) dialog.showModal();
    // Start on the dialog itself: no focus ring on the close button for
    // pointer users, and Tab still reaches every control in order.
    dialog.focus({ preventScroll: true });
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      // The page under a dialog should not move, but iPhone can still pan
      // it (a field focused inside a sheet, the keyboard, rubber-banding).
      // Closing puts the shopper back exactly where they opened it; a link
      // in the dialog scrolls on its own afterwards.
      const panned =
        window.location.hash === pageHash &&
        Math.abs(window.scrollY - pageScroll) > 1;
      const finish = () => {
        if (exit.current !== running || shown.current) return;
        exit.current = null;
        dialog.close();
        cancelDialogExit(dialog);
        // Only once the dialog is closed: scrolled back while it is still
        // modal, iPhone Safari keeps hit-testing the sticky header where it
        // sat while panned, and taps on it miss until the next scroll.
        if (panned) window.scrollTo({ top: pageScroll, behavior: "instant" });
        // Another dialog may have opened meanwhile; it keeps the focus,
        // unless it is the dialog this one was opened from: then focus goes
        // back to the control that opened this one. With nothing open,
        // focus goes back along the chain to where the shopper started.
        const underneath = document.querySelector("dialog[open]");
        const opener = openerOf(dialog);
        if (!underneath || (opener && underneath.contains(opener)))
          returnFocus(opener, dialog);
      };
      // A short exit the way it came in, then the real close. A panned page
      // skips it: the sheet goes and the page returns in the same frame, so
      // nothing is seen jumping. Even then it closes a moment later, once
      // the dialog that replaces it has opened and taken note of the focus,
      // the same order as with the exit.
      const running = panned ? null : playDialogExit(dialog);
      exit.current = running;
      if (running) running.finished.then(finish, () => {});
      else queueMicrotask(finish);
    };
  }, [isOpen]);
  return (
    <dialog
      ref={ref}
      id={id}
      className={className}
      aria-labelledby={labelledBy}
      tabIndex={-1}
      onCancel={(event) => {
        // React passes a nested dialog's cancel up the component tree;
        // that Escape belongs to the nested dialog.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        closeDialog();
      }}
      onPointerDown={(event) => {
        pressedBackdrop.current = isBackdrop(event);
      }}
      onClick={(event) => {
        const fromBackdrop = pressedBackdrop.current;
        pressedBackdrop.current = false;
        if (fromBackdrop && isBackdrop(event)) closeDialog();
      }}
    >
      {children}
    </dialog>
  );
}

/** A pointer event on the ::backdrop targets the dialog, outside its box. */
function isBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}
