/** One mic path. Recognition stays off while Q is speaking. */

type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export type ListenHandlers = {
  lang: string;
  ms?: number;
  onHeard: (text: string) => void;
  onDone?: () => void;
  onStatus?: (text: string) => void;
};

let speaking = false;
let current: SpeechRec | null = null;
let waitTimer = 0;

export function setQSpeaking(value: boolean) {
  speaking = value;
  if (value) stopListening();
}

export function qIsSpeaking() {
  return speaking;
}

export function stopListening() {
  window.clearTimeout(waitTimer);
  const rec = current;
  current = null;
  try {
    rec?.stop();
  } catch {
    /* already stopped */
  }
}

function recognitionCtor(): (new () => SpeechRec) | null {
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const RECOVERABLE = new Set(["no-speech", "network", "aborted", "audio-capture"]);

/** Listen after speech has finished. Retries recoverable mic errors until the deadline. */
export function listenFor(handlers: ListenHandlers): { stop: () => void } {
  stopListening();
  const Rec = recognitionCtor();
  const deadline = Date.now() + (handlers.ms ?? 20000);
  let settled = false;
  const finish = (heard?: string) => {
    if (settled) return;
    settled = true;
    stopListening();
    if (heard) handlers.onHeard(heard);
    else handlers.onDone?.();
  };
  const arm = () => {
    if (settled) return;
    if (qIsSpeaking()) {
      waitTimer = window.setTimeout(arm, 80);
      return;
    }
    if (Date.now() >= deadline) {
      finish();
      return;
    }
    if (!Rec) {
      handlers.onStatus?.("Voice input is not in this browser.");
      finish();
      return;
    }
    const rec = new Rec();
    rec.lang = handlers.lang || "en-US";
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const heard = ev.results[ev.results.length - 1]?.[0]?.transcript?.trim() || "";
      if (heard.length > 1) finish(heard);
    };
    rec.onerror = (ev) => {
      const code = ev?.error || "";
      if (code === "not-allowed") {
        handlers.onStatus?.("Allow the microphone, then try again.");
        finish();
        return;
      }
      if (!settled && RECOVERABLE.has(code)) {
        handlers.onStatus?.("Mic hiccup. Still listening.");
        try {
          rec.stop();
        } catch {
          /* restart */
        }
      }
    };
    rec.onend = () => {
      if (!settled && current === rec) window.setTimeout(arm, 350);
    };
    current = rec;
    try {
      rec.start();
    } catch {
      handlers.onStatus?.("Tap the mic, then speak.");
      window.setTimeout(arm, 400);
    }
  };
  arm();
  return { stop: () => finish() };
}
