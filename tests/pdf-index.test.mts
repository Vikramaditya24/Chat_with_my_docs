import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runPdfIndex } from "../apps/api/dist/run-pdf-index.js";

async function fixture(filename: string) {
  const bytes = await readFile(new URL(`./fixtures/${filename}`, import.meta.url));
  return runPdfIndex(bytes, filename);
}

test("original fixture preserves the filename, page and table row associations", async () => {
  const filename = "north-jetty-inventory.pdf";
  const result = await fixture(filename);
  assert.equal(result.status, "ready", result.detail ?? undefined);
  assert.equal(result.pageCount, 2);
  assert.equal(new Set(result.chunks.map((chunk) => chunk.id)).size, result.chunks.length);
  assert.ok(result.chunks.every((chunk) => chunk.filename === filename && /^[\da-f-]{36}$/i.test(chunk.id)));
  assert.ok(result.chunks.some((chunk) => chunk.pageNumber === 1 && chunk.text.includes("North Jetty Workshop")));
  const lantern = result.chunks.find((chunk) => chunk.text.includes("Harbor lantern | 37"));
  assert.ok(lantern);
  assert.equal(lantern.pageNumber, 2);
  assert.equal(lantern.text, "Equipment | Units on hand\nHarbor lantern | 37");
  assert.ok(!result.chunks.some((chunk) => chunk.pageNumber === 1 && /Harbor lantern|37/.test(chunk.text)));
  assert.ok(result.chunks.some((chunk) => chunk.text === "Equipment | Units on hand\nMooring rope | 12"));
});

test("blank, image-only, empty upload, and invalid data have distinct statuses", async () => {
  const blank = await fixture("blank.pdf");
  assert.equal(blank.status, "empty", blank.detail ?? undefined);
  const scanned = await fixture("image-only.pdf");
  assert.equal(scanned.status, "scanned", scanned.detail ?? undefined);
  assert.equal((await runPdfIndex(Buffer.alloc(0), "empty.pdf")).status, "empty");
  assert.equal((await runPdfIndex(Buffer.from("%PDF-1.7\nIncomplete PDF"), "invalid.pdf")).status, "failed");
  assert.deepEqual(blank.chunks, []);
  assert.deepEqual(scanned.chunks, []);
});
