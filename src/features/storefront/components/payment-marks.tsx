"use client";
import { useStorefront } from "../storefront-context";

/*
 * The brands' own artwork, unaltered, in public/assets/payments: the Apple
 * Pay mark (developer.apple.com/apple-pay/marketing), the Google Pay
 * acceptance mark (developers.google.com/pay/api/web/guides/brand-guidelines)
 * and the BLIK logo as blik.com serves it. Their rules: no changes or
 * effects, every mark at the same height, a clear space of at least a
 * quarter of that height around each. Cards are shown by a neutral badge,
 * not by the Visa or Mastercard marks, whose artwork comes only under an
 * agreement with those brands.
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

/** The ways to pay that Stripe's page offers, under the pay button. */
export function PaymentMarks() {
  const t = useStorefront((state) => state.t);
  return (
    <ul className="payment-marks" aria-label={t("paymentMethods")}>
      <li>
        {/* A badge drawn like the Apple Pay mark beside it (its size,
            corners and outline), holding the "credit-card" icon from
            Lucide (lucide.dev, ISC licence). */}
        <svg
          role="img"
          aria-label={t("paymentCard")}
          viewBox="0 0 166 106"
          width="166"
          height="106"
        >
          <rect
            x="1.75"
            y="1.75"
            width="162.5"
            height="102.5"
            rx="13"
            fill="#fff"
            stroke="#000"
            strokeWidth="3.5"
          />
          <svg
            x="43"
            y="13"
            width="80"
            height="80"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#000"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect width="20" height="14" x="2" y="5" rx="2" />
            <line x1="2" x2="22" y1="10" y2="10" />
          </svg>
        </svg>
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
