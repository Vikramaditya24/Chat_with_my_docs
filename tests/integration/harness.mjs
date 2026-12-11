import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const root = fileURLToPath(new URL("../../", import.meta.url));
const apiDist = resolve(root, process.env.INTEGRATION_API_DIST || "apps/api/dist");

export function buildApi() {
  if (process.env.INTEGRATION_API_DIST) return;

  const requireApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
  let tsc;
  try {
    tsc = requireApi.resolve("typescript/bin/tsc");
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    throw new Error("Install the local API dependencies with npm install --prefix apps/api --workspaces=false --no-package-lock, then rerun the test.");
  }

  execFileSync(process.execPath, [tsc, "-p", resolve(root, "apps/api/tsconfig.json")], { stdio: "inherit" });
}

export function apiModule(name) {
  return import(pathToFileURL(resolve(apiDist, `${name}.js`)).href);
}

export function fixture(name) {
  return readFile(new URL(`../fixtures/${name}`, import.meta.url));
}

export async function startApi(t, makeChat) {
  const db = await PGlite.create({ extensions: { vector } });
  const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0 });
  const server = createServer();
  let pool;
  t.after(async () => {
    if (server.listening) {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
    await pool?.end();
    await socket.stop();
    await db.close();
  });

  const folder = new URL("../../db/migrations/", import.meta.url);
  for (const name of (await readdir(folder)).filter((file) => file.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(name, folder), "utf8"));
  }
  await socket.start();
  const address = new URL(`postgres://${socket.getServerConn()}`);
  // Import the production pool only after assigning the disposable database.
  Object.assign(process.env, {
    PGHOST: address.hostname,
    PGPORT: address.port,
    PGDATABASE: "postgres",
    PGUSER: "postgres",
    PGPASSWORD: "",
    PGSSLMODE: "disable",
  });
  ({ pool } = await apiModule("db"));
  const { createApp } = await apiModule("app");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = new URL(`http://127.0.0.1:${server.address().port}`);
  server.on("request", createApp(randomBytes(32).toString("hex"), origin, await makeChat()));
  return { client: apiClient(origin), db };
}

export function apiClient(base, prefix = "") {
  const origin = new URL(base);
  function request(path, method = "GET", headers = {}, body) {
    return fetch(new URL(prefix + path, origin), {
      method,
      body,
      headers: { Origin: origin.origin, ...headers },
      signal: AbortSignal.timeout(150_000),
    });
  }

  return {
    request,
    async signUp() {
      const response = await request("/auth/sign-up", "POST", { "Content-Type": "application/json" },
        JSON.stringify({ email: `integration-${randomUUID()}@example.test`, password: randomUUID() }));
      assert.equal(response.status, 201);
      const cookie = response.headers.getSetCookie()[0]?.split(";")[0];
      assert.ok(cookie, "Sign-up must issue a session cookie.");
      return { cookie, id: (await response.json()).account.id };
    },
    upload(account, filename, bytes, id) {
      return request(id ? `/documents/${id}` : "/documents", id ? "PUT" : "POST", {
        Cookie: account.cookie, "Content-Type": "application/pdf", "X-PDF-Filename": encodeURIComponent(filename),
      }, bytes);
    },
    async list(account) {
      const response = await request("/documents", "GET", { Cookie: account.cookie });
      assert.equal(response.status, 200);
      return (await response.json()).documents;
    },
    ask(account, question, claimedAccountId) {
      return request("/chat", "POST", {
        Cookie: account.cookie, "Content-Type": "application/json", "X-Account-Id": claimedAccountId ?? account.id,
      }, JSON.stringify({ question }));
    },
    remove(account, id) {
      return request(`/documents/${id}`, "DELETE", { Cookie: account.cookie });
    },
  };
}
