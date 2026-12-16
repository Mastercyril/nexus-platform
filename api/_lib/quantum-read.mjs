/**
 * Backup reader for files dropped on the Quantum Calculator.
 * Never returns a status code, a credential, or a third-party name.
 */

import { geminiKeyFromEnv, geminiStatusRetries, orderedGeminiModels, textGenerationConfig, userEndedContents } from "../../lib/gemini-models.js";

export const READER_UNAVAILABLE = "The backup reader is unavailable. The file stayed on this device.";

function scrub(text) {
  return String(text || "")
    .replace(/puter|tavus|gemini|claude|chatgpt|\bgpt\b|openai/gi, "Nexus")
    .replace(/\b(401|402|403)\b/g, "")
    .replace(/failed to fetch/gi, "")
    .trim()
    .slice(0, 4000);
}

async function askReader(prompt, inline) {
  const key = geminiKeyFromEnv(process.env);
  if (!key) return "";
  const parts = [{ text: prompt }];
  if (inline?.data && inline.mimeType) parts.push({ inlineData: inline });
  const contents = userEndedContents([{ role: "user", parts }]);
  for (const model of orderedGeminiModels(process.env.GEMINI_MODEL)) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents, generationConfig: textGenerationConfig(700) }),
          signal: AbortSignal.timeout(12000),
        },
      );
      const data = await res.json().catch(() => ({}));
      const text = data?.candidates?.[0]?.content?.parts?.map((part) => part?.text || "").join("").trim();
      if (res.ok && text) return text;
      if (!geminiStatusRetries(res.status)) break;
    } catch {
      /* next model, then the clean fallback */
    }
  }
  return "";
}

export async function readQuantumFile(body) {
  const name = String(body?.name || "upload").slice(0, 180);
  const text = typeof body?.text === "string" ? body.text.slice(0, 12000) : "";
  let inline = null;
  if (typeof body?.dataUrl === "string" && body.dataUrl.startsWith("data:") && body.dataUrl.length < 1_800_000) {
    const mime = body.dataUrl.slice(5, body.dataUrl.indexOf(";")).slice(0, 80);
    const data = body.dataUrl.slice(body.dataUrl.indexOf(",") + 1);
    if (/^(image\/(png|jpeg|webp)|application\/pdf)$/.test(mime) && data) inline = { mimeType: mime, data };
  }
  if (!text && !inline) return { ok: false, error: READER_UNAVAILABLE };
  const prompt = [
    "You are NEXUS for 13th Chamber. Explain the quantum content of this file in plain language.",
    "If it describes a circuit, include one JSON object {\"n\":2,\"ops\":[{\"gate\":\"h\",\"q\":0}]} using gates h,x,y,z,s,t,cnot,cz,rx,ry,rz,measure.",
    "Do not name other companies. Keep it under 160 words.",
    text ? `File ${name}:\n${text}` : `File ${name}.`,
  ].join("\n");
  const answer = scrub(await askReader(prompt, inline));
  if (!answer) return { ok: false, error: READER_UNAVAILABLE };
  return { ok: true, text: answer };
}
