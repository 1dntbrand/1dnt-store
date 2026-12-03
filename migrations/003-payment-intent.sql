-- Refund events (exercise 17) carry the PaymentIntent, not the Checkout
-- Session, and the order id set in payment_intent_data.metadata is not copied
-- to the charge. The webhook stores the PaymentIntent when it confirms the
-- payment, so a refund finds its order by this column.
ALTER TABLE orders ADD COLUMN stripe_payment_intent_id text UNIQUE;
