CREATE TABLE orders (
  order_id            text        PRIMARY KEY,
  attempt_id          uuid        NOT NULL UNIQUE,
  request_fingerprint text        NOT NULL,
  snapshot            jsonb       NOT NULL,
  amount_total        integer     NOT NULL CHECK (amount_total > 0),
  payment_status      text        NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'paid', 'partially_refunded', 'refunded', 'expired')),
  amount_refunded     integer     NOT NULL DEFAULT 0,
  stripe_session_id   text        UNIQUE,
  paid_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_refund_within_total
    CHECK (amount_refunded BETWEEN 0 AND amount_total),
  CONSTRAINT orders_paid_has_paid_at
    CHECK (payment_status IN ('pending', 'expired') OR paid_at IS NOT NULL)
);

CREATE TABLE stripe_events (
  event_id            text        PRIMARY KEY,
  order_id            text        REFERENCES orders(order_id),
  event_type          text        NOT NULL,
  outcome             text        NOT NULL,
  processed_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE jobs (
  job_id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id            text        NOT NULL REFERENCES orders(order_id),
  task_type           text        NOT NULL CHECK (task_type IN ('sheets_sync', 'telegram')),
  status              text        NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed')),
  attempts            integer     NOT NULL DEFAULT 0,
  next_attempt_at     timestamptz NOT NULL DEFAULT now(),
  locked_until        timestamptz,
  last_error          text,
  result_id           text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, task_type)
);

CREATE INDEX jobs_due_idx ON jobs (next_attempt_at) WHERE status = 'pending';
