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
    <div className="sign-out">
      <button type="button" disabled={pending} onClick={signOut} className="button button-secondary">
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {error && <p role="alert" className="inline-error sign-out-error">{error}</p>}
    </div>
  );
}
