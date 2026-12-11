import assert from "node:assert/strict";
import test from "node:test";
import { allowedAuthOrigins } from "../apps/api/src/auth-origin.ts";

test("local HTTP auth accepts both loopback names on the configured port", () => {
  for (const host of ["localhost", "127.0.0.1"]) {
    const origins = allowedAuthOrigins(new URL(`http://${host}:3000`));
    assert.deepEqual(origins, new Set(["http://localhost:3000", "http://127.0.0.1:3000"]));
    assert.equal(origins.has("http://localhost:3001"), false);
    assert.equal(origins.has("http://localhost.example.test:3000"), false);
    assert.equal(origins.has("null"), false);
    assert.equal(origins.has(""), false);
  }
});

test("custom and HTTPS origins require an exact origin", () => {
  for (const value of ["http://docs.example.test:3000", "https://localhost:3000", "https://docs.example.test"]) {
    const origin = new URL(value);
    assert.deepEqual(allowedAuthOrigins(origin), new Set([origin.origin]));
  }
});
