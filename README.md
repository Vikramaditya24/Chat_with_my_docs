# Chat with my docs

A PDF question-answering app with per-account documents, citations, version replacement, deletion, and optional voice input. See [the demo script](DEMO.md) for a walkthrough with original sample PDFs.

## Start locally

1. Install Docker with the Compose plugin and start its engine.
2. Copy `.env.example` to `.env` in the repository root. Set `SESSION_SECRET` to a random 64-character hexadecimal string. Keep it private and stable across restarts.
3. For the default Gemini provider, create an API key in [Google AI Studio](https://aistudio.google.com/app/apikey) and set `GEMINI_API_KEY` in `.env`. The app can start without the key, and chat becomes available once the API service receives it. The [provider options](#providers-and-data-handling) include local model inference.

Start the stack from the repository root.

```sh
docker compose up -d --build --wait
```

Open [the app](http://localhost:3000/sign-up), create an account, and upload [the North Jetty inventory](tests/fixtures/north-jetty-inventory.pdf). Ask **How many Harbor lanterns are on hand?** The expected answer is **37 units**, citing page **2**. [API health](http://localhost:3001/health) checks PostgreSQL and pgvector. Host-side Node.js and npm are only needed to run the test commands below.

Use the same hostname throughout your session. Both `localhost` and `127.0.0.1` on the configured web port are allowed for local HTTP. If you change the public origin, set `AUTH_PUBLIC_ORIGIN` to the exact origin. An HTTPS origin enables secure session cookies. `WEB_PORT` and `API_PORT` control the published local ports.

Compose waits for PostgreSQL, applies the SQL migrations in `db/migrations`, and then starts the API and web services. PostgreSQL data persists in a named Docker volume. If you change `.env` after starting, rerun the startup command to apply it.

## Architecture

```mermaid
flowchart TD
  Browser["Browser"] --> Web["Next.js UI and same-origin proxy"]
  Web --> API["Express and server-side session"]
  API --> DB["PostgreSQL and pgvector"]
  API --> PDF["PDF.js indexing worker"]
  API --> Model["Configured model provider"]
```

- **Auth.** Express hashes passwords using scrypt and uses `express-session` with a PostgreSQL store. The browser sends a host-only, HTTP-only session cookie with a seven-day lifetime. Sign-out destroys the session. Express checks the configured origin on state-changing requests.
- **Documents.** Uploading saves the original PDF and starts an indexing worker. PostgreSQL stores document IDs, version IDs, original bytes, and page-numbered chunks. Replacement stages a new version and publishes it in a transaction after successful indexing. The current version stays available during indexing and after a failed replacement. Delete cascades through all versions, original bytes, chunks, and embeddings. Changes to the active documents clear the visible chat.
- **Answers.** Typed and transcribed questions use the same authenticated endpoint. Express awaits query embedding and retrieval, then supplies the selected excerpts to the answer model. The model receives explicit instructions to treat document prose as untrusted. Express accepts only citation IDs from the retrieved evidence, checks that cited chunks still belong to the account's current ready versions, and attaches stored filenames, page numbers, and excerpts. An empty result or a model-declared lack of evidence produces an abstention. Retrieval failures and stale citations have separate error states.
- **Voice.** Tap **Talk** and wait for **Listening**. Tap **Finish recording** when done, or hold and release. Review the transcript before selecting **Ask**. **Cancel recording** or Escape discards the recording. **Read answers aloud** is opt-in and only speaks a successful answer with validated citations. Voice availability and microphone permission depend on the browser.

## The decision I would defend

**Enforce the scope of retrieval in PostgreSQL on every turn.** Express takes the account ID from the server-side session. PostgreSQL applies that account ID and the current, ready version predicates inside a materialized candidate query. The cosine top-six ranking runs over those candidates, using only embeddings matching the configured model. The same scope applies to selecting missing embeddings and writing them back. A separate, account-scoped check after generation rejects citations that became stale during the request.

A global search followed by application-side filtering could let another account's or an old version's chunks enter the candidate set. It could also crowd out relevant results for the signed-in account. Scoping before ranking keeps those chunks out of both the ranking and the evidence sent to the model. It also means a new turn uses the current document versions even when an earlier turn used different evidence.

This is a parameterized SQL boundary exercised by the two-account integration suite. It relies on server queries applying the scope consistently. PostgreSQL row-level security with restricted roles would add a second layer if this were deployed publicly. Exact search keeps this path easy to audit and is practical for a small library. Larger libraries would need measurement and an index strategy that preserves account and version scope before introducing approximate retrieval.

## PDF support and limits

| Input | Behavior |
| --- | --- |
| Text-based PDF | Extracts text by page and stores page-numbered chunks. |
| Tagged tables and simple aligned tables | Uses tagged rows when available. The layout fallback infers aligned rows and keeps a detected header with its row. |
| Mixed text and scanned pages | Indexes the readable text. The document status reports pages with no extractable text. |
| Image-only scan or empty PDF | Shows a scanned or empty status. OCR is outside this version. |
| Password-protected, damaged, or oversized PDF | Shows a failed status or an upload error. |

Limits are **10 MiB per upload**, **100 pages**, **400,000 extracted characters**, and **1,000 chunks**. The worker has a 15-second deadline and the API accepts up to two concurrent indexing jobs. Multi-column layouts, merged cells, and embedded images can lose context. Use the citation excerpt and page to verify an important answer.

## Providers and data handling

**The app stores original PDF bytes and extracted text in your local PostgreSQL database.** For a cloud model, the API sends the question and text needed to compute missing chunk embeddings. For generation it sends the question and selected excerpts with chunk IDs. The original PDF stays in PostgreSQL. Deletion removes database rows for that document. Previously transmitted provider data is governed by the provider's terms and retention policy.

| Provider | Configuration and data handling |
| --- | --- |
| Gemini (default) | `CHAT_PROVIDER=gemini`, `GEMINI_API_KEY`, optional `GEMINI_CHAT_MODEL`. Defaults to `gemini-embedding-2` and `gemini-3.1-flash-lite`. Google's unpaid terms allow use of submitted content and responses to improve its products, subject to applicable terms. Use sample documents for the unpaid demo. [Gemini API terms](https://ai.google.dev/gemini-api/terms) |
| OpenAI (optional) | `CHAT_PROVIDER=openai`, `OPENAI_API_KEY`, optional `OPENAI_CHAT_MODEL`. The API sets `store: false` on Responses requests. Provider retention and abuse-monitoring rules still apply. [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data) |
| Ollama (optional) | `CHAT_PROVIDER=ollama`. Start the local profile and pull the models below. Docker runs Ollama with cloud features disabled. An external `OLLAMA_BASE_URL` routes model requests to that configured server. [Ollama local data handling](https://docs.ollama.com/faq) |

For Ollama, set `CHAT_PROVIDER=ollama` and run the following commands.

```sh
docker compose --profile local-ai up -d --build --wait
docker compose --profile local-ai exec ollama ollama pull nomic-embed-text:v1.5
docker compose --profile local-ai exec ollama ollama pull qwen2.5:3b
```

Browser voice recognition is separate from the chat model. The browser may send microphone audio to its own speech recognition service. The chat API receives the submitted transcript as text. [Browser speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)

## Trade-offs, omissions, and risks

| Choice | Trade-off |
| --- | --- |
| PostgreSQL stores PDFs, chunks, and vectors | Keeping data in one store makes version changes atomic and deletion straightforward. Database storage and backups grow with PDF size and version history. Previous and failed versions remain until the document is deleted. |
| Lazy, model-specific embeddings | Uploads can finish without a model API key. The first question may take longer, large libraries can need retries, and switching providers requires re-embedding. |
| Page-local chunks and exact vector retrieval | Citations are easy to inspect and table rows keep their page context. A fixed top six can miss evidence when an answer spans many pages or depends on an unusual layout. |
| Original fixture-based checks | Tests are repeatable and cover tricky account boundaries, but a small set of PDFs cannot establish results for unknown layouts or all model outputs. |

- **Misleading answers are the biggest risk.** Wrong table alignment, incomplete retrieval, or model reasoning can yield a plausible answer with a real citation. Citation validation checks provenance and currency. Factual verification still requires evaluating the answer against the cited text. Model abstention and bounded context are safeguards for the demo.
- **Private data and untrusted documents.** A query bug, compromised service credential, or injection that influences model output can expose or distort content. Database scoping, citation checks, instruction separation, and account-isolation tests reduce these risks. Tenant-wide security review, stronger database roles, production logging controls, and provider terms review are prerequisites for public deployment.
- **Resource and availability limits.** PDF parsing, provider quotas and latency, and repeated embedding can degrade availability. File, page, and worker limits bound this demo. Per-account quotas, rate limiting, and durable background processing are outside this version.
- **Product scope.** This version uses independent questions, an in-page chat view, and citation excerpts. Persistent chat history, a full PDF viewer, OCR, and account recovery were left out to focus on isolation, citations, and the document lifecycle. Deletion was tested against the application database. Backup and provider retention are separate concerns.

## Verification

Install the test dependencies and run the checks with Node.js 24.

```sh
npm install --prefix apps/api --workspaces=false --no-package-lock
npm ci --prefix tests/integration --workspaces=false
npm run test:integration
npm run test:chat
npm run test:voice
npm run test:provider-smoke
```

The integration test starts an isolated PostgreSQL-compatible PGlite instance with pgvector and the real Express app. It uses two accounts, original PDFs, and deterministic provider responses. It checks isolation, embedding and generation order, a cited table answer, missing evidence, instruction-like PDF prose, and version replacement and deletion. The isolated integration and provider smoke commands compile the API automatically. The live smoke uses the configured provider and only sends the sample PDFs' relevant text and test questions. It skips key-based providers when their key is absent. To smoke-test a running Compose app instead, set `SMOKE_APP_URL=http://localhost:3000` before running it.

The browser-facing `test:auth`, `test:documents`, and `test:document-lifecycle` scripts use a running web app (default `http://localhost:3000`, override with `AUTH_TEST_URL`). They create test accounts. After installing the root workspace dependencies with `npm install`, use `npm run test:pdf` for PDF.js fixture checks, `npm run build` to build both workspaces, or `npm run typecheck` to check their types.

### Clean source check

I checked startup from an export of tracked source with no `.env`, dependencies, or build output. After setting up `.env`, `docker compose config --quiet` passed. Docker Desktop denied this session access to its Linux engine, so the container startup command remains unverified from that clean copy. The production Next.js build and API compilation passed on the host. The host API dependency install hit a Windows file permission error, so the host checks used a copy of the installed API dependencies.

The isolated account and version integration test passed, as did all 9 chat tests, all 7 voice tests, and the live Gemini smoke test. The browser-facing auth, document upload, and version lifecycle checks passed through production Next.js and Express with a fresh PGlite database and pgvector. The parallel host run returned HTTP 500 during sign-up. All 5 checks passed on the sequential retry. The two standalone PDF parser tests passed on retry with Node test process isolation disabled.

## AI-assisted development

I worked with Codex in phases and reviewed the diffs and test results before committing. [AGENTS.md](AGENTS.md) records the project rules and review expectations. Phase prompts asked for specific behaviors, such as testing an account that claims another account's ID, and holding retrieval and citation validation open to verify that voice playback waits for both.

**A mistake I caught.** The initial AI-written integration and smoke commands loaded `apps/api/dist/*.js` but assumed an API build already existed on the host. My Docker build had compiled the API inside its image. Running the tests from the checkout failed with `ERR_MODULE_NOT_FOUND` for `apps/api/dist/answer-service.js` and `apps/api/dist/db.js`, before the tests could exercise retrieval. I reproduced the missing build prerequisite with the tracked source and confirmed the fix against that same clean copy.

**What changed.** The test harness now compiles the real API before isolated tests import it. The smoke command can also use an already running app via `SMOKE_APP_URL`. The correction is in [the test harness](tests/integration/harness.mjs), included in commit `4aee603`. I use a clean source copy for startup and test checks so an old build cannot hide this class of failure.
