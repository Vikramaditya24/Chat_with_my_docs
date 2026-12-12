import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { apiUrl } from "./api-url";
import { Brand } from "./brand";
import { DocumentWorkspace } from "./document-workspace";
import { SignOutButton } from "./sign-out-button";

export const dynamic = "force-dynamic";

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

  return (
    <>
      <header className="app-header">
        <div className="header-content">
          <a href="#workspace" className="skip-link">Skip to workspace</a>
          <Brand />
          <div className="account-controls">
            <span className="account-email">{account.email}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main id="workspace" className="workspace-shell" tabIndex={-1}>
        <DocumentWorkspace />
      </main>
    </>
  );
}
