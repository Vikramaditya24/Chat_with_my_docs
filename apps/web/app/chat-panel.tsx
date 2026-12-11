"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { requestChatAnswer, type ChatResponse } from "./chat-request";
import { VoiceButton } from "./voice-button";

const maxQuestionLength = 2_000;

interface Turn {
  question: string;
  response?: ChatResponse;
}

export function ChatPanel() {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [speechAvailable, setSpeechAvailable] = useState(false);
  const [readAnswers, setReadAnswers] = useState(false);
  const readEnabled = useRef(false);
  const active = useRef<AbortController | null>(null);
  const pending = turns.length > 0 && !turns.at(-1)?.response;

  useEffect(() => {
    setSpeechAvailable(typeof window.SpeechSynthesisUtterance === "function" && !!window.speechSynthesis);
    return () => {
      active.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitted = question.trim();
    if (!submitted || submitted.length > maxQuestionLength || active.current) return;

    const controller = new AbortController();
    active.current = controller;
    window.speechSynthesis?.cancel();
    setTurns((history) => [...history, { question: submitted }]);
    setQuestion("");
    const result = await requestChatAnswer(submitted, controller.signal, (text) => {
      if (!readEnabled.current) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = document.documentElement.lang || navigator.language;
      window.speechSynthesis.speak(utterance);
    });
    active.current = null;
    if (!result || controller.signal.aborted) return;
    if (result === "sign-in") {
      window.location.replace("/sign-in");
      return;
    }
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
            required maxLength={maxQuestionLength} rows={3} placeholder="What does the document say about…?"
            className="resize-y rounded-md border border-stone-300 px-3 py-2 text-sm" />
          <VoiceButton disabled={pending} onTranscript={setQuestion} />
          {question.length > maxQuestionLength && (
            <p role="status" className="text-sm text-stone-600">Shorten the transcript to 2,000 characters before asking.</p>
          )}
          {speechAvailable && (
            <label className="flex items-center gap-2 text-sm text-stone-700">
              <input type="checkbox" checked={readAnswers} onChange={(event) => {
                const checked = event.target.checked;
                readEnabled.current = checked;
                setReadAnswers(checked);
                if (!checked) window.speechSynthesis.cancel();
              }} />
              Read answers aloud
            </label>
          )}
          <button disabled={pending || !question.trim() || question.length > maxQuestionLength}
            className="w-fit rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
            {pending ? "Waiting…" : "Ask"}
          </button>
        </form>
      </div>
    </section>
  );
}
