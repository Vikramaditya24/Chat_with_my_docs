import express from "express";
import { accountRouteError, createAccountSession, createAuthRouter } from "./auth.js";
import { checkDatabase } from "./db.js";
import { createDocumentRouter } from "./document-routes.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const sessionSecret = process.env.SESSION_SECRET;
const publicOrigin = new URL(process.env.AUTH_PUBLIC_ORIGIN ?? "http://localhost:3000");

if (!sessionSecret || Buffer.byteLength(sessionSecret, "utf8") < 32) {
  throw new Error("Set SESSION_SECRET to a randomly generated secret of at least 32 bytes.");
}
if (!["http:", "https:"].includes(publicOrigin.protocol)) {
  throw new Error("Set AUTH_PUBLIC_ORIGIN to an HTTP or HTTPS origin.");
}

app.disable("x-powered-by");
const accountSession = createAccountSession(sessionSecret, publicOrigin);
app.use("/auth", accountSession, createAuthRouter(publicOrigin), accountRouteError);
app.use("/documents", accountSession, createDocumentRouter(), accountRouteError);

app.get("/health", async (_request, response) => {
  response.set("Cache-Control", "no-store");
  try {
    await checkDatabase();
    response.json({ status: "ok", database: "ok" });
  } catch {
    response.status(503).json({ status: "unavailable", database: "unavailable" });
  }
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Express listening on port ${port}`);
});
