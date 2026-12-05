// Contact rules shared by the checkout form and the server: what the form
// accepts, the server accepts too, so a shopper never meets a server error
// the form did not explain.

export const contactNameMinLength = 2;
export const contactNameMaxLength = 99;
// The longest address SMTP allows.
export const contactEmailMaxLength = 254;

// The same pattern zod's z.email() uses: one letter domain endings and two
// dots in a row are rejected on both sides.
const emailPattern =
  /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

/** A first or last name, after trimming. */
export function isContactName(value: string): boolean {
  const name = value.trim();
  return (
    name.length >= contactNameMinLength && name.length <= contactNameMaxLength
  );
}

/** An email address, after trimming. */
export function isContactEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= contactEmailMaxLength && emailPattern.test(email);
}
