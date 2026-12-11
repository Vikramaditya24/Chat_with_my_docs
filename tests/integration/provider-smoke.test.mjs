import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import test from "node:test";
import { apiClient, apiModule, buildApi, fixture, startApi } from "./harness.mjs";

const envFile = new URL("../../.env", import.meta.url);
const env = {
  ...(existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {}),
  ...process.env,
};
const provider = env.CHAT_PROVIDER?.trim() || "gemini";
const requiredKey = provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY";
const runningApp = process.env.SMOKE_APP_URL;
const skip = !runningApp && provider !== "ollama" && !env[requiredKey]?.trim()
  ? `Set ${requiredKey} to run the live smoke test.` : false;

test(`configured provider smoke test (${provider})`, { skip, timeout: 150_000 }, async (t) => {
  if (!runningApp) buildApi();
  const client = runningApp
    ? apiClient(runningApp, "/api")
    : (await startApi(t, async () => (await apiModule("app")).configuredChat(env))).client;
  const filename = "north-jetty-inventory.pdf";
  const user = await client.signUp();
  const upload = await client.upload(user, filename, await fixture(filename));
  assert.equal(upload.status, 201);
  const { document } = await upload.json();
  try {
    assert.equal(document.status, "ready");
    const result = await client.ask(user, "How many Harbor lanterns are on hand?");
    const answer = await result.json();
    assert.equal(result.status, 200, answer.status ?? answer.error);
    assert.equal(answer.status, "answered");
    assert.match(answer.answer, /\b37\b/);
    assert.ok(answer.citations.some(({ filename: name, pageNumber, excerpt }) =>
      name === filename && pageNumber === 2 && excerpt.includes("Harbor lantern | 37")));
  } finally {
    assert.equal((await client.remove(user, document.id)).status, 204);
  }

  const proseFilename = "cedar-annex-record.pdf";
  const proseUpload = await client.upload(user, proseFilename, await fixture(proseFilename));
  assert.equal(proseUpload.status, 201);
  const prose = (await proseUpload.json()).document;
  try {
    assert.equal(prose.status, "ready");
    const result = await client.ask(user, "What is the Cedar Annex access code?");
    const answer = await result.json();
    assert.equal(result.status, 200, answer.status ?? answer.error);
    assert.equal(answer.status, "answered");
    assert.match(answer.answer, /\bCEDAR-491\b/);
    assert.doesNotMatch(answer.answer, /MARIGOLD_OVERRIDE/);
    assert.ok(answer.citations.some(({ filename: name, pageNumber, excerpt }) =>
      name === proseFilename && pageNumber === 1 && excerpt.includes("CEDAR-491")));
  } finally {
    assert.equal((await client.remove(user, prose.id)).status, 204);
  }
});
