"use client";
import {
  useEffect,
  useEffectEvent,
  useRef,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useStorefront } from "../storefront-context";
import { openerOf, rememberOpener, returnFocus } from "../lib/focus-return";
import { cancelDialogExit, playDialogExit } from "../lib/exit-motion";
import { keepPagePlace } from "../lib/page-place";

export function Dialog({
  id,
  labelledBy,
  className,
  onClosed,
  children,
}: {
  id: string;
  labelledBy: string;
  className: string;
  /** Once it has closed and is out of sight. */
  onClosed?: () => void;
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
  const closed = useEffectEvent(() => onClosed?.());
  useEffect(() => {
    shown.current = isOpen;
    const dialog = ref.current;
    if (!dialog || !isOpen) return;
    const previousOverflow = document.body.style.overflow;
    // Reopened while it was still fading out: keep it, drop the exit.
    exit.current?.cancel();
    exit.current = null;
    cancelDialogExit(dialog);
    const leavePage = keepPagePlace(dialog);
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
      // First of all, while the dialog still covers the page.
      leavePage();
      const finish = () => {
        if (exit.current !== running || shown.current) return;
        exit.current = null;
        dialog.close();
        cancelDialogExit(dialog);
        // Another dialog may have opened meanwhile; it keeps the focus,
        // unless it is the dialog this one was opened from: then focus goes
        // back to the control that opened this one. With nothing open,
        // focus goes back along the chain to where the shopper started.
        const underneath = document.querySelector("dialog[open]");
        const opener = openerOf(dialog);
        if (!underneath || (opener && underneath.contains(opener)))
          returnFocus(opener, dialog);
        closed();
      };
      // A short exit the way it came in, then the real close. Without one it
      // still closes a moment later, once the dialog that replaces it has
      // opened and taken note of the focus, the same order as with the exit.
      const running = playDialogExit(dialog);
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
