"use client";

import Link from "next/link";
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
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <form method="post" onSubmit={submit} className="mt-6 grid gap-4 rounded-xl border border-stone-200 bg-white p-5">
        <label className="grid gap-1 text-sm font-medium">
          Email
          <input name="email" type="email" required maxLength={254} autoComplete="username"
            className="rounded-md border border-stone-400 px-3 py-2" />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Password
          <input name="password" type="password" required minLength={signUp ? 12 : undefined}
            maxLength={1024} autoComplete={signUp ? "new-password" : "current-password"}
            className="rounded-md border border-stone-400 px-3 py-2"
            aria-describedby={signUp ? "password-hint" : undefined} />
          {signUp && <span id="password-hint" className="font-normal text-stone-600">Use at least 12 characters.</span>}
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={pending} className="rounded-md bg-stone-900 px-4 py-2 font-medium text-white disabled:opacity-60">
          {pending ? "Please wait…" : title}
        </button>
      </form>
      <Link href={signUp ? "/sign-in" : "/sign-up"} className="mt-4 inline-block text-sm underline">
        {signUp ? "Already have an account? Sign in" : "Create an account"}
      </Link>
    </main>
  );
}
