import pg from "pg";
import { databaseUrl } from "../src/server/database";
import { requestSheetsResync } from "../src/server/orders/order-store";

// Writes every paid order's row to the orders sheet again from the
// database: for a sheet that gained columns, or rows deleted by hand. This
// only queues the rows; in Production the hourly schedule writes them,
// keeping the owner's status and tracking number. Elsewhere the schedule
// does not run: call /api/tasks/notifications by hand (CRON_SECRET in
// .env.example). Paste the current Code.gs into the book first, or the new
// columns stay empty.

const resync = async () => {
  const connectionString = databaseUrl("DATABASE_URL_UNPOOLED");
  console.log(`Database host: ${new URL(connectionString).host}`);

  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const queued = await requestSheetsResync(client);
    console.log(
      `Queued ${queued} orders; the next scheduled run writes their rows ` +
        "(outside Production, call /api/tasks/notifications by hand).",
    );
  } finally {
    await client.end();
  }
};

resync().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
