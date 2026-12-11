import express from "express";
import { accountRouteError, createAccountSession, createAuthRouter } from "./auth.js";
import { defaultGeminiAnswerModel } from "./chat-model.js";
import { buildAnswerService, createChatRouter } from "./chat-routes.js";
import { checkDatabase } from "./db.js";
import { createDocumentRouter } from "./document-routes.js";

export function configuredChat(env: NodeJS.ProcessEnv = process.env) {
  const provider = env.CHAT_PROVIDER?.trim() || "gemini";
  if (provider !== "gemini" && provider !== "ollama" && provider !== "openai") {
    throw new Error("Set CHAT_PROVIDER to gemini, ollama, or openai.");
  }
  const requiredKey = provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY";
  const apiKey = env[requiredKey]?.trim();
  const answerQuestion = provider === "ollama" ? buildAnswerService({
    provider,
    baseUrl: env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434",
    answerModel: env.OLLAMA_CHAT_MODEL?.trim() || "qwen2.5:3b",
  }) : apiKey ? buildAnswerService({
    provider,
    apiKey,
    answerModel: provider === "gemini"
      ? env.GEMINI_CHAT_MODEL?.trim() || defaultGeminiAnswerModel
      : env.OPENAI_CHAT_MODEL?.trim() || "gpt-4.1-mini",
  }) : undefined;
  return { provider, requiredKey, answerQuestion };
}

export function createApp(
  sessionSecret: string | undefined,
  publicOrigin: URL,
  chat: Pick<ReturnType<typeof configuredChat>, "answerQuestion" | "requiredKey"> = configuredChat(),
) {
  if (!sessionSecret || Buffer.byteLength(sessionSecret, "utf8") < 32) {
    throw new Error("Set SESSION_SECRET to a randomly generated secret of at least 32 bytes.");
  }
  if (!["http:", "https:"].includes(publicOrigin.protocol)) {
    throw new Error("Set AUTH_PUBLIC_ORIGIN to an HTTP or HTTPS origin.");
  }

  const app = express();
  app.disable("x-powered-by");
  const accountSession = createAccountSession(sessionSecret, publicOrigin);
  app.use("/auth", accountSession, createAuthRouter(publicOrigin), accountRouteError);
  app.use("/documents", accountSession, createDocumentRouter(), accountRouteError);
  app.use("/chat", accountSession, createChatRouter(chat.answerQuestion, chat.requiredKey), accountRouteError);

  app.get("/health", async (_request, response) => {
    response.set("Cache-Control", "no-store");
    try {
      await checkDatabase();
      response.json({ status: "ok", database: "ok" });
    } catch {
      response.status(503).json({ status: "unavailable", database: "unavailable" });
    }
  });
  return app;
}
