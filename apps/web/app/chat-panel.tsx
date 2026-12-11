"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

interface Citation {
  chunkId: string;
  filename: string;
  pageNumber: number;
  excerpt: string;
}

interface ChatResponse {
  answer?: string;
  citations?: Citation[];
  error?: string;
}

interface Turn {
  question: string;
  response?: ChatResponse;
}

export function ChatPanel() {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const active = useRef<AbortController | null>(null);
  const pending = turns.length > 0 && !turns.at(-1)?.response;

  useEffect(() => () => active.current?.abort(), []);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitted = question.trim();
    if (!submitted || active.current) return;

    const controller = new AbortController();
    active.current = controller;
    setTurns((history) => [...history, { question: submitted }]);
    setQuestion("");
    let result: ChatResponse;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: submitted }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        window.location.replace("/sign-in");
        return;
      }
      const data: ChatResponse = await response.json();
      result = response.ok ? data : { error: data.error ?? "Could not answer this question." };
    } catch {
      result = { error: "Chat is temporarily unavailable." };
    } finally {
      active.current = null;
    }

    if (controller.signal.aborted) return;
    setTurns((history) => [...history.slice(0, -1), { question: submitted, response: result }]);
  }

  return (
    <section className="mt-8" aria-labelledby="chat-heading">
      <h2 id="chat-heading" className="text-xl font-semibold">Ask your documents</h2>
      <div className="mt-3 rounded-xl border border-stone-200 bg-white p-4">
        {turns.length > 0 && (
          <ol className="mb-4 space-y-4" aria-live="polite">
            {turns.map(({ question, response }, index) => (
              <li key={index} className="grid gap-2 text-sm">
                <p className="max-w-[90%] justify-self-end break-words rounded-lg bg-stone-100 px-3 py-2 font-medium">
                  {question}
                </p>
                {!response && <p className="text-stone-600">Searching your documents…</p>}
                {response?.error && <p role="alert" className="text-red-700">{response.error}</p>}
                {response?.answer && <p className="whitespace-pre-wrap break-words">{response.answer}</p>}
                {response?.citations && response.citations.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {response.citations.map((citation) => (
                      <li key={citation.chunkId} className="rounded-md border border-stone-200 px-3 py-2">
                        <details>
                          <summary className="cursor-pointer break-all font-medium">
                            {citation.filename} · page {citation.pageNumber}
                          </summary>
                          <blockquote className="mt-2 whitespace-pre-wrap break-words text-stone-600">
                            {citation.excerpt}
                          </blockquote>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}

        <form method="post" onSubmit={ask} className="grid gap-2">
          <label htmlFor="document-question" className="text-sm font-medium">Question</label>
          <textarea id="document-question" value={question} onChange={(event) => setQuestion(event.target.value)}
            required maxLength={2_000} rows={3} placeholder="What does the document say about…?"
            className="resize-y rounded-md border border-stone-300 px-3 py-2 text-sm" />
          <button disabled={pending || !question.trim()}
            className="w-fit rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
            {pending ? "Waiting…" : "Ask"}
          </button>
        </form>
      </div>
    </section>
  );
}
