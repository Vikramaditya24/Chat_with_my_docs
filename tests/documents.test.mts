import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const base = new URL(process.env.AUTH_TEST_URL ?? "http://localhost:3000");

function request(path: string, init?: RequestInit) {
  return fetch(new URL(path, base), { ...init, signal: AbortSignal.timeout(35_000) });
}

async function signup() {
  const response = await request("/api/auth/sign-up", {
    method: "POST",
    headers: { Origin: base.origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: `pdf-${randomUUID()}@example.test`, password: randomUUID() }),
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const { account }: { account: { id: string } } = await response.json();
  return { cookie, accountId: account.id };
}

function upload(filename: string, body: ArrayBuffer, cookie?: string, claimedAccountId?: string) {
  const headers = new Headers({
    Origin: base.origin,
    "Content-Type": "application/pdf",
    "X-PDF-Filename": encodeURIComponent(filename),
  });
  if (cookie) headers.set("Cookie", cookie);
  if (claimedAccountId) headers.set("X-Account-Id", claimedAccountId);
  return request("/api/documents", { method: "POST", headers, body });
}

test("PDF upload and listing use the authenticated account and expose indexing status", async () => {
  const filename = "north-jetty-inventory.pdf";
  const bytes = await readFile(new URL(`./fixtures/${filename}`, import.meta.url));
  const body = Uint8Array.from(bytes).buffer;
  assert.equal((await request("/api/documents")).status, 401);
  assert.equal((await upload(filename, body)).status, 401);

  const owner = await signup();
  const other = await signup();
  const uploaded = await upload(filename, body, owner.cookie, other.accountId);
  assert.equal(uploaded.status, 201);
  const { document } = await uploaded.json();
  assert.equal(document.filename, filename);
  assert.notEqual(document.id, document.versionId);
  assert.equal(document.status, "ready", document.detail);
  assert.equal(document.pageCount, 2);
  assert.ok(document.chunkCount > 0);

  const ownerList = await request("/api/documents", { headers: { Cookie: owner.cookie } });
  assert.equal(ownerList.status, 200);
  assert.deepEqual((await ownerList.json()).documents, [document]);
  const otherList = await request(`/api/documents?accountId=${owner.accountId}`, {
    headers: { Cookie: other.cookie, "X-Account-Id": owner.accountId },
  });
  assert.equal(otherList.status, 200);
  assert.deepEqual((await otherList.json()).documents, []);

  const empty = await upload("empty.pdf", new ArrayBuffer(0), owner.cookie);
  assert.equal(empty.status, 201);
  assert.equal((await empty.json()).document.status, "empty");
  const failed = await upload("invalid.pdf", new TextEncoder().encode("invalid").buffer, owner.cookie);
  assert.equal(failed.status, 201);
  assert.equal((await failed.json()).document.status, "failed");
  const imageOnly = await readFile(new URL("./fixtures/image-only.pdf", import.meta.url));
  const scanned = await upload("image-only.pdf", Uint8Array.from(imageOnly).buffer, owner.cookie);
  assert.equal(scanned.status, 201);
  assert.equal((await scanned.json()).document.status, "scanned");
  const oversized = await upload("large.pdf", new ArrayBuffer(10 * 1024 * 1024 + 1), owner.cookie);
  assert.equal(oversized.status, 413);
});
