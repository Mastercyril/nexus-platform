/** One mic path. Recognition stays off while Q is speaking. Improved: interim results + silence auto-send for clear talk. */

type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; isFinal?: boolean }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export type ListenHandlers = {
  lang: string;
  ms?: number;
  silenceMs?: number;
  onHeard: (text: string) => void;
  onInterim?: (text: string) => void;
  onDone?: () => void;
  onStatus?: (text: string) => void;
};

let speaking = false;
let current: SpeechRec | null = null;
let waitTimer = 0;
let silenceTimer = 0;

export function setQSpeaking(value: boolean) {
  speaking = value;
  if (value) stopListening();
}

export function qIsSpeaking() {
  return speaking;
}

export function stopListening() {
  window.clearTimeout(waitTimer);
  window.clearTimeout(silenceTimer);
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

/** Listen after speech has finished. Interim + silence detection so user can talk clearly without cutoff. */
export function listenFor(handlers: ListenHandlers): { stop: () => void } {
  stopListening();
  const Rec = recognitionCtor();
  const deadline = Date.now() + (handlers.ms ?? 20000);
  const silenceMs = handlers.silenceMs ?? 1600;
  let settled = false;
  let finalText = "";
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
      finish(finalText || undefined);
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
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let interim = "";
      let final = "";
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i] as { isFinal?: boolean; 0?: { transcript?: string } };
        const t = res[0]?.transcript?.trim() || "";
        if (res.isFinal) final += t + " ";
        else interim += t + " ";
      }
      final = final.trim();
      interim = interim.trim();
      if (final) finalText = (finalText + " " + final).trim();
      const display = (finalText + " " + interim).trim();
      if (display) handlers.onInterim?.(display);
      window.clearTimeout(silenceTimer);
      if (display.length > 1) {
        silenceTimer = window.setTimeout(() => finish(finalText || display), silenceMs);
      }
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
  return { stop: () => finish(finalText || undefined) };
}
