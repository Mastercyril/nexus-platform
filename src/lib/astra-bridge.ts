/**
 * Astra backup bridge (browser only, $0 to the developer).
 *
 * Why browser only: a server holding a developer token bills the developer's
 * account, which is how the 401/402 "failed to fetch" errors happen. With the
 * User-Pays model the signed-in visitor's own free monthly allowance covers
 * the call, so a server never touches this path and no key ships in the repo.
 *
 * This is a BACKUP lane. QAI2 (foundation) is always tried first. This module
 * never imports or calls anything under qai2-v21/.
 *
 * Nothing user-facing here names the provider; labels stay 13th Chamber / NEXUS.
 */

import { isRejectedModel } from "./deep-assist-pick";

type Msg = { role: "user" | "assistant" | "system"; content: string };

type PuterChatPart = { text?: string };
type PuterLike = {
  auth: { isSignedIn: () => boolean; signIn: () => Promise<unknown> };
  ai: {
    chat: (
      messages: Msg[],
      options?: Record<string, unknown>,
    ) => Promise<AsyncIterable<PuterChatPart> | { message?: { content?: unknown } } | string>;
  };
};

const SDK_URL = "https://js.puter.com/v2/";

/** Lightest models first, so the free monthly allowance stretches furthest. */
export const BACKUP_MODELS = [
  "gemini-3.5-flash-lite",
  "openai/gpt-5.4-nano",
  "google/gemma-4-31b-it",
] as const;

let sdkPromise: Promise<PuterLike> | null = null;

function getPuter(): PuterLike | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { puter?: PuterLike }).puter || null;
}

/** Load the SDK once, in the browser only. Resolves to the puter global. */
export function loadBackupSdk(): Promise<PuterLike> {
  if (typeof window === "undefined") return Promise.reject(new Error("Backup runs in the browser only."));
  const ready = getPuter();
  if (ready) return Promise.resolve(ready);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<PuterLike>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SDK_URL;
    s.async = true;
    s.onload = () => {
      const p = getPuter();
      if (p) resolve(p);
      else reject(new Error("Backup engine did not start."));
    };
    s.onerror = () => {
      sdkPromise = null;
      reject(new Error("Backup engine could not load. Check your connection."));
    };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

export function backupSignedIn(): boolean {
  try {
    return Boolean(getPuter()?.auth.isSignedIn());
  } catch {
    return false;
  }
}

function isCreditError(msg: string) {
  return /insufficient|credit|allowance|402|quota|billing/i.test(msg);
}

function textOf(res: unknown): string {
  if (typeof res === "string") return res;
  const r = res as { message?: { content?: unknown }; text?: unknown } | null;
  const c = r?.message?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    return c
      .map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text?: unknown }).text ?? "") : ""))
      .join("");
  }
  return typeof r?.text === "string" ? r.text : "";
}

export type BackupResult = { text: string; model: string };

/**
 * Ask the backup. Must be called from a user action (click/send) so the
 * sign-in popup is allowed. Tries the light models in order and stops early
 * if the visitor's own allowance is used up.
 */
export async function askBackup(
  messages: Msg[],
  opts: { signal?: AbortSignal; models?: readonly string[] } = {},
): Promise<BackupResult> {
  const puter = await loadBackupSdk();
  if (!puter.auth.isSignedIn()) await puter.auth.signIn();

  const errors: string[] = [];
  for (const model of opts.models || BACKUP_MODELS) {
    if (opts.signal?.aborted) throw new DOMException("Stopped", "AbortError");
    try {
      const res = await puter.ai.chat(messages, { model, stream: false });
      const text = textOf(res).trim();
      if (text) return { text, model };
      errors.push(`${model}: empty`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e ?? "");
      const safe = msg.replace(/puter/gi, "Chamber Cloud");
      errors.push(safe);
      if (isCreditError(safe)) {
        throw new Error(
          "Your free monthly backup allowance is used up. It resets monthly, and QAI2 stays available.",
        );
      }
      if (/sign-?in|popup blocked|not signed/i.test(safe) && !isRejectedModel(safe)) {
        throw new Error("Chamber Cloud sign-in did not finish. QAI2 can still answer.");
      }
      if (!isRejectedModel(safe) && /network|failed to fetch|load/i.test(safe)) break;
    }
  }
  throw new Error("Chamber Cloud did not answer. QAI2 can still answer.");
}
