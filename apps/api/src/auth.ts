import connectPgSimple from "connect-pg-simple";
import express, { type NextFunction, type Request, type Response } from "express";
import session from "express-session";
import { createAccount, findAccount, findAccountForSignIn } from "./accounts.js";
import { allowedAuthOrigins } from "./auth-origin.js";
import { pool } from "./db.js";
import { hashPassword, verifyPassword } from "./passwords.js";

declare module "express-session" {
  interface SessionData {
    accountId?: string;
  }
}

const cookieName = "chat_docs_session";
const maxAge = 7 * 24 * 60 * 60 * 1000;

function sessionCookie(publicOrigin: URL) {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure: publicOrigin.protocol === "https:" };
}

function readCredentials(body: unknown) {
  if (typeof body !== "object" || body === null) return;
  const { email, password } = body as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string") return;

  const normalizedEmail = email.trim().toLowerCase();
  if (
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
    Buffer.byteLength(password, "utf8") > 1024 ||
    password.length === 0
  ) return;

  return { email: normalizedEmail, password };
}

async function startSession(request: Request, accountId: string) {
  await new Promise<void>((resolve, reject) => {
    request.session.regenerate((error: unknown) => {
      if (error) reject(error);
      else resolve();
    });
  });
  request.session.accountId = accountId;
  await new Promise<void>((resolve, reject) => {
    request.session.save((error: unknown) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

export function createAccountSession(secret: string, publicOrigin: URL) {
  const router = express.Router();
  const PgStore = connectPgSimple(session);
  const origins = allowedAuthOrigins(publicOrigin);
  const cookie = sessionCookie(publicOrigin);

  router.use((request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !origins.has(request.get("Origin") ?? "")) {
      response.status(403).json({ error: "Request origin is not allowed." });
      return;
    }
    next();
  });

  router.use(session({
    name: cookieName,
    secret,
    store: new PgStore({ pool, tableName: "app_sessions", disableTouch: true }),
    resave: false,
    saveUninitialized: false,
    proxy: cookie.secure,
    cookie: { ...cookie, maxAge },
  }));

  return router;
}

export function createAuthRouter(publicOrigin: URL) {
  const router = express.Router();
  const cookie = sessionCookie(publicOrigin);

  const parseCredentials = [
    (request: Request, response: Response, next: NextFunction) => {
      if (!request.is("application/json")) {
        response.status(415).json({ error: "Send credentials as JSON." });
        return;
      }
      next();
    },
    express.json({ limit: "16kb" }),
  ];

  router.post("/sign-up", ...parseCredentials, async (request, response) => {
    const credentials = readCredentials(request.body);
    if (!credentials || credentials.password.length < 12) {
      response.status(400).json({ error: "Enter a valid email and a password of at least 12 characters." });
      return;
    }

    const account = await createAccount(credentials.email, await hashPassword(credentials.password));
    if (!account) {
      response.status(409).json({ error: "An account already exists for this email." });
      return;
    }

    await startSession(request, account.id);
    response.status(201).json({ account });
  });

  router.post("/sign-in", ...parseCredentials, async (request, response) => {
    const credentials = readCredentials(request.body);
    if (!credentials) {
      response.status(400).json({ error: "Enter a valid email and password." });
      return;
    }

    const account = await findAccountForSignIn(credentials.email);
    const matches = await verifyPassword(credentials.password, account?.password_hash);
    if (!account || !matches) {
      response.status(401).json({ error: "Email or password is incorrect." });
      return;
    }

    await startSession(request, account.id);
    response.json({ account: { id: account.id, email: account.email } });
  });

  router.post("/sign-out", async (request, response) => {
    await new Promise<void>((resolve, reject) => {
      request.session.destroy((error: unknown) => {
        if (error) reject(error);
        else resolve();
      });
    });
    response.clearCookie(cookieName, cookie).status(204).end();
  });

  router.get("/session", async (request, response) => {
    const { accountId } = request.session;
    const account = accountId ? await findAccount(accountId) : undefined;
    if (!account) {
      response.status(401).json({ error: "Sign in to continue." });
      return;
    }
    response.json({ account });
  });

  return router;
}

export function accountRouteError(error: unknown, _request: Request, response: Response, next: NextFunction) {
  if (response.headersSent) return next(error);
  const status = error instanceof Error && "status" in error ? error.status : undefined;
  if (status === 413) {
    response.status(413).json({ error: "The request body is too large." });
    return;
  }
  if (status === 400 || status === 415) {
    response.status(status).json({ error: "Invalid request body." });
    return;
  }
  console.error("Account request failed.");
  response.status(500).json({ error: "The request could not be completed. Try again." });
}
