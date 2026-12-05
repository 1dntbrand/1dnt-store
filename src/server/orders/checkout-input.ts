import { isContactEmail, isContactName } from "@/domain/commerce/contact";
import {
  parseContactPhone,
  phoneInputMaxLength,
} from "@/domain/commerce/phone";
import { quoteCart } from "@/domain/commerce/quote-cart";
import { z } from "zod";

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
    // contacts; its unpaid Stripe session is closed (exercise 11).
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
