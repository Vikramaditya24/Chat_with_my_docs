# Chat with my docs

## Start locally

Install Docker with the Compose plugin and start the Docker engine. Copy `.env.example` to `.env` if you are setting up a new checkout. Set `SESSION_SECRET` in `.env` using a password manager or another secure generator to produce a random 64-character hexadecimal value. Keep `.env` private and keep the secret stable across restarts.

```sh
docker compose up --build
```

Open [the UI](http://localhost:3000), create an account, and confirm both status rows show **Connected**. [Express health](http://localhost:3001/health) returns `{"status":"ok","database":"ok"}` when PostgreSQL can execute a pgvector query and HTTP 503 when that query fails. Use the configured `WEB_PORT` and `API_PORT` if you changed them.

Compose accepts `http://localhost` and `http://127.0.0.1` on the configured web port. Stay on the same hostname after signing in because the session cookie belongs to that hostname. Set `AUTH_PUBLIC_ORIGIN` if you use a different browser origin. For an HTTPS deployment, set it to the public HTTPS origin so Express issues Secure cookies and keep the API behind the web proxy.

## Structure

- `apps/web` has the Next.js App Router and Tailwind CSS. The browser uses same-origin `/api/auth/*` routes that proxy to Express. The home page checks the Express session on each request.
- `apps/api` has the TypeScript Express server and its PostgreSQL connection pool.
- `db/migrations` enables pgvector and adds PostgreSQL tables for accounts and sessions. Compose runs migrations after PostgreSQL is ready and starts Express after they succeed. PostgreSQL data persists in a named volume.

Express hashes passwords with scrypt and uses `express-session` with a PostgreSQL store. The HTTP-only session cookie identifies a server-side session. Sessions expire after seven days and sign-out destroys the current session.

With Compose running, run `npm run test:auth` with Node.js 24 to exercise the web origin. The test creates two accounts in the configured database, so run it against a local or test instance. Set `AUTH_TEST_URL` if you changed the web origin.

## PDF uploads

Sign in to upload one PDF at a time and see indexing status. Uploads are limited to 10 MiB and 100 pages. Indexing also caps output at 400,000 characters and 1,000 chunks. Large, damaged, password-protected, blank, and image-only files show a status and explanation where applicable. Image-only pages require OCR, which is outside this version. PDFs with some text and some image-only pages index the readable pages and report how many pages were skipped.

PostgreSQL stores the original PDF under a version ID separate from the document ID. Every chunk has its own ID and carries a one-based page number and text. Its filename comes from its version. The parser uses tagged table rows when available and infers simple aligned tables from text positions otherwise. Complex untagged tables and unusual reading order may need manual interpretation.

After `npm install`, run `npm run test:pdf` to check the original North Jetty fixture against PDF.js. With Compose running, `npm run test:documents` checks upload limits, document listing, and account isolation through the browser-facing routes. It creates two test accounts.

With Node.js 24 and npm installed, run `npm install` and then `npm run typecheck` or `npm run build` to check both workspaces outside Docker.
