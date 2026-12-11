"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { browserRecognition, createVoiceCapture, shouldFinishVoicePress, type VoiceOutcome } from "./voice-capture";

const messages = {
  empty: "No speech was detected. Wait for Listening before you speak, then finish recording.",
  cancelled: "Recording cancelled.",
  permission: "Microphone permission is blocked. Allow it in your browser or type your question.",
  failed: "Speech recognition couldn’t finish. Try again or type your question.",
};

interface ButtonPress {
  input: number | string;
  startedAt: number;
  wasRecording: boolean;
}

export function VoiceButton({ disabled, onTranscript }: {
  disabled: boolean;
  onTranscript: (text: string) => void;
}) {
  const capture = useRef<ReturnType<typeof createVoiceCapture> | null>(null);
  const press = useRef<ButtonPress | null>(null);
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "transcribing">("idle");
  const [message, setMessage] = useState("");

  const cancel = useCallback(() => {
    press.current = null;
    capture.current?.cancel();
  }, []);

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !capture.current) return;
      event.preventDefault();
      cancel();
    }
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      capture.current?.cancel(false);
    };
  }, [cancel]);
  useEffect(() => {
    if (disabled) cancel();
  }, [disabled, cancel]);

  function complete(result: VoiceOutcome) {
    capture.current = null;
    setPhase("idle");
    if (result.kind === "transcript") {
      onTranscript(result.text);
      setMessage("Transcript added. Review it before asking.");
    } else {
      setMessage(messages[result.kind]);
    }
  }

  function start() {
    if (disabled || capture.current) return;
    const Recognition = browserRecognition();
    if (!Recognition) {
      setMessage("Voice input is unavailable in this browser. You can still type your question.");
      return;
    }

    window.speechSynthesis?.cancel();
    try {
      const recognition = new Recognition();
      recognition.lang = document.documentElement.lang || navigator.language;
      capture.current = createVoiceCapture(recognition, complete, () => setPhase("recording"));
      setMessage("");
      setPhase("starting");
      capture.current.start();
    } catch {
      complete({ kind: "failed" });
    }
  }

  function stop() {
    if (!capture.current) return;
    setPhase("transcribing");
    capture.current.stop();
  }

  function beginPress(input: number | string, startedAt: number) {
    if (press.current) return;
    const wasRecording = capture.current !== null;
    press.current = { input, startedAt, wasRecording };
    if (!wasRecording) start();
  }

  function releasePress(input: number | string, endedAt: number) {
    const held = press.current;
    if (held?.input !== input) return;
    press.current = null;
    if (shouldFinishVoicePress(endedAt - held.startedAt, held.wasRecording)) stop();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={disabled || phase === "transcribing"}
        aria-label={phase === "starting" || phase === "recording" ? "Finish recording" : "Tap or hold to talk"}
        aria-describedby="voice-status"
        className="touch-none select-none rounded-md border border-stone-300 px-3 py-2 text-sm font-medium disabled:opacity-60"
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary || press.current) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          beginPress(event.pointerId, event.timeStamp);
        }}
        onPointerUp={(event) => {
          releasePress(event.pointerId, event.timeStamp);
        }}
        onPointerCancel={(event) => {
          if (press.current?.input === event.pointerId) cancel();
        }}
        onLostPointerCapture={(event) => {
          if (press.current?.input === event.pointerId) cancel();
        }}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key !== " " && event.key !== "Enter") return;
          event.preventDefault();
          if (!event.repeat) beginPress(event.key, event.timeStamp);
        }}
        onKeyUp={(event) => {
          if (press.current?.input !== event.key) return;
          event.preventDefault();
          releasePress(event.key, event.timeStamp);
        }}
        onBlur={() => {
          if (typeof press.current?.input === "string") cancel();
        }}
        onClick={(event) => {
          // Assistive technology can activate a button without pointer or key events.
          if (event.detail !== 0) return;
          if (capture.current) stop();
          else start();
        }}
      >
        {phase === "transcribing" ? "Transcribing…" : phase === "idle" ? "Talk" : "Finish recording"}
      </button>
      {phase !== "idle" && (
        <button type="button" onClick={cancel} className="px-2 py-2 text-sm underline">
          Cancel recording
        </button>
      )}
      <span id="voice-status" role="status" className="text-sm text-stone-600">
        {phase === "starting" ? "Opening microphone…"
          : phase === "recording" ? "Listening. Release after a hold, or tap Finish recording."
          : phase === "transcribing" ? "Preparing your transcript."
          : message || "Tap to start and finish, or hold while speaking."}
      </span>
    </div>
  );
}
