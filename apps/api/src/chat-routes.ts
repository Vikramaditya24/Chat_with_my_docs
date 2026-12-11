import express from "express";
import { createAnswerService } from "./answer-service.js";
import {
  createChatModel, createGeminiChatModel, createOllamaChatModel,
  geminiEmbeddingKey, ollamaEmbeddingKey, openAiEmbeddingKey,
} from "./chat-model.js";
import { citationsAreCurrent, createChatRetrieval } from "./chat-retrieval.js";

const maxQuestionLength = 2_000;

export function createChatRouter(
  answerQuestion?: ReturnType<typeof createAnswerService>,
  requiredKey = "GEMINI_API_KEY",
) {
  const router = express.Router();
  router.post("/", (request, response, next) => {
    if (!request.session.accountId) {
      response.status(401).json({ error: "Sign in to ask a question." });
      return;
    }
    if (!request.is("application/json")) {
      response.status(415).json({ error: "Send the question as JSON." });
      return;
    }
    next();
  }, express.json({ limit: "16kb" }), async (request, response) => {
    const body: unknown = request.body;
    const question = typeof body === "object" && body !== null && "question" in body &&
      typeof body.question === "string" ? body.question.trim() : "";
    if (!question || question.length > maxQuestionLength) {
      response.status(400).json({ error: "Enter a question of up to 2,000 characters." });
      return;
    }
    if (!answerQuestion) {
      response.status(503).json({ error: `Set ${requiredKey} in the server's environment to enable chat.` });
      return;
    }

    const result = await answerQuestion(request.session.accountId!, question);
    switch (result.status) {
      case "retrieval_error":
        response.status(503).json({ ...result, error: "I couldn’t retrieve your document evidence. Try again shortly." });
        return;
      case "answer_error":
        response.status(502).json({ ...result, error: "Evidence was retrieved, but the answer model couldn’t complete the answer." });
        return;
      case "invalid_citations":
        response.status(502).json({ ...result, error: "I couldn’t verify the sources for this answer. Try rephrasing your question." });
        return;
      case "sources_changed":
        response.status(409).json({ ...result, error: "The cited documents changed while I was answering. Ask again to use the current files." });
        return;
      default:
        response.json(result);
    }
  });
  return router;
}

type ChatConfig =
  | { provider: "ollama"; baseUrl: string; answerModel: string }
  | { provider: "gemini" | "openai"; apiKey: string; answerModel: string };

export function buildAnswerService(config: ChatConfig) {
  const [model, embeddingKey] = config.provider === "ollama"
    ? [createOllamaChatModel(config.baseUrl, config.answerModel), ollamaEmbeddingKey] as const
    : config.provider === "gemini"
      ? [createGeminiChatModel(config.apiKey, config.answerModel), geminiEmbeddingKey] as const
      : [createChatModel(config.apiKey, config.answerModel), openAiEmbeddingKey] as const;
  return createAnswerService({
    retrieve: createChatRetrieval(model.embed, embeddingKey),
    generate: model.generate,
    citationsAreCurrent,
  });
}
