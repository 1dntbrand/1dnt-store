import { useEffect, useRef, useState } from "react";
import {
  checkoutAction,
  checkoutRequestKey,
  nextAttempt,
  readAttempt,
  saveAttempt,
  type CheckoutDraft,
  type CheckoutField,
} from "./checkout-attempt";
import { rememberOpenOrder } from "./open-orders";
import { renewCartLifetime } from "./storage";

export type CheckoutMessage =
  | "checkoutTemporaryError"
  | "checkoutRateLimited"
  | "checkoutError"
  | "checkoutFixCart"
  | "checkoutPickupUnsupported"
  | "checkoutCheckField"
  | "checkoutCancelled";

/** Where the trip to payment stands; the form renders each state. */
export type CheckoutStatus =
  | { kind: "idle" }
  // The server is checking the order and preparing the payment.
  | { kind: "sending" }
  // The payment is ready and the browser is on its way to it: nothing on
  // this page can change the order any more.
  | { kind: "leaving" }
  // A message under the button. retry repeats the same attempt. Each message
  // brings its own way out: checkoutFixCart offers a reload (availability
  // changed with a new release), checkoutError a way to contact the owner.
  | {
      kind: "message";
      message: CheckoutMessage;
      retry?: boolean;
      // The request key (checkoutRequestKey) the answer was for.
      key?: string;
    }
  // The server confirmed another total: the shopper agrees before Stripe.
  | { kind: "confirmTotal"; url: string; total: number; key: string };

// A redirect that has not left the page by now never will: the shopper
// pressed Stop or the network dropped. Stripe opens well within it.
const LEAVE_TIMEOUT_MS = 20_000;

// The answer takes a few seconds; past this something hangs, and the
// shopper may try again: the same attempt brings back the same order and
// the same payment page, even if the server finished meanwhile.
const ANSWER_TIMEOUT_MS = 45_000;

/** A control the request can send the shopper back to. */
export type CheckoutFocusTarget = CheckoutField | "pickup";

type Options = {
  /** What the form would send now (see checkout.tsx). */
  draftNow: () => CheckoutDraft;
  /** The phone is valid and a point is chosen: the form was checked. */
  canSend: boolean;
  /** The total the shopper sees, compared with the server's. */
  shownTotal: number;
  /** Back from Stripe's cancel link: start with "the bag is kept". */
  returnedFromPayment: boolean;
  focus: (target: CheckoutFocusTarget) => void;
};

/**
 * The trip from the checked form to Stripe: one request per attempt, the
 * server's answer turned into what the shopper sees, and the state shown
 * only for the data it was given for.
 */
export function useCheckoutRequest({
  draftNow,
  canSend,
  shownTotal,
  returnedFromPayment,
  focus,
}: Options) {
  const [status, setStatus] = useState<CheckoutStatus>(() =>
    returnedFromPayment
      ? { kind: "message", message: "checkoutCancelled" }
      : { kind: "idle" },
  );
  // A ref, not state: a second click in the same moment must see it at once,
  // before React re-renders. It stays set while the page leaves for the
  // payment, so a click during the redirect sends nothing.
  const sending = useRef(false);
  const leaving = useRef(false);
  const leaveTimer = useRef<number | undefined>(undefined);

  // Only refs and the state setter: safe to call from a timer or a listener.
  const [free] = useState(() => () => {
    window.clearTimeout(leaveTimer.current);
    leaving.current = false;
    sending.current = false;
    setStatus({ kind: "idle" });
  });

  // Back from Stripe may restore this page from the browser's memory with
  // the button still "leaving": free it.
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) free();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.clearTimeout(leaveTimer.current);
    };
  }, [free]);

  /**
   * Opens the payment (or the result page) in this tab. The form stays
   * locked until the browser is gone; if the browser never leaves (the
   * shopper pressed Stop, the network dropped), the button comes back.
   */
  function leaveFor(url: string) {
    // The bag's week starts again: a cancel on the payment page must find
    // it still there.
    renewCartLifetime(localStorage);
    leaving.current = true;
    sending.current = true;
    setStatus({ kind: "leaving" });
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(free, LEAVE_TIMEOUT_MS);
    window.location.assign(url);
  }

  // An answer is shown only for the data it was given for: after the shopper
  // changes the bag, contacts or point, an old "pay 300 zł" or "check your
  // bag" must not stay on screen.
  const currentKey = checkoutRequestKey(draftNow());
  const shownStatus: CheckoutStatus =
    (status.kind === "message" &&
      status.key !== undefined &&
      status.key !== currentKey) ||
    (status.kind === "confirmTotal" && status.key !== currentKey)
      ? { kind: "idle" }
      : status;

  /** Sends the checked form to POST /api/checkout and acts on the answer. */
  async function sendCheckout(options: { fresh?: boolean } = {}) {
    if (!canSend) return;
    if (sending.current) return;

    sending.current = true;
    setStatus({ kind: "sending" });

    try {
      const draft = draftNow();
      const key = checkoutRequestKey(draft);
      const saved = readAttempt(sessionStorage);
      const newAttempt = nextAttempt(
        saved,
        key,
        () => crypto.randomUUID(),
        options,
      );
      // Saved before the request: a retry after a lost answer must reuse
      // this id. replacesAttemptId is not kept, it belongs to this request.
      saveAttempt(sessionStorage, { attemptId: newAttempt.attemptId, key });

      let response: Response;
      try {
        response = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...draft,
            ...newAttempt,
            termsAccepted: true,
          }),
          signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
        });
      } catch {
        // No network or no answer in time: the same attempt can be sent
        // again.
        setStatus({
          kind: "message",
          message: "checkoutTemporaryError",
          retry: true,
          key,
        });
        return;
      }
      // A Vercel timeout answers with HTML: null, and checkoutAction decides.
      const body: unknown = await response.json().catch(() => null);

      const action = checkoutAction(response.status, body, {
        shownTotal,
        origin: window.location.origin,
      });
      // Every answer except leaving for Stripe or the result page is shown
      // for this request's data only (key, see shownStatus).
      const show = (message: CheckoutMessage, retry = false) =>
        setStatus({ kind: "message", message, retry, key });

      // An order the shopper may pay from now on: remembered before the
      // page can leave, so its outcome reaches the bag even if the shopper
      // never returns to the result page.
      if (
        (action.type === "pay" || action.type === "confirm_total") &&
        action.resultLink
      ) {
        rememberOpenOrder(localStorage, action.resultLink);
        saveAttempt(sessionStorage, {
          attemptId: newAttempt.attemptId,
          key,
          orderId: action.resultLink.order,
        });
      }

      switch (action.type) {
        case "pay":
        case "result":
          // Locked while the page leaves; Back from Stripe frees the button
          // (the pageshow handler above).
          leaveFor(action.url);
          return;
        case "confirm_total":
          setStatus({
            kind: "confirmTotal",
            url: action.url,
            total: action.total,
            key,
          });
          return;
        case "retry":
          show("checkoutTemporaryError", true);
          return;
        case "rate_limited":
          show("checkoutRateLimited", true);
          return;
        case "new_attempt":
          // Once: if a fresh attempt is closed again, something is wrong
          // on our side, and repeating would loop.
          if (options.fresh) {
            show("checkoutError");
            return;
          }
          sending.current = false;
          await sendCheckout({ fresh: true });
          return;
        case "fix_cart":
          show("checkoutFixCart");
          return;
        case "choose_pickup":
          show("checkoutPickupUnsupported");
          focus("pickup");
          return;
        case "field":
          show("checkoutCheckField");
          focus(action.field);
          return;
        case "error":
          show("checkoutError");
          return;
      }
    } finally {
      // Leaving keeps the lock: the redirect is still on its way.
      if (!leaving.current) sending.current = false;
    }
  }

  /** The shopper agreed to the changed total: on to the payment. */
  function confirmTotal(url: string) {
    if (sending.current) return;
    leaveFor(url);
  }

  return { shownStatus, sendCheckout, confirmTotal };
}
