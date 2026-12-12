/** Free Puter vision for Q to see and analyze the user. Perception only; does not change QAI LLM. */

declare const puter: {
  ai?: {
    chat?: (prompt: string, opts?: { images?: string[] }) => Promise<string | { message?: string }>;
  };
};

export async function describeUserWithPuter(): Promise<string | null> {
  if (typeof puter === "undefined" || !puter.ai?.chat) return null;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    await new Promise((r) => setTimeout(r, 400));
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    ctx.drawImage(video, 0, 0, 320, 240);
    stream.getTracks().forEach((t) => t.stop());
    const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    const result = await puter.ai.chat(
      "Describe the person in this photo briefly and factually: apparent age range, gender presentation, facial expression, clothing, background or setting. One or two sentences. No speculation.",
      { images: [dataUrl] },
    );
    const text = typeof result === "string" ? result : result?.message || "";
    return text.trim() || null;
  } catch {
    return null;
  }
}
