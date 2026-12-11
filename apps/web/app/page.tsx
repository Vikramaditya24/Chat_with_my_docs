import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { apiUrl } from "./api-url";
import { ChatPanel } from "./chat-panel";
import { DocumentsPanel } from "./documents-panel";
import { SignOutButton } from "./sign-out-button";

export const dynamic = "force-dynamic";

async function getHealth() {
  try {
    const response = await fetch(apiUrl("/health"), {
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
  const cookie = (await headers()).get("cookie") ?? "";
  const session = await fetch(apiUrl("/auth/session"), {
    headers: { cookie },
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  });
  if (session.status === 401) redirect("/sign-in");
  if (!session.ok) throw new Error("Could not check the current session.");
  const { account }: { account: { email: string } } = await session.json();

  const health = await getHealth();

  return (
    <main className="mx-auto max-w-xl px-6 py-20">
      <h1 className="text-3xl font-semibold tracking-tight">Chat with my docs</h1>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="break-all text-sm text-stone-700">{account.email}</p>
        <SignOutButton />
      </div>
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
      <DocumentsPanel />
      <ChatPanel />
    </main>
  );
}
