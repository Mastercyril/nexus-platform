/**
 * Backup lane when the chamber call itself fails.
 * The request stays on this app. QAI2 is still tried first on the server.
 * Gemini is the only backup. No third-party host is named here.
 */

import { isRejectedModel } from "./deep-assist-pick";

type Msg = { role: "user" | "assistant" | "system"; content: string };

export const BACKUP_MODELS = ["backup"] as const;

export function backupSignedIn(): boolean {
  return false;
}

export type BackupResult = { text: string; model: string };

export async function askBackup(
  messages: Msg[],
  opts: { signal?: AbortSignal; models?: readonly string[] } = {},
): Promise<BackupResult> {
  const prompt = [...messages].reverse().find((message) => message.role === "user")?.content?.trim() || "";
  if (!prompt) throw new Error("Backup did not answer.");
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, prompt }),
    signal: opts.signal,
  });
  const data = (await res.json().catch(() => ({}))) as { reply?: string; text?: string; error?: string };
  const text = String(data.reply || data.text || "").trim();
  if (!res.ok || !text) {
    const message = data.error || "Backup did not answer.";
    if (opts.models?.length && isRejectedModel(message)) throw new Error("Backup did not answer.");
    throw new Error("Backup did not answer.");
  }
  return { text, model: "backup" };
}
