import express from "express";
import { accountRouteError, createAccountSession, createAuthRouter } from "./auth.js";
import { defaultGeminiAnswerModel } from "./chat-model.js";
import { buildAnswerService, createChatRouter } from "./chat-routes.js";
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
const provider = process.env.CHAT_PROVIDER?.trim() || "gemini";
if (provider !== "gemini" && provider !== "ollama" && provider !== "openai") {
  throw new Error("Set CHAT_PROVIDER to gemini, ollama, or openai.");
}
const requiredKey = provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY";
const apiKey = process.env[requiredKey]?.trim();
const answerQuestion = provider === "ollama" ? buildAnswerService({
  provider,
  baseUrl: process.env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434",
  answerModel: process.env.OLLAMA_CHAT_MODEL?.trim() || "qwen2.5:3b",
}) : apiKey ? buildAnswerService({
  provider,
  apiKey,
  answerModel: provider === "gemini"
    ? process.env.GEMINI_CHAT_MODEL?.trim() || defaultGeminiAnswerModel
    : process.env.OPENAI_CHAT_MODEL?.trim() || "gpt-4.1-mini",
}) : undefined;
app.use("/chat", accountSession, createChatRouter(answerQuestion, requiredKey), accountRouteError);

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
