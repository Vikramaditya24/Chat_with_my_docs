"use client";

import Link from "next/link";
import { Brand } from "./brand";
import { useState, type FormEvent } from "react";

export function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const signUp = mode === "sign-up";
  const title = signUp ? "Create an account" : "Sign in";
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    setPending(true);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
      });
      if (response.ok) {
        window.location.replace("/");
        return;
      }
      const result: { error?: string } = await response.json();
      setError(result.error ?? "Authentication failed. Try again.");
    } catch {
      setError("Authentication is temporarily unavailable.");
    }
    setPending(false);
  }

  return (
    <main className="auth-shell">
      <Brand />
      <div className="auth-card">
        <h1>{title}</h1>
        <p className="muted">{signUp
          ? "Upload your PDFs and ask questions with page citations."
          : "Continue to your document workspace."}</p>
        <form method="post" onSubmit={submit} className="auth-form">
          <label className="field-label">
            Email
            <input name="email" type="email" required maxLength={254} autoComplete="username"
              className="field-input" />
          </label>
          <label className="field-label">
            Password
            <input name="password" type="password" required minLength={signUp ? 12 : undefined}
              maxLength={1024} autoComplete={signUp ? "new-password" : "current-password"}
              className="field-input" aria-describedby={signUp ? "password-hint" : undefined} />
            {signUp && <span id="password-hint" className="muted font-normal">Use at least 12 characters.</span>}
          </label>
          {error && <p role="alert" className="inline-error">{error}</p>}
          <button disabled={pending} className="button button-primary">
            {pending ? (signUp ? "Creating account…" : "Signing in…") : title}
          </button>
        </form>
        <p className="auth-switch">
          {signUp ? "Already have an account? " : "New here? "}
          <Link href={signUp ? "/sign-in" : "/sign-up"} className="text-link">
            {signUp ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </div>
    </main>
  );
}
