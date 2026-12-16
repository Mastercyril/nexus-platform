/**
 * Client media lane. The visitor's own session pays. If they are not signed in,
 * these helpers return null and the caller uses the backup reader and the
 * local clip renderer. Nothing here is shown as a third-party name.
 */
import { visitorAi } from "./visitor-lane";

type CloudAi = {
  txt2img?: (prompt: string, options?: Record<string, unknown>) => Promise<unknown>;
  txt2vid?: (prompt: string, options?: Record<string, unknown>) => Promise<unknown>;
  img2txt?: (source: string, options?: Record<string, unknown>) => Promise<unknown>;
  speech2txt?: (source: string, options?: Record<string, unknown>) => Promise<unknown>;
  chat?: (messages: unknown, options?: Record<string, unknown>) => Promise<unknown>;
};

async function signedAi(): Promise<CloudAi | null> {
  return visitorAi();
}

function blobToData(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("media"));
    reader.readAsDataURL(blob);
  });
}

async function toDataUrl(value: unknown): Promise<string | null> {
  if (!value) return null;
  if (typeof value === "string") {
    if (value.startsWith("data:")) return value;
    if (/^(https?:|blob:)/i.test(value)) {
      const res = await fetch(value);
      if (!res.ok) return null;
      return blobToData(await res.blob());
    }
    return null;
  }
  if (typeof value === "object") {
    const row = value as { src?: string; url?: string; text?: string };
    if (row.src) return toDataUrl(row.src);
    if (row.url) return toDataUrl(row.url);
  }
  return null;
}

export async function cloudPicture(prompt: string): Promise<string | null> {
  const ai = await signedAi();
  if (!ai?.txt2img) return null;
  try {
    const made = await ai.txt2img(prompt.slice(0, 800), {});
    return await toDataUrl(made);
  } catch {
    return null;
  }
}

export async function cloudClip(prompt: string): Promise<string | null> {
  const ai = await signedAi();
  if (!ai?.txt2vid) return null;
  try {
    const made = await ai.txt2vid(prompt.slice(0, 800), {});
    return await toDataUrl(made);
  } catch {
    return null;
  }
}

export async function cloudRead(source: string, mime: string): Promise<string | null> {
  const ai = await signedAi();
  if (!ai) return null;
  try {
    if (mime.startsWith("audio/") && ai.speech2txt) {
      const heard = await ai.speech2txt(source, {});
      const text = typeof heard === "string" ? heard : (heard as { text?: string })?.text;
      return text?.trim() || null;
    }
    if ((mime.startsWith("image/") || mime === "application/pdf") && ai.img2txt) {
      const read = await ai.img2txt(source, {});
      const text = typeof read === "string" ? read : (read as { text?: string })?.text;
      return text?.trim() || null;
    }
  } catch {
    return null;
  }
  return null;
}
