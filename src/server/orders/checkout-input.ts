import {
  companyNameMaxLength,
  companyStreetMaxLength,
  isCompanyText,
  nipInputMaxLength,
  parseNip,
  parsePostalCity,
} from "@/domain/commerce/company";
import { isContactEmail, isContactName } from "@/domain/commerce/contact";
import {
  parseContactPhone,
  phoneInputMaxLength,
} from "@/domain/commerce/phone";
import { quoteCart } from "@/domain/commerce/quote-cart";
import { z } from "zod";

// Generous: the tidied line is checked against its own limit.
const postalCityInputMaxLength = 200;

/** A text a rule turns into its stored form, or an error at its path. */
const tidied = (maxLength: number, rule: (value: string) => string | null) =>
  z
    .string()
    .max(maxLength)
    .transform((value, ctx) => {
      const result = rule(value);
      if (result === null) {
        ctx.addIssue({ code: "custom", message: "Invalid value." });
        return z.NEVER;
      }
      return result;
    });

/** A company text: trimmed, then checked by the form's own rule. */
const companyText = (maxLength: number) =>
  z
    .string()
    .trim()
    .refine((value) => isCompanyText(value, maxLength));

// The company for a VAT invoice, sent only when the shopper buys as one.
// The checkout form checks the same rules (src/domain/commerce/company.ts).
const companySchema = z.object({
  nip: tidied(nipInputMaxLength, parseNip),
  name: companyText(companyNameMaxLength),
  street: companyText(companyStreetMaxLength),
  postalCity: tidied(postalCityInputMaxLength, parsePostalCity),
});

export const parseCheckoutInput = (input: unknown) => {
  const contractSchema = z.object({
    // The checkout form checks the same rules (src/domain/commerce/contact.ts).
    firstName: z.string().trim().refine(isContactName),
    lastName: z.string().trim().refine(isContactName),
    email: z.string().trim().refine(isContactEmail),
    phone: z
      .string()
      .trim()
      .max(phoneInputMaxLength)
      .transform((value, ctx) => {
        const phone = parseContactPhone(value);
        if (!phone) {
          ctx.addIssue({
            code: "custom",
            message: "Enter a valid phone number.",
          });
          return z.NEVER;
        }
        return phone.number;
      }),
    company: companySchema.optional(),
  });

  const checkoutSchema = z.object({
    attemptId: z.uuid(),
    contact: contractSchema,
    language: z.enum(["pl", "en", "ru", "uk"]),
    items: z.unknown(),
    pickupPointId: z.string().trim().min(1).max(99),
    // Polish consumer law: the terms are accepted before the order. The
    // snapshot records which version and when.
    termsAccepted: z.literal(true),
    // The attempt this one replaces after the shopper changed the cart or
    // contacts; its unpaid Stripe session is closed.
    replacesAttemptId: z.uuid().optional(),
  });

  const parsedResult = checkoutSchema.safeParse(input);

  if (!parsedResult.success) {
    const field = parsedResult.error.issues[0]?.path.join(".");

    return {
      ok: false as const,
      code: "invalid_input" as const,
      ...(field ? { field } : {}),
    };
  }

  const quote = quoteCart(parsedResult.data.items);

  if (!quote.ok) return quote;

  return {
    ok: true as const,
    value: {
      ...parsedResult.data,
      items: quote.items,
      pricing: quote.pricing,
      shippingCountry: "PL",
    },
  };
};
