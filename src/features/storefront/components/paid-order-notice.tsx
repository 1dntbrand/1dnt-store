"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStorefront } from "../storefront-context";
import {
  usePaidOrderCheck,
  type PaidNotice,
} from "../lib/use-paid-order-check";
import { fadeAway } from "../lib/exit-motion";
import { CloseButton } from "./close-button";
import { CheckIcon } from "./icons";

const VISIBLE_MS = 10_000;

/**
 * Tells the shopper why the bag changed on this visit: an order paid
 * earlier, whose result page they never reached, has just left it.
 */
export function PaidOrderNotice() {
  const { changeQuantities, activeDialog, lastAdded } = useStorefront(
    (state) => ({
      changeQuantities: state.changeQuantities,
      activeDialog: state.activeDialog,
      lastAdded: state.lastAdded,
    }),
  );
  const [notice, dismiss] = usePaidOrderCheck(changeQuantities);
  // A new add takes the corner: this news is old by then.
  if (notice && lastAdded) dismiss();
  // Waits under an open dialog, like the add confirmation.
  const visible = notice !== null && activeDialog === null;

  return (
    <div className="added-toast-region" role="status">
      {visible && (
        <NoticeCard key={notice.orderId} notice={notice} onLeave={dismiss} />
      )}
    </div>
  );
}

function NoticeCard({
  notice,
  onLeave,
}: {
  notice: PaidNotice;
  onLeave: () => void;
}) {
  const { t, cartCount, openDialog } = useStorefront((state) => ({
    t: state.t,
    cartCount: state.cartCount,
    openDialog: state.openDialog,
  }));
  const [paused, setPaused] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const leave = useCallback(() => fadeAway(card.current, onLeave), [onLeave]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(leave, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [paused, leave]);

  return (
    <div
      ref={card}
      className="added-toast paid-toast"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!card.current?.contains(event.relatedTarget as Node | null))
          setPaused(false);
      }}
    >
      <div className="added-toast-body">
        <p className="added-toast-title">
          <CheckIcon />
          {t("paidOrderNoticeTitle", { order: notice.orderId })}
        </p>
        {notice.removed && <p>{t("paidOrderNoticeText")}</p>}
        {notice.check && <p>{t("resultCheckBag")}</p>}
      </div>
      <div className="added-toast-actions">
        {cartCount > 0 ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              onLeave();
              openDialog("cartPanel");
            }}
          >
            {t("viewBag")}
          </button>
        ) : (
          <span className="paid-toast-spacer" />
        )}
        <CloseButton label={t("guideClose")} onClick={leave} />
      </div>
    </div>
  );
}
