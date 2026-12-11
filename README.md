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

## Document lifecycle

Use **Replace** on a document to index a new PDF while the current one stays available. A successful replacement keeps the document ID and publishes a new version. A failed replacement leaves the current PDF available. **Delete** removes the document, all of its PDF versions, and their indexed chunks and embeddings. Changing the current documents clears the visible chat. An answer whose cited files changed during generation asks you to retry.

With Compose and a chat provider configured, run `npm run test:document-lifecycle` to verify answers across failed replacement, successful replacement, and deletion. It creates test accounts and uploads the inventory fixture.

## Text chat

The app and PostgreSQL run locally. Gemini handles embeddings and answers by default, using `gemini-embedding-2` and `gemini-3.1-flash-lite`. Create an API key in [Google AI Studio](https://aistudio.google.com/app/apikey), set `GEMINI_API_KEY` in the ignored `.env`, and run `docker compose up -d --build --wait`. Set `CHAT_PROVIDER=gemini` explicitly if the file already selects another provider. `GEMINI_CHAT_MODEL` is optional.

Gemini receives questions and document text used for embeddings or answers. Use sample files if you want to avoid sending sensitive content. Google sets separate free-tier quotas and data-use terms.

For entirely local inference, set `CHAT_PROVIDER=ollama`, then start the optional Ollama service and download the models once:

```sh
docker compose --profile local-ai up -d --build --wait
docker compose --profile local-ai exec ollama ollama pull nomic-embed-text:v1.5
docker compose --profile local-ai exec ollama ollama pull qwen2.5:3b
```

The model downloads total about 2.2 GB. Keep the Ollama service running while using chat. If you already run Ollama outside Docker, set `OLLAMA_BASE_URL` to its reachable address and pull the same models there. The default Compose service stays on the internal network.

To opt into OpenAI instead, set `CHAT_PROVIDER=openai` and `OPENAI_API_KEY` in the ignored `.env`. This sends question and document text to OpenAI. Set `OPENAI_CHAT_MODEL` to use another Responses model with structured output support.

Questions are independent. On first use, chat computes and caches missing embeddings for the signed-in account’s current ready versions. Switching providers re-embeds the current chunks as needed. PostgreSQL ranks up to six chunks by cosine distance after filtering by account, version, and embedding model. The API waits for retrieval, checks model citation IDs against the retrieved chunks, and uses stored metadata for the displayed sources. Each retry for a large library resumes from cached embeddings and processes another bounded set of batches.

Run `npm run test:chat` for deterministic answer, citation, and failure-boundary checks. These tests use a stub model and require no API key.

### Voice input

Tap **Talk**, wait for **Listening**, and tap **Finish recording** when done. You can also hold the button while speaking, then release. Space and Enter work the same way with the button focused. Review the combined transcript in the question box, then select **Ask**. Use **Cancel recording** or Escape to discard a recording.

Voice uses the browser's speech recognition service, which may process audio remotely. Support and permissions depend on the browser, and voice input typically needs localhost or HTTPS. Typed questions remain available. **Read answers aloud** uses browser speech synthesis and is off by default. Only successful answers with validated citations are spoken.

Run `npm run test:voice` to check transcript handling and speech ordering with deferred retrieval and citation validation.

### Integration checks

Use Node.js 24 and run:

```sh
npm ci --prefix tests/integration
npm run test:integration
```

Install the API dependencies first if you've only run the app in Docker. Use `npm install --prefix apps/api --workspaces=false --no-package-lock` from the project root. The integration suite and isolated provider smoke test compile the API automatically before running.

The suite starts the production Express app with an isolated PostgreSQL-compatible PGlite instance and the pgvector extension. It uses two test accounts, the original North Jetty and Cedar Annex PDFs, and deterministic Gemini API responses. It checks source excerpts and page numbers from authorized chat responses, since the app has no separate PDF viewer endpoint.

Run `npm run test:provider-smoke` separately to exercise the provider selected in `.env`. This may consume a small amount of API quota and sends only the original sample fixtures and their test questions. It skips key-based providers when their key is absent. To use a running local Compose stack instead of the isolated app, set `SMOKE_APP_URL` to the app origin (for example, `http://localhost:3000`). The smoke test deletes the sample uploads after checking the answers.
