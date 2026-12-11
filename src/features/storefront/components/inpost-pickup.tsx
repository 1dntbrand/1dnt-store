"use client";
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useStorefront } from "../storefront-context";
import {
  demoPickupPoints,
  mountGeowidget,
  pickupMode,
  type PickupPoint,
} from "../lib/inpost-geowidget";
import { ArrowIcon } from "./icons";
import { CloseButton } from "./close-button";

/**
 * The pickup point step of the checkout. The map is loaded only when the
 * shopper opens it; browsing the catalogue never loads the widget.
 * The checkout owns the chosen point and the button ref (it focuses the
 * button when the form is sent without a point).
 */
export function InpostPickup({
  value,
  onChange,
  buttonRef,
  missing,
}: {
  value: PickupPoint | null;
  onChange: (point: PickupPoint) => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** The form was sent without a point. */
  missing: boolean;
}) {
  const { t, language } = useStorefront((state) => ({
    t: state.t,
    language: state.language,
  }));
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  // Bumped by «Try again» so the map effect runs once more.
  const [attempt, setAttempt] = useState(0);
  const [unavailableNotice, setUnavailableNotice] = useState(false);

  function openPicker() {
    if (pickupMode === "unavailable") {
      setUnavailableNotice(true);
      return;
    }

    setStatus("loading");
    setOpen(true);
  }

  function closePicker() {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  }

  function choose(point: PickupPoint) {
    onChange(point);
    closePicker();
  }

  function retry() {
    setStatus("loading");
    setAttempt((n) => n + 1);
  }

  // Keeps the native dialog in step with `open`.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;

    if (open && !element.open) {
      element.showModal();
    }

    if (!open && element.open) {
      element.close();
    }
  }, [open]);

  // Always calls the latest `choose` without restarting the map effect.
  const onPointPicked = useEffectEvent((point: PickupPoint) => choose(point));

  // Puts the real map into the dialog while it is open.
  useEffect(() => {
    if (!open || pickupMode !== "widget" || !map.current) return;

    let cancelled = false;
    let remove: (() => void) | undefined;

    mountGeowidget(map.current, { language, onPoint: onPointPicked })
      .then((removeMap) => {
        if (cancelled) {
          removeMap();
          return;
        }
        remove = removeMap;
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
      remove?.();
    };
  }, [open, attempt, language]);

  const errorId = `${id}-pickup-error`;

  return (
    <>
      <button
        ref={buttonRef}
        className="pickup-button"
        type="button"
        aria-haspopup="dialog"
        aria-describedby={missing && !value ? errorId : undefined}
        onClick={openPicker}
      >
        {/* InPost's own logo, unaltered (inpost.pl/do-pobrania). Its guide
            for shops asks for at least 12px of height, better 20px. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="inpost-logo"
          src="/assets/delivery/inpost.svg"
          alt="InPost"
          width={216}
          height={88}
        />
        {value ? (
          <span className="pickup-choice">
            <strong>{value.description || value.id}</strong>
            <span>
              {value.id} · {value.address}
            </span>
          </span>
        ) : (
          <span>{t("choosePickupPoint")}</span>
        )}
        {value ? (
          <span className="pickup-change">{t("pickupChange")}</span>
        ) : (
          <ArrowIcon />
        )}
      </button>
      {missing && !value && (
        <p id={errorId} className="pickup-error" role="alert">
          {t("pickupRequired")}
        </p>
      )}
      {unavailableNotice && (
        <p className="integration-notice state-in" role="status">
          {t("pickupPreviewNotice")}
        </p>
      )}

      <dialog
        ref={dialog}
        className="pickup-dialog"
        aria-labelledby={`${id}-pickup-title`}
        // Escape closes a native dialog by itself; keep `open` in step.
        onClose={closePicker}
      >
        <div className="panel-top">
          <h2 id={`${id}-pickup-title`}>{t("pickupMapTitle")}</h2>
          <CloseButton label={t("guideClose")} onClick={closePicker} />
        </div>
        <div className="pickup-body">
          {pickupMode === "demo" ? (
            <div className="pickup-demo-list">
              <p className="field-hint">{t("pickupDemoNotice")}</p>
              {demoPickupPoints.map((point) => (
                <button
                  key={point.id}
                  type="button"
                  aria-pressed={value?.id === point.id}
                  onClick={() => choose(point)}
                >
                  <strong>{point.description}</strong>
                  <span>
                    {point.id} · {point.address}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <>
              {status !== "ready" && (
                <div className="pickup-status" role="status">
                  {status === "loading" ? (
                    <p className="pickup-loading">
                      <span className="spinner" aria-hidden="true" />
                      {t("pickupLoading")}
                    </p>
                  ) : (
                    <>
                      <p className="state-in">{t("pickupLoadError")}</p>
                      <button className="btn" type="button" onClick={retry}>
                        {t("pickupRetry")}
                      </button>
                    </>
                  )}
                </div>
              )}
              <div ref={map} className="pickup-map" />
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
