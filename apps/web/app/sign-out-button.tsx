"use client";

import { useState } from "react";

export function SignOutButton() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function signOut() {
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST" });
      if (response.ok) {
        window.location.replace("/sign-in");
        return;
      }
    } catch {
      // Keep the current page so the user can retry.
    }
    setError("Could not sign out. Try again.");
    setPending(false);
  }

  return (
    <div>
      <button type="button" disabled={pending} onClick={signOut}
        className="rounded-md border border-stone-400 px-3 py-2 text-sm font-medium disabled:opacity-60">
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
