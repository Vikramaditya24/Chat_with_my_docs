import { randomUUID } from "node:crypto";
import { pool } from "./db.js";

interface Account {
  id: string;
  email: string;
}

interface AccountWithPassword extends Account {
  password_hash: string;
}

export async function createAccount(email: string, passwordHash: string) {
  const result = await pool.query<Account>(
    `INSERT INTO accounts (id, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING id, email`,
    [randomUUID(), email, passwordHash],
  );
  return result.rows[0];
}

export async function findAccountForSignIn(email: string) {
  const result = await pool.query<AccountWithPassword>(
    "SELECT id, email, password_hash FROM accounts WHERE email = $1",
    [email],
  );
  return result.rows[0];
}

export async function findAccount(id: string) {
  const result = await pool.query<Account>(
    "SELECT id, email FROM accounts WHERE id = $1",
    [id],
  );
  return result.rows[0];
}
