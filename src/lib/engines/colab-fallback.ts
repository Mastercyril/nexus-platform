/**
 * Google Colab / notebook backup path.
 * Used only as LAST RESORT when QAI2 (and Gemini house fallback) cannot answer.
 * Never used as the primary path. Independent of Puter.
 *
 * Configure either:
 *   COLAB_PROXY_URL  — HTTPS endpoint your Colab notebook exposes (ngrok/cloudflared/etc.)
 *   COLAB_NOTEBOOK_URL — public Colab link shown to the user if the proxy is down
 */

export type ColabResult = {
  text: string;
  engine: "colab-backup";
  model: string;
  notebook?: string;
};

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) : s;
}

export function colabConfigured() {
  return Boolean((process.env.COLAB_PROXY_URL || "").trim());
}

export function colabNotebookUrl() {
  return (process.env.COLAB_NOTEBOOK_URL || "").trim();
}

/** Call the Colab-hosted proxy. Throws on failure. */
export async function runColabBackup(prompt: string): Promise<ColabResult> {
  const base = (process.env.COLAB_PROXY_URL || "").replace(/\/$/, "");
  if (!base) throw new Error("Colab backup proxy is not configured");

  const key = (process.env.COLAB_PROXY_KEY || "").trim();
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;

  const attempts = [`${base}/chat`, `${base}/api/chat`, `${base}/v1/chat/completions`, base];
  let last = "Colab backup did not answer";

  for (const url of attempts) {
    try {
      const body =
        url.includes("chat/completions")
          ? { model: "colab-backup", messages: [{ role: "user", content: clip(prompt, 12000) }], stream: false }
          : { prompt: clip(prompt, 12000), message: clip(prompt, 12000), messages: [{ role: "user", content: clip(prompt, 12000) }] };

      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        last = `Colab HTTP ${res.status}`;
        continue;
      }
      const choices = data.choices as { message?: { content?: string } }[] | undefined;
      const text =
        (typeof data.reply === "string" && data.reply) ||
        (typeof data.text === "string" && data.text) ||
        (typeof data.content === "string" && data.content) ||
        (choices?.[0]?.message?.content || "") ||
        "";
      if (String(text).trim()) {
        return {
          text: String(text).trim(),
          engine: "colab-backup",
          model: "colab-notebook",
          notebook: colabNotebookUrl() || undefined,
        };
      }
      last = "Colab returned empty";
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(last);
}

/** User-facing note when only the notebook link is available. */
export function colabManualFallbackMessage() {
  const nb = colabNotebookUrl();
  if (!nb) return "";
  return `Primary engines are busy. Open the Colab backup notebook and run the cell connected to Nexus:\n${nb}`;
}
