/**
 * Read a file dropped on the Quantum Calculator.
 * Text stays in the request body only long enough to ask the backup reader.
 * The response never includes credentials, status codes, or third-party names.
 */

import { geminiKeyFromEnv, geminiStatusRetries, orderedGeminiModels, textGenerationConfig, userEndedContents } from "../lib/gemini-models.js";

const CLEAN = "The backup reader is unavailable. The file stayed on this device.";

function send(res, data) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function scrub(text) {
  return String(text || "")
    .replace(/puter|tavus|gemini|claude|chatgpt|\bgpt\b|openai/gi, "Nexus")
    .replace(/\b(401|402|403)\b/g, "")
    .replace(/failed to fetch/gi, "")
    .trim()
    .slice(0, 4000);
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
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
          body: JSON.stringify({
            contents,
            generationConfig: textGenerationConfig(700),
          }),
          signal: AbortSignal.timeout(12000),
        },
      );
      const data = await res.json().catch(() => ({}));
      const text = data?.candidates?.[0]?.content?.parts?.map((part) => part?.text || "").join("").trim();
      if (res.ok && text) return text;
      if (!geminiStatusRetries(res.status)) break;
    } catch {
      /* try the next model, then the clean fallback */
    }
  }
  return "";
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") {
    send(res, { ok: false, error: CLEAN });
    return;
  }
  try {
    const body = await readBody(req);
    const name = String(body.name || "upload").slice(0, 180);
    const text = typeof body.text === "string" ? body.text.slice(0, 12000) : "";
    let inline = null;
    if (typeof body.dataUrl === "string" && body.dataUrl.startsWith("data:") && body.dataUrl.length < 1_800_000) {
      const mime = body.dataUrl.slice(5, body.dataUrl.indexOf(";")).slice(0, 80);
      const data = body.dataUrl.slice(body.dataUrl.indexOf(",") + 1);
      if (/^(image\/(png|jpeg|webp)|application\/pdf)$/.test(mime) && data) inline = { mimeType: mime, data };
    }
    if (!text && !inline) {
      send(res, { ok: false, error: CLEAN });
      return;
    }
    const prompt = [
      "You are NEXUS for 13th Chamber. Explain the quantum content of this file in plain language.",
      "If it describes a circuit, include one JSON object {\"n\":2,\"ops\":[{\"gate\":\"h\",\"q\":0}]} using gates h,x,y,z,s,t,cnot,cz,rx,ry,rz,measure.",
      "Do not name other companies. Keep it under 160 words.",
      text ? `File ${name}:\n${text}` : `File ${name}.`,
    ].join("\n");
    const answer = scrub(await askReader(prompt, inline));
    if (!answer) {
      send(res, { ok: false, error: CLEAN });
      return;
    }
    send(res, { ok: true, text: answer });
  } catch {
    send(res, { ok: false, error: CLEAN });
  }
}
