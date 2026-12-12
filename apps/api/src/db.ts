import { Pool } from "pg";

export const pool = new Pool({
  connectionTimeoutMillis: 2_000,
  query_timeout: 2_000,
  connectionString: process.env.DATABASE_URL,
});

pool.on("error", () => {
  console.error("An idle PostgreSQL connection failed.");
});

export async function checkDatabase(): Promise<void> {
  // Casting a literal verifies that the vector type is usable in this database.
  await pool.query("SELECT '[1]'::vector");
}
