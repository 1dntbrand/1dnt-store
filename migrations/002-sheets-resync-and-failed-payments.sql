-- The order sheet row is synced after payment and again after every refund,
-- so a sheets_sync job is re-armed instead of inserted twice. Each re-arm
-- bumps generation; a worker marks the job sent only for the generation it
-- claimed, so a re-arm during delivery is not lost.
ALTER TABLE jobs ADD COLUMN generation integer NOT NULL DEFAULT 1;

-- Asynchronous payment methods can fail after Checkout completes.
ALTER TABLE orders DROP CONSTRAINT orders_payment_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN (
    'pending', 'paid', 'partially_refunded', 'refunded', 'expired', 'failed'
  ));

-- A failed payment, like an expired one, never has a payment date.
ALTER TABLE orders DROP CONSTRAINT orders_paid_has_paid_at;
ALTER TABLE orders ADD CONSTRAINT orders_paid_has_paid_at
  CHECK (payment_status IN ('pending', 'expired', 'failed') OR paid_at IS NOT NULL);
