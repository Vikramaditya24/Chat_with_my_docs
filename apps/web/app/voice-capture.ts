interface RecognitionResult {
  isFinal: boolean;
  [index: number]: { transcript: string } | undefined;
}

interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}

export interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => BrowserRecognition;

export function browserRecognition() {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export type VoiceOutcome =
  | { kind: "transcript"; text: string }
  | { kind: "empty" | "cancelled" | "permission" | "failed" };

export function shouldFinishVoicePress(durationMs: number, wasRecording: boolean) {
  return wasRecording || durationMs >= 300;
}

export function createVoiceCapture(
  recognition: BrowserRecognition,
  complete: (result: VoiceOutcome) => void,
  onListening?: () => void,
) {
  let done = false;
  let started = false;
  let stopRequested = false;
  const segments: string[] = [];

  function finish(result?: VoiceOutcome) {
    if (done) return;
    done = true;
    recognition.onstart = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    if (result) complete(result);
  }

  function stopRecording() {
    try {
      recognition.stop();
    } catch {
      finish({ kind: "failed" });
    }
  }

  function finishTranscript() {
    const transcript = segments.filter(Boolean).join(" ");
    finish(transcript ? { kind: "transcript", text: transcript } : { kind: "empty" });
  }

  recognition.continuous = true;
  recognition.interimResults = false;
  recognition.onstart = () => {
    started = true;
    if (stopRequested) stopRecording();
    else onListening?.();
  };
  recognition.onresult = (event) => {
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      if (!result.isFinal) continue;
      // The browser's result array retains earlier finalized phrases.
      segments[index] ??= (result[0]?.transcript ?? "").trim();
    }
  };
  recognition.onerror = ({ error }) => {
    if (error === "not-allowed" || error === "service-not-allowed") finish({ kind: "permission" });
    else if (error === "no-speech") finishTranscript();
    else if (error === "aborted") finish({ kind: "cancelled" });
    else finish({ kind: "failed" });
  };
  recognition.onend = finishTranscript;

  return {
    start() {
      try {
        recognition.start();
      } catch (error) {
        const name = error instanceof Error ? error.name : "";
        finish({ kind: name === "NotAllowedError" || name === "SecurityError" ? "permission" : "failed" });
      }
    },
    stop() {
      if (done || stopRequested) return;
      stopRequested = true;
      if (started) stopRecording();
    },
    cancel(notify = true) {
      if (done) return;
      finish(notify ? { kind: "cancelled" } : undefined);
      try {
        recognition.abort();
      } catch {
        // A browser may have already shut the session down.
      }
    },
  };
}
