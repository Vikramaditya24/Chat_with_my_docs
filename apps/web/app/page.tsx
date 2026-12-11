export const dynamic = "force-dynamic";

async function getHealth() {
  const apiUrl = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

  try {
    const response = await fetch(new URL("/health", apiUrl), {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    const health: unknown = await response.json();

    if (health && typeof health === "object" && "database" in health) {
      if (response.ok && health.database === "ok") {
        return { api: "Connected", database: "Connected" };
      }
      if (response.status === 503 && health.database === "unavailable") {
        return { api: "Connected", database: "Unavailable" };
      }
    }
  } catch {
    // A failed health request leaves the state of PostgreSQL unknown.
  }

  return { api: "Unavailable", database: "Unknown" };
}

export default async function Home() {
  const health = await getHealth();

  return (
    <main className="mx-auto max-w-xl px-6 py-20">
      <h1 className="text-3xl font-semibold tracking-tight">Chat with my docs</h1>
      <dl className="mt-6 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white px-5 text-sm">
        <div className="flex justify-between gap-4 py-4">
          <dt>Express API</dt>
          <dd className="font-medium">{health.api}</dd>
        </div>
        <div className="flex justify-between gap-4 py-4">
          <dt>PostgreSQL + pgvector</dt>
          <dd className="font-medium">{health.database}</dd>
        </div>
      </dl>
    </main>
  );
}
