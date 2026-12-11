import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const base = new URL(process.env.AUTH_TEST_URL ?? "http://localhost:3000");

function call(path: string, method: string, headers: Record<string, string> = {}, body?: BodyInit) {
  return fetch(new URL(path, base), {
    method, body, headers: { Origin: base.origin, ...headers }, signal: AbortSignal.timeout(150_000),
  });
}

async function signUp() {
  const response = await call("/api/auth/sign-up", "POST", { "Content-Type": "application/json" },
    JSON.stringify({ email: `lifecycle-${randomUUID()}@example.test`, password: randomUUID() }));
  assert.equal(response.status, 201);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

test("answers follow the current version through failed replacement, publication, and deletion", async () => {
  const filename = "north-jetty-inventory.pdf";
  const v1 = await readFile(new URL(`./fixtures/${filename}`, import.meta.url));
  const pdf = v1.toString("latin1");
  assert.ok(pdf.includes("(37)"));
  // Same byte length preserves the PDF's cross-reference offsets.
  const v2 = Buffer.from(pdf.replace("(37)", "(52)"), "latin1");
  const cookie = await signUp();
  const other = await signUp();
  const docs = "/api/documents";

  function putPdf(path: string, method: "POST" | "PUT", name: string, bytes: Uint8Array, session = cookie) {
    return call(path, method, {
      Cookie: session, "Content-Type": "application/pdf", "X-PDF-Filename": encodeURIComponent(name),
    }, Uint8Array.from(bytes).buffer);
  }

  async function ask() {
    const response = await call("/api/chat", "POST", { Cookie: cookie, "Content-Type": "application/json" },
      JSON.stringify({ question: "How many Harbor lanterns are on hand?" }));
    const answer = await response.json();
    assert.equal(response.status, 200, answer.status ?? answer.error);
    return answer;
  }

  async function answerFor(value: string, expectedFilename: string) {
    const response = await ask();
    assert.equal(response.status, "answered");
    assert.match(response.answer, new RegExp(`\\b${value}\\b`));
    const citations: Array<{ chunkId: string; filename: string; pageNumber: number; excerpt: string }> = response.citations;
    const row = citations.find(({ excerpt }) => excerpt.includes(`Harbor lantern | ${value}`));
    assert.ok(row);
    assert.equal(row.filename, expectedFilename);
    assert.equal(row.pageNumber, 2);
    return row.chunkId;
  }

  const initial = await putPdf(docs, "POST", filename, v1);
  assert.equal(initial.status, 201);
  const { document } = await initial.json();
  const path = `${docs}/${document.id}`;

  try {
    const v1Chunk = await answerFor("37", filename);
    assert.equal((await putPdf(path, "PUT", "v2.pdf", v2, other)).status, 404);
    assert.equal((await call(path, "DELETE", { Cookie: other })).status, 404);
    assert.equal((await call(path, "DELETE", { Cookie: cookie, Origin: "https://elsewhere.example" })).status, 403);

    const failed = await putPdf(path, "PUT", "unreadable.pdf", new TextEncoder().encode("invalid PDF"));
    assert.equal(failed.status, 422);
    const afterFailure = (await (await call(docs, "GET", { Cookie: cookie })).json()).documents[0];
    assert.equal(afterFailure.versionId, document.versionId);
    assert.equal(afterFailure.replacement.status, "failed");
    assert.equal(await answerFor("37", filename), v1Chunk);

    const replaced = await putPdf(path, "PUT", "inventory-v2.pdf", v2);
    assert.equal(replaced.status, 200);
    const current = (await replaced.json()).document;
    assert.equal(current.id, document.id);
    assert.notEqual(current.versionId, document.versionId);
    assert.notEqual(await answerFor("52", "inventory-v2.pdf"), v1Chunk);

    assert.equal((await call(path, "DELETE", { Cookie: cookie })).status, 204);
    assert.deepEqual((await (await call(docs, "GET", { Cookie: cookie })).json()).documents, []);
    const empty = await ask();
    assert.equal(empty.status, "insufficient_evidence");
    assert.deepEqual(empty.citations, []);
  } finally {
    await call(path, "DELETE", { Cookie: cookie });
  }
});
