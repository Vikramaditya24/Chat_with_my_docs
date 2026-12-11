import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const base = new URL(process.env.AUTH_TEST_URL ?? "http://localhost:3000");
const password = randomUUID();

function sessionCookie(response: Response) {
  const header = response.headers.get("set-cookie");
  assert.ok(header?.startsWith("chat_docs_session="), "Expected a session cookie");
  assert.ok(header?.includes("HttpOnly"), "The session cookie must be HTTP-only");
  assert.ok(header?.includes("SameSite=Lax"), "The session cookie must be SameSite=Lax");
  if (base.protocol === "https:") assert.ok(header?.includes("Secure"));
  return header!.split(";")[0];
}

function request(path: string, options: RequestInit = {}) {
  return fetch(new URL(path, base), {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
}

function post(action: string, body?: object, cookie?: string, origin = base.origin) {
  const headers = new Headers({ Origin: origin });
  if (cookie) headers.set("Cookie", cookie);
  if (body) headers.set("Content-Type", "application/json");
  return request(`/api/auth/${action}`, {
    method: "POST",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function checkSession(cookie?: string, claimedAccountId: string = randomUUID()) {
  const headers = new Headers({ "X-Account-Id": claimedAccountId });
  if (cookie) headers.set("Cookie", cookie);
  return request(`/api/auth/session?accountId=${claimedAccountId}`, { headers });
}

interface Account {
  id: string;
  email: string;
}

async function readAccount(response: Response): Promise<Account> {
  const { account } = await response.json();
  assert.deepEqual(Object.keys(account).sort(), ["email", "id"]);
  return account;
}

async function assertHomeRedirects(cookie?: string) {
  const response = await request("/", { headers: cookie ? { Cookie: cookie } : undefined });
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get("location") ?? "/", base).pathname, "/sign-in");
}

test("auth uses independent Express sessions and protects the home page", async () => {
  const emailA = `auth-${randomUUID()}@example.test`;
  const emailB = `auth-${randomUUID()}@example.test`;

  await assertHomeRedirects();
  assert.equal((await checkSession()).status, 401);
  assert.equal((await post("sign-up", { email: emailA, password }, undefined, "https://other.example")).status, 403);

  const signupA = await post("sign-up", { email: emailA, password });
  const signupB = await post("sign-up", { email: emailB, password });
  assert.equal(signupA.status, 201);
  assert.equal(signupB.status, 201);
  const cookieA = sessionCookie(signupA);
  const cookieB = sessionCookie(signupB);
  const accountA = await readAccount(signupA);
  const accountB = await readAccount(signupB);
  assert.equal(accountA.email, emailA);
  assert.equal(accountB.email, emailB);
  assert.notEqual(accountA.id, accountB.id);
  assert.ok(cookieA !== cookieB, "The accounts must have different session cookies");
  assert.equal((await post("sign-up", { email: emailA.toUpperCase(), password })).status, 409);

  assert.deepEqual(await readAccount(await checkSession(cookieA, accountB.id)), accountA);
  assert.deepEqual(await readAccount(await checkSession(cookieB, accountA.id)), accountB);
  const home = await request("/", { headers: { Cookie: cookieA } });
  assert.equal(home.status, 200);
  assert.ok((await home.text()).includes(emailA));

  assert.equal((await post("sign-out", undefined, cookieA, "https://other.example")).status, 403);
  const signout = await post("sign-out", undefined, cookieA);
  assert.equal(signout.status, 204);
  assert.ok(signout.headers.get("set-cookie")?.startsWith("chat_docs_session=;"), "Expected the session cookie to be cleared");
  assert.equal((await checkSession(cookieA)).status, 401);
  await assertHomeRedirects(cookieA);
  assert.deepEqual(await readAccount(await checkSession(cookieB)), accountB);

  assert.equal((await post("sign-in", { email: emailA, password: "wrong password" })).status, 401);
  const signin = await post("sign-in", { email: emailA.toUpperCase(), password }, cookieB);
  assert.equal(signin.status, 200);
  const signedInCookie = sessionCookie(signin);
  assert.ok(signedInCookie !== cookieA && signedInCookie !== cookieB, "Sign-in must regenerate the session");
  assert.deepEqual(await readAccount(await checkSession(signedInCookie)), accountA);
  assert.equal((await checkSession(cookieB)).status, 401);
  assert.equal((await post("sign-out", undefined, signedInCookie)).status, 204);
});
