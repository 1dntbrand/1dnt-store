import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { databaseUrl } from "../src/server/database";

// npm scripts run from the project root.
const MIGRATIONS_DIR = path.resolve("migrations");
// Any constant works; concurrent runs only need to agree on it.
const MIGRATION_LOCK_ID = 7001;

const migrate = async () => {
  const connectionString = databaseUrl("DATABASE_URL_UNPOOLED");
  console.log(`Database host: ${new URL(connectionString).host}`);

  const client = new pg.Client({ connectionString });
  await client.connect();

  try {
    // Held until the session ends, so a second run waits instead of
    // applying the same files in parallel.
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       text        PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    // readdir does not guarantee order.
    const files = (await readdir(MIGRATIONS_DIR))
      .filter((file) => file.endsWith(".sql"))
      .sort();

    const { rows } = await client.query<{ name: string }>(
      "SELECT name FROM schema_migrations",
    );
    const applied = new Set(rows.map((row) => row.name));
    const pending = files.filter((file) => !applied.has(file));

    if (pending.length === 0) {
      console.log("Nothing to apply.");
      return;
    }

    for (const name of pending) {
      const sql = await readFile(path.join(MIGRATIONS_DIR, name), "utf8");

      await client.query("BEGIN");
      try {
        // No parameters: only then does pg run several statements at once.
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [
          name,
        ]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${name} failed`, { cause: error });
      }

      console.log(`Applied ${name}`);
    }
  } finally {
    // Ending the session also releases the advisory lock.
    await client.end();
  }
};

migrate().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
