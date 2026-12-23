/**
 * Multimodal intake for /api/chat (finishes the Dec 22 Drive "updated v21" push).
 *
 * Requests that carry images, video, audio, PDF or file attachments are read by the
 * vision-capable backup model instead of the text-only QAI2 path, which cannot see them.
 * Accepted shapes (same contract as the Drive package):
 *   - body.images / body.media / body.attachments / body.parts
 *   - OpenAI-style messages[].content arrays (image_url, file, input_image, input_audio ...)
 *   - data: base64 URLs, { inline_data | inlineData }, { file_data | fileData }, raw base64 + mime
 *   - composer attachments { name, mimeType, dataUrl | text }
 * Remote http(s) URLs are not fetched (no server-side URL fetch), they are reported as skipped.
 */

export const MAX_MEDIA_ITEMS = 6;
export const MAX_MEDIA_BASE64_CHARS = 4_000_000;

const ALLOWED_MIME = /^(image\/(png|jpe?g|webp|gif|heic|heif)|video\/(mp4|webm|quicktime|mpeg|3gpp)|audio\/(mpeg|mp3|wav|x-wav|webm|ogg|aac|flac|mp4)|application\/pdf)$/i;

function normMime(m) {
  const v = String(m || "").trim().toLowerCase();
  if (v === "image/jpg") return "image/jpeg";
  if (v === "audio/mp3") return "audio/mpeg";
  if (v === "audio/x-wav") return "audio/wav";
  return v;
}

function fromDataUrl(value, fallbackMime) {
  const m = String(value).match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!m) return null;
  const mime = normMime(m[1] || fallbackMime || "");
  if (!m[2]) {
    // Plain (non-base64) data URL, e.g. text: encode it.
    try {
      return { mime, data: Buffer.from(decodeURIComponent(m[3]), "utf8").toString("base64") };
    } catch {
      return null;
    }
  }
  return { mime, data: m[3].replace(/\s+/g, "") };
}

/**
 * @returns {{ part?: object, text?: string, skipped?: string } | null}
 */
export function toMediaItem(item) {
  if (item == null) return null;
  if (typeof item === "string") {
    const s = item.trim();
    if (/^data:/i.test(s)) {
      const d = fromDataUrl(s);
      return d ? { part: d } : { skipped: "unreadable data URL" };
    }
    if (/^https?:\/\//i.test(s)) return { skipped: "remote URL not fetched" };
    return null;
  }
  if (typeof item !== "object") return null;

  // Composer attachment with extracted text (txt, md, code, csv ...)
  const isTextPart = item.type === "text" || item.type === "input_text";
  if (!isTextPart && typeof item.text === "string" && item.text.trim() && !item.dataUrl && !item.data && !item.url) {
    const name = typeof item.name === "string" ? item.name : "attachment";
    return { text: `[Attachment: ${name}]\n${item.text}` };
  }
  // OpenAI text parts
  if ((item.type === "text" || item.type === "input_text") && typeof item.text === "string") {
    return { text: item.text };
  }

  const rawMime = normMime(item.mime_type || item.mimeType || (typeof item.type === "string" && item.type.includes("/") ? item.type : ""));

  const inline = item.inline_data || item.inlineData;
  if (inline && typeof inline.data === "string") {
    const d = /^data:/i.test(inline.data) ? fromDataUrl(inline.data, inline.mime_type || inline.mimeType) : null;
    return { part: { mime: normMime(inline.mime_type || inline.mimeType || d?.mime || rawMime), data: d ? d.data : inline.data.replace(/\s+/g, "") } };
  }

  const fileData = item.file_data || item.fileData || (item.file && typeof item.file === "object" ? item.file.file_data || item.file : null);
  if (typeof fileData === "string") {
    if (/^data:/i.test(fileData)) {
      const d = fromDataUrl(fileData, rawMime);
      return d ? { part: { mime: rawMime || d.mime, data: d.data } } : { skipped: "unreadable data URL" };
    }
    if (/^https?:\/\//i.test(fileData)) return { skipped: "remote URL not fetched" };
  }
  if (fileData && typeof fileData === "object") {
    const uri = fileData.file_uri || fileData.fileUri;
    if (typeof fileData.data === "string") return { part: { mime: normMime(fileData.mime_type || fileData.mimeType || rawMime), data: fileData.data.replace(/\s+/g, "") } };
    if (typeof uri === "string") {
      if (/^data:/i.test(uri)) {
        const d = fromDataUrl(uri, fileData.mime_type || fileData.mimeType || rawMime);
        return d ? { part: { mime: normMime(fileData.mime_type || fileData.mimeType || rawMime) || d.mime, data: d.data } } : { skipped: "unreadable data URL" };
      }
      return { skipped: "remote file URI not fetched" };
    }
  }

  if (typeof item.dataUrl === "string" && /^data:/i.test(item.dataUrl)) {
    const d = fromDataUrl(item.dataUrl, rawMime);
    return d ? { part: { mime: rawMime || d.mime, data: d.data } } : { skipped: "unreadable data URL" };
  }

  if (typeof item.data === "string" && item.data) {
    if (/^data:/i.test(item.data)) {
      const d = fromDataUrl(item.data, rawMime);
      return d ? { part: { mime: rawMime || d.mime, data: d.data } } : { skipped: "unreadable data URL" };
    }
    if (/^https?:\/\//i.test(item.data)) return { skipped: "remote URL not fetched" };
    return { part: { mime: rawMime || "image/png", data: item.data.replace(/\s+/g, "") } };
  }

  if (item.type === "input_audio" && item.input_audio?.data) {
    const fmt = String(item.input_audio.format || "wav").toLowerCase();
    return { part: { mime: fmt === "mp3" ? "audio/mpeg" : `audio/${fmt}`, data: String(item.input_audio.data).replace(/\s+/g, "") } };
  }

  const urlVal =
    typeof item.image_url === "string" ? item.image_url
      : item.image_url?.url || item.input_image?.image_url || (typeof item.input_image === "string" ? item.input_image : undefined)
      || item.url || item.file_uri || item.fileUri;
  if (typeof urlVal === "string" && urlVal.trim()) {
    const u = urlVal.trim();
    if (/^data:/i.test(u)) {
      const d = fromDataUrl(u, rawMime);
      return d ? { part: { mime: rawMime || d.mime, data: d.data } } : { skipped: "unreadable data URL" };
    }
    if (/^https?:\/\//i.test(u)) return { skipped: "remote URL not fetched" };
  }
  return null;
}

function collectList(list, out) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    const r = toMediaItem(item);
    if (r) out.push(r);
  }
}

/** Split a message content field into text + media. */
export function parseContent(content) {
  if (typeof content === "string") return { text: content.trim(), items: [] };
  if (!Array.isArray(content)) return { text: "", items: [] };
  const texts = [];
  const items = [];
  for (const part of content) {
    if (typeof part === "string") {
      if (part.trim()) texts.push(part.trim());
      continue;
    }
    const r = toMediaItem(part);
    if (!r) continue;
    if (r.text !== undefined && (part?.type === "text" || part?.type === "input_text" || typeof part === "string")) texts.push(r.text);
    else items.push(r);
  }
  return { text: texts.join("\n").trim(), items };
}

/**
 * Inspect a /api/chat body.
 * Returns { multimodal, prompt, history, media, texts, skipped, error }
 * history entries: { role, content, media: [parts] }
 */
export function extractMultimodal(body) {
  const top = [];
  for (const key of ["images", "media", "attachments", "parts"]) collectList(body?.[key], top);
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  let prompt = String(body?.prompt || body?.message || "").trim();
  const history = [];
  let lastUserItems = null;
  let sawMessageMedia = false;

  for (const m of messages) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    const { text, items } = parseContent(m.content);
    const media = items.filter((i) => i.part).map((i) => i.part);
    if (media.length) sawMessageMedia = true;
    if (m.role === "user") {
      if (text) prompt = text;
      lastUserItems = items;
    }
    const extraTexts = items.filter((i) => i.text).map((i) => i.text);
    history.push({ role: m.role, content: [text, ...extraTexts].filter(Boolean).join("\n\n"), media, skipped: items.filter((i) => i.skipped) });
  }

  const topMedia = top.filter((i) => i.part).map((i) => i.part);
  const topTexts = top.filter((i) => i.text).map((i) => i.text);
  const lastMedia = (lastUserItems || []).filter((i) => i.part).map((i) => i.part);
  const activeMedia = [...topMedia, ...lastMedia];
  const multimodal = topMedia.length > 0 || topTexts.length > 0 || sawMessageMedia || top.some((i) => i.skipped) || (lastUserItems || []).some((i) => i.skipped);

  // Attach top-level media to the active user turn.
  if (topMedia.length || topTexts.length) {
    if (history.length && history[history.length - 1].role === "user") {
      history[history.length - 1].media.push(...topMedia);
      if (topTexts.length) history[history.length - 1].content = [history[history.length - 1].content, ...topTexts].filter(Boolean).join("\n\n");
    } else {
      history.push({ role: "user", content: [prompt, ...topTexts].filter(Boolean).join("\n\n"), media: topMedia, skipped: [] });
    }
  }
  if (topTexts.length && !prompt) prompt = "Please review the attached file(s).";

  // Drop the active user turn from history (it is re-added as the final turn by the caller).
  let active = null;
  if (history.length && history[history.length - 1].role === "user") active = history.pop();
  const finalMedia = active ? active.media : activeMedia;
  const finalText = active && active.content ? active.content : [prompt, ...topTexts].filter(Boolean).join("\n\n");

  const skipped = [
    ...top.filter((i) => i.skipped).map((i) => i.skipped),
    ...history.flatMap((h) => (h.skipped || []).map((s) => s)),
    ...((active && active.skipped) || []),
  ];

  let error = null;
  if (finalMedia.length > MAX_MEDIA_ITEMS) error = `Attach at most ${MAX_MEDIA_ITEMS} files per message.`;
  const total = finalMedia.reduce((n, p) => n + (p.data?.length || 0), 0) + history.flatMap((h) => h.media).reduce((n, p) => n + (p.data?.length || 0), 0);
  if (!error && total > MAX_MEDIA_BASE64_CHARS) error = "Attachments are too large (about 3 MB max per request).";
  const bad = [...finalMedia, ...history.flatMap((h) => h.media)].find((p) => !ALLOWED_MIME.test(p.mime || ""));
  if (!error && bad) error = `Unsupported attachment type: ${String(bad.mime || "unknown").slice(0, 60)}.`;
  const empty = [...finalMedia, ...history.flatMap((h) => h.media)].find((p) => !p.data);
  if (!error && empty) error = "An attachment was empty.";
  if (!error && multimodal && !finalMedia.length && !history.some((h) => h.media.length) && !finalText && !prompt) {
    error = "No readable attachment was found. Send files inline as base64 data URLs.";
  }

  return { multimodal, prompt: finalText || prompt, history, media: finalMedia, skipped, error };
}

/** Convert history + active turn into Gemini contents with inline media parts. */
export function geminiContents(prompt, history, media) {
  const contents = [];
  for (const m of Array.isArray(history) ? history : []) {
    const parts = [];
    if (m?.content) parts.push({ text: String(m.content) });
    for (const p of Array.isArray(m?.media) ? m.media : []) parts.push({ inline_data: { mime_type: p.mime, data: p.data } });
    if (!parts.length) continue;
    contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  const last = [];
  last.push({ text: prompt || "Describe the attached file(s) in detail." });
  for (const p of Array.isArray(media) ? media : []) last.push({ inline_data: { mime_type: p.mime, data: p.data } });
  contents.push({ role: "user", parts: last });
  return contents;
}

/** Convert history + active turn into OpenAI-style gateway messages. */
export function gatewayMessages(system, prompt, history, media) {
  const msgs = [{ role: "system", content: system }];
  for (const m of Array.isArray(history) ? history : []) {
    const med = Array.isArray(m?.media) ? m.media : [];
    if (!med.length) {
      if (m?.content) msgs.push({ role: m.role, content: String(m.content) });
      continue;
    }
    msgs.push({ role: m.role, content: [{ type: "text", text: String(m.content || "") }, ...med.map(gatewayPart)] });
  }
  const med = Array.isArray(media) ? media : [];
  const text = prompt || "Describe the attached file(s) in detail.";
  msgs.push({ role: "user", content: med.length ? [{ type: "text", text }, ...med.map(gatewayPart)] : text });
  return msgs;
}

function gatewayPart(p) {
  const url = `data:${p.mime};base64,${p.data}`;
  if (/^image\//.test(p.mime)) return { type: "image_url", image_url: { url } };
  if (p.mime === "application/pdf") return { type: "file", file: { filename: "attachment.pdf", file_data: url } };
  return { type: "image_url", image_url: { url } };
}
