import assert from "node:assert/strict";
import { test } from "node:test";
import { requestSheetsResync } from "../../../src/server/orders/order-store";

test("queues the sheet row of every paid order that still has its contacts", async () => {
  const queries: string[] = [];
  const client = {
    query: async (sql: string) => {
      queries.push(sql);
      return { rowCount: 3 };
    },
  };

  assert.equal(
    await requestSheetsResync(
      client as Parameters<typeof requestSheetsResync>[0],
    ),
    3,
  );
  assert.equal(queries.length, 1);
  const sql = queries[0].replace(/\s+/g, " ");
  assert.match(
    sql,
    /INSERT INTO jobs \(order_id, task_type\) SELECT order_id, 'sheets_sync' FROM orders/,
  );
  assert.match(
    sql,
    /payment_status IN \('paid', 'partially_refunded', 'refunded'\)/,
  );
  assert.match(sql, /snapshot \? 'contact'/);
  // The same re-arm as after a payment: pending again, a new generation.
  assert.match(
    sql,
    /ON CONFLICT \(order_id, task_type\) DO UPDATE SET status = 'pending'/,
  );
  assert.match(sql, /generation = jobs\.generation \+ 1/);
});
