/**
 * Visitor-paid browser lane. The script loads only in the browser.
 * Callers show 13th Chamber names, never the host name.
 */

type ChatPart = { text?: string };
type Ai = {
  chat?: (messages: unknown, options?: Record<string, unknown>) => Promise<unknown>;
  txt2img?: (prompt: string, options?: Record<string, unknown>) => Promise<unknown>;
  txt2vid?: (prompt: string, options?: Record<string, unknown>) => Promise<unknown>;
  img2txt?: (source: string, options?: Record<string, unknown>) => Promise<unknown>;
  speech2txt?: (source: string, options?: Record<string, unknown>) => Promise<unknown>;
};
type Sdk = { auth: { isSignedIn: () => boolean }; ai: Ai };

const SDK_URL = "https://js.puter.com/v2/";
let sdkPromise: Promise<Sdk> | null = null;

function readSdk(): Sdk | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { puter?: Sdk }).puter || null;
}

export function loadVisitorSdk(): Promise<Sdk> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only."));
  const ready = readSdk();
  if (ready) return Promise.resolve(ready);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<Sdk>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => {
      const sdk = readSdk();
      if (sdk) resolve(sdk);
      else reject(new Error("Backup lane did not start."));
    };
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error("Backup lane could not load."));
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

export function visitorSignedIn(): boolean {
  try {
    return Boolean(readSdk()?.auth.isSignedIn());
  } catch {
    return false;
  }
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  const row = value as { message?: { content?: unknown }; text?: unknown } | null;
  const content = row?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (part && typeof part === "object" && "text" in part ? String((part as ChatPart).text || "") : "")).join("");
  }
  return typeof row?.text === "string" ? row.text : "";
}

export async function visitorChat(messages: { role: string; content: string }[], models: string[]): Promise<string> {
  const sdk = await loadVisitorSdk();
  if (!sdk.auth.isSignedIn() || !sdk.ai.chat) throw new Error("Visitor lane is not signed in.");
  let last = "Backup did not answer.";
  for (const model of models) {
    try {
      const res = await sdk.ai.chat(messages, { model, stream: false });
      const text = textOf(res).trim();
      if (text) return text;
      last = "Empty reply";
    } catch (error) {
      last = error instanceof Error ? error.message : "Backup did not answer.";
    }
  }
  throw new Error(last);
}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function visitorAi(): Promise<Ai | null> {
  try {
    const sdk = await within(loadVisitorSdk(), 4000);
    if (!sdk.auth.isSignedIn()) return null;
    return sdk.ai;
  } catch {
    return null;
  }
}
