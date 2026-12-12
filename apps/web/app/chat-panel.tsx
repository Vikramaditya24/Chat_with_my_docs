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
  const latestTurn = useRef<HTMLLIElement>(null);
  const pending = turns.length > 0 && !turns.at(-1)?.response;

  useEffect(() => {
    setSpeechAvailable(typeof window.SpeechSynthesisUtterance === "function" && !!window.speechSynthesis);
    return () => {
      active.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  useEffect(() => {
    latestTurn.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length]);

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
    <section id="document-chat" className="workspace-panel chat-panel" aria-labelledby="chat-heading" tabIndex={-1}>
      <div className="panel-heading chat-heading">
        <h1 id="chat-heading">Ask your documents</h1>
        <p className="muted">See the pages behind each answer.</p>
      </div>

      <div className="conversation">
        {turns.length === 0 ? (
          <div className="chat-empty">
            <span className="question-mark" aria-hidden="true">?</span>
            <h2>What would you like to know?</h2>
            <p className="muted">Upload a PDF, then ask about a detail, a table, or a specific section.</p>
          </div>
        ) : (
          <ol className="turn-list" aria-live="polite">
            {turns.map(({ question, response }, index) => (
              <li key={index} ref={index === turns.length - 1 ? latestTurn : undefined} className="chat-turn">
                <p className="question-bubble">{question}</p>
                <div className="answer-bubble">
                  {!response && <p className="muted">Searching your documents…</p>}
                  {response?.error && <p role="alert" className="inline-error">{response.error}</p>}
                  {response?.answer && <p className="answer-text">{response.answer}</p>}
                  {response?.citations && response.citations.length > 0 && (
                    <div className="sources">
                      <p className="sources-label">Sources</p>
                      <ul>
                        {response.citations.map((citation) => (
                          <li key={citation.chunkId}>
                            <details>
                              <summary>{citation.filename} <span>· page {citation.pageNumber}</span></summary>
                              <blockquote>{citation.excerpt}</blockquote>
                            </details>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <form method="post" onSubmit={ask} className="composer">
        <label htmlFor="document-question" className="field-label">Your question</label>
        <textarea id="document-question" value={question} onChange={(event) => setQuestion(event.target.value)}
          required maxLength={maxQuestionLength} rows={2} placeholder="Ask about something in your PDFs…"
          className="field-input question-input" />
        {question.length > maxQuestionLength && (
          <p role="status" className="inline-error">Shorten the transcript to 2,000 characters before asking.</p>
        )}
        <div className="composer-actions">
          <VoiceButton disabled={pending} onTranscript={setQuestion} />
          {speechAvailable && (
            <label className="read-aloud">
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
            className="button button-primary ask-button">
            {pending ? "Searching…" : "Ask"}
          </button>
        </div>
      </form>
    </section>
  );
}
