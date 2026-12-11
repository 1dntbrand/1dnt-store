"use client";
import { useStorefront } from "../storefront-context";

/*
 * The brands' own artwork, unaltered, in public/assets/payments: the Apple
 * Pay mark (developer.apple.com/apple-pay/marketing), the Google Pay
 * acceptance mark (developers.google.com/pay/api/web/guides/brand-guidelines)
 * and the BLIK logo as blik.com serves it. Their rules: no changes or
 * effects, every mark at the same height, a clear space of at least a
 * quarter of that height around each. Cards are shown by a neutral icon
 * and the word, not by the Visa or Mastercard marks, whose artwork comes
 * only under an agreement with those brands.
 */
const marks = [
  { src: "/assets/payments/blik.svg", alt: "BLIK", width: 136, height: 64 },
  {
    src: "/assets/payments/apple-pay.svg",
    alt: "Apple Pay",
    width: 166,
    height: 106,
  },
  {
    src: "/assets/payments/google-pay.svg",
    alt: "Google Pay",
    width: 1094,
    height: 742,
    // The file keeps its own clear space around the mark (storefront.css).
    className: "payment-mark-google",
  },
] as const satisfies readonly {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
}[];

/** The ways to pay that Stripe's page offers, near the way to pay: under
 * the bag's total, and in the checkout's summary or under its button. */
export function PaymentMarks() {
  const t = useStorefront((state) => state.t);
  return (
    <ul className="payment-marks" aria-label={t("paymentMethods")}>
      <li className="payment-card">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <rect x="3" y="5.5" width="18" height="13" rx="2" />
          <path d="M3 9.5h18M6.5 15h4" />
        </svg>
        {t("paymentCard")}
      </li>
      {marks.map((mark) => (
        <li key={mark.src}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className={"className" in mark ? mark.className : undefined}
            src={mark.src}
            alt={mark.alt}
            width={mark.width}
            height={mark.height}
            loading="lazy"
            decoding="async"
          />
        </li>
      ))}
    </ul>
  );
}
