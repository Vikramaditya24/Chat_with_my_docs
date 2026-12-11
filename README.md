# Chat with my docs

## Start locally

Install Docker with the Compose plugin and start the Docker engine. Copy `.env.example` to `.env`. The example values are for local development. Then run:

```sh
docker compose up --build
```

Open [the UI](http://localhost:3000) and confirm both status rows show **Connected**. [Express health](http://localhost:3001/health) returns `{"status":"ok","database":"ok"}` when PostgreSQL can execute a pgvector query and HTTP 503 when that query fails. Adjust the links if you override `WEB_PORT` or `API_PORT`.

## Structure

- `apps/web` has the Next.js App Router and Tailwind CSS. The page calls Express from the Next.js server on each request.
- `apps/api` has the TypeScript Express server and its PostgreSQL connection pool.
- `db/migrations` has the SQL migration that enables pgvector. Compose runs the migration after PostgreSQL is ready and starts Express after the migration succeeds. PostgreSQL data persists in a named volume.

With Node.js 24 and npm installed, run `npm install` and then `npm run typecheck` or `npm run build` to check both workspaces outside Docker.
