import { useEffect, useRef, useState, type PointerEvent } from "react";
import { InstallNexusButton } from "@/components/install-nexus";
import { setQIdentity, setQSpokenVoice, speakAsQ, stopQ } from "@/components/q-face";
import { DRAW_RULES, SROUTE_STREAMS, askAgent, continueSite, extractArray, extractHtml, fallbackShapes, routeBadge, taskIsDue, type AgentMode, type SRoute, type Turn } from "@/lib/agent-brain";
import { ensureIdentity } from "@/lib/nexus-identity";

type Tab = "chat" | "build" | "canvas" | "tasks";
type ChatRow = Turn & { sroute?: SRoute | null };
type Shape = Record<string, unknown> & { t: string };
type Run = { at: number; text: string; engine: string; sroute?: SRoute | null };
type Task = {
  id: string;
  name: string;
  prompt: string;
  every: number;
  mode: AgentMode;
  paused?: boolean;
  created: number;
  runs: Run[];
};

const TASKS_KEY = "nexus.agent.tasks.v1";
const SITE_KEY = "nexus.agent.site.v1";
const ZIP = "/downloads/nexus-agent-extension.zip";

function SRoutePill({ route }: { route: SRoute }) {
  return (
    <details className="mt-2 text-[11px]">
      <summary className="inline-block cursor-pointer list-none rounded-full border border-[#818cf8]/45 bg-gradient-to-r from-[#6366f1]/20 to-[#22d3ee]/15 px-2 py-0.5 tracking-wide text-[#c9d4ff]">
        {routeBadge(route)}
      </summary>
      <div className="mt-2 flex min-w-[220px] flex-col gap-1">
        {SROUTE_STREAMS.map((name) => {
          const p = Number(route.probs[name] || 0);
          return (
            <div key={name} className={`grid grid-cols-[72px_1fr_44px] items-center gap-1.5 ${name === route.winner ? "font-bold text-white" : "text-[#8b97ab]"}`}>
              <span>{name}</span>
              <span className="h-1.5 overflow-hidden rounded-full border border-[#243040] bg-[#0b0d13]">
                <i className="block h-full bg-gradient-to-r from-[#818cf8] to-[#22d3ee]" style={{ width: `${Math.max(1, Math.round(p * 100))}%` }} />
              </span>
              <span className="text-right tabular-nums">{(p * 100).toFixed(1)}%</span>
            </div>
          );
        })}
      </div>
      <p className="mt-1 text-[10px] text-[#8b97ab]">
        R {route.R.toFixed(3)} · R17 {route.R17.toFixed(3)} · R18 {route.R18.toFixed(3)} · H(p) {route.entropy.toFixed(3)} · job {route.job} · {route.q_tokens} Q-Tokens
      </p>
    </details>
  );
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function everyLabel(minutes: number) {
  if (minutes === 15) return "every 15 min";
  if (minutes === 60) return "hourly";
  if (minutes === 360) return "every 6 h";
  if (minutes === 1440) return "daily";
  if (minutes === 10080) return "weekly";
  return `every ${minutes} min`;
}

function loadTasks(): Task[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TASKS_KEY) || "[]") as Task[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 8);
}

function paint(ctx: CanvasRenderingContext2D, shapes: Shape[], bg: HTMLImageElement | null, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#10141a";
  ctx.fillRect(0, 0, w, h);
  if (bg) ctx.drawImage(bg, 0, 0, w, h);
  for (const shape of shapes) drawShape(ctx, shape);
}

function drawShape(ctx: CanvasRenderingContext2D, shape: Shape) {
  const color = String(shape.color || "#7ee0c6");
  const size = Number(shape.size || 3);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (shape.t === "pen" || shape.t === "hi") {
    const pts = (shape.points as number[]) || [];
    ctx.globalAlpha = shape.t === "hi" ? 0.35 : 1;
    ctx.lineWidth = shape.t === "hi" ? Math.max(12, size * 4) : size;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      if (i === 0) ctx.moveTo(pts[i], pts[i + 1]);
      else ctx.lineTo(pts[i], pts[i + 1]);
    }
    ctx.stroke();
  } else if (shape.t === "rect" || shape.t === "note") {
    const x = Number(shape.x || 0);
    const y = Number(shape.y || 0);
    const w = Number(shape.w || 80);
    const h = Number(shape.h || 48);
    ctx.globalAlpha = shape.fill || shape.t === "note" ? 0.28 : 1;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeRect(x, y, w, h);
    const label = String(shape.label || shape.text || "");
    if (label) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "14px system-ui";
      wrapText(ctx, label, w - 16).forEach((line, i) => ctx.fillText(line, x + 8, y + 22 + i * 18));
    }
  } else if (shape.t === "circle") {
    ctx.beginPath();
    ctx.arc(Number(shape.x || 0), Number(shape.y || 0), Number(shape.r || 20), 0, Math.PI * 2);
    ctx.globalAlpha = 0.28;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    if (shape.label) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "14px system-ui";
      ctx.fillText(String(shape.label), Number(shape.x) - 20, Number(shape.y));
    }
  } else if (shape.t === "arrow" || shape.t === "line") {
    const x1 = Number(shape.x1 || 0);
    const y1 = Number(shape.y1 || 0);
    const x2 = Number(shape.x2 || 0);
    const y2 = Number(shape.y2 || 0);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (shape.t === "arrow") {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - 12 * Math.cos(angle - 0.4), y2 - 12 * Math.sin(angle - 0.4));
      ctx.lineTo(x2 - 12 * Math.cos(angle + 0.4), y2 - 12 * Math.sin(angle + 0.4));
      ctx.closePath();
      ctx.fill();
    }
  } else if (shape.t === "text") {
    ctx.fillStyle = color;
    ctx.font = "16px system-ui";
    wrapText(ctx, String(shape.text || ""), 260).forEach((line, i) => ctx.fillText(line, Number(shape.x || 0), Number(shape.y || 0) + i * 20));
  }
  ctx.restore();
}

export function AgentDesk() {
  const [tab, setTab] = useState<Tab>("chat");
  const [mode, setMode] = useState<AgentMode>("fast");
  const [spoken, setSpoken] = useState<"joseph" | "fast">("joseph");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [chat, setChat] = useState<ChatRow[]>([]);
  const [buildRoute, setBuildRoute] = useState<SRoute | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState("");
  const [spec, setSpec] = useState("");
  const [code, setCode] = useState("");
  const [full, setFull] = useState(false);
  const [tool, setTool] = useState("pen");
  const [color, setColor] = useState("#7ee0c6");
  const [size, setSize] = useState(3);
  const [words, setWords] = useState("");
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskName, setTaskName] = useState("");
  const [taskPrompt, setTaskPrompt] = useState("");
  const [taskEvery, setTaskEvery] = useState("60");
  const [taskCustom, setTaskCustom] = useState(30);
  const [taskMode, setTaskMode] = useState<AgentMode>("fast");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgRef = useRef<HTMLImageElement | null>(null);
  const drawRef = useRef<Shape | null>(null);
  const shapesRef = useRef<Shape[]>([]);
  shapesRef.current = shapes;

  useEffect(() => {
    const id = ensureIdentity();
    setQIdentity(() => id);
    setTasks(loadTasks());
    try {
      const saved = JSON.parse(localStorage.getItem(SITE_KEY) || "{}") as { code?: string; spec?: string };
      if (saved.code) setCode(saved.code);
      if (saved.spec) setSpec(saved.spec);
    } catch {
      /* empty board */
    }
  }, []);

  useEffect(() => {
    setQSpokenVoice(spoken);
  }, [spoken]);

  useEffect(() => {
    localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
  }, [tasks]);

  function redraw(next = shapesRef.current) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    paint(ctx, next, bgRef.current, canvas.width, canvas.height);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || tab !== "canvas") return;
    const fit = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(320, Math.floor(rect.width));
      canvas.height = Math.max(280, Math.floor(rect.height));
      redraw();
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [tab]);

  useEffect(() => {
    redraw();
  }, [shapes, tab]);

  async function say(text: string) {
    if (!text) return;
    await speakAsQ(text);
  }

  async function sendChat() {
    const prompt = draft.trim();
    if (!prompt || busy) return;
    setDraft("");
    const history = chat;
    setChat((rows) => [...rows, { role: "user", content: prompt }]);
    setBusy("QAI2 V18 is answering");
    try {
      const out = await askAgent({ prompt, history, mode });
      setChat((rows) => [...rows, { role: "assistant", content: out.text, sroute: out.sroute }]);
      if (autoSpeak || spoken === "joseph") {
        /* auto-speak only when the toggle is on */
      }
      if (autoSpeak) void say(out.text);
      setBusy(out.engine);
    } catch (error) {
      setBusy(error instanceof Error ? error.message : "Nexus Agent did not answer.");
    }
  }

  async function build(refine: boolean) {
    const request = spec.trim();
    if (!request || busy) return;
    setBusy("Building your site");
    try {
      const out = refine && code
        ? await askAgent({
            prompt: `Here is the current website:\n\`\`\`html\n${code.slice(0, 20000)}\n\`\`\`\n\nChange it like this: ${request}\nReturn the full updated document.`,
            task: "Return one complete HTML document.",
            mode,
            timeoutMs: 90000,
          }).then((first) => {
            const html = extractHtml(first.text);
            if (!html) throw new Error("Nexus Agent did not return a website. Try describing it again.");
            return { code: html, engine: first.engine, sroute: first.sroute };
          })
        : await continueSite(request, mode, setBusy);
      setCode(out.code);
      setBuildRoute(out.sroute || null);
      localStorage.setItem(SITE_KEY, JSON.stringify({ code: out.code, spec: request }));
      setBusy(`Site ready via ${out.engine}`);
    } catch (error) {
      setBusy(error instanceof Error ? error.message : "The site did not build.");
    }
  }

  function downloadSite() {
    if (!code) return;
    const name = `${(spec || "nexus-site").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "nexus-site"}.html`;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([code], { type: "text/html" }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * canvas.width, y: ((event.clientY - rect.top) / rect.height) * canvas.height };
  }

  function down(event: PointerEvent<HTMLCanvasElement>) {
    const p = point(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "text" || tool === "note") {
      const text = words.trim() || "Note";
      setShapes((rows) => [...rows, tool === "note"
        ? { t: "note", x: p.x, y: p.y, w: 180, h: 90, text, color, size }
        : { t: "text", x: p.x, y: p.y, text, color, size }]);
      return;
    }
    if (tool === "pen" || tool === "hi") drawRef.current = { t: tool, points: [p.x, p.y], color, size };
    else if (tool === "rect") drawRef.current = { t: "rect", x: p.x, y: p.y, w: 1, h: 1, color, size, fill: false, o: [p.x, p.y] };
    else if (tool === "circle") drawRef.current = { t: "circle", x: p.x, y: p.y, r: 1, color, size };
    else drawRef.current = { t: "arrow", x1: p.x, y1: p.y, x2: p.x, y2: p.y, color, size };
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const live = drawRef.current;
    if (!live) return;
    const p = point(event);
    if (live.t === "pen" || live.t === "hi") (live.points as number[]).push(p.x, p.y);
    else if (live.t === "rect") {
      const origin = live.o as number[];
      live.x = Math.min(origin[0], p.x);
      live.y = Math.min(origin[1], p.y);
      live.w = Math.abs(p.x - origin[0]);
      live.h = Math.abs(p.y - origin[1]);
    } else if (live.t === "circle") live.r = Math.hypot(p.x - Number(live.x), p.y - Number(live.y));
    else {
      live.x2 = p.x;
      live.y2 = p.y;
    }
    redraw([...shapesRef.current, live]);
  }

  function up() {
    const live = drawRef.current;
    drawRef.current = null;
    if (!live) return;
    delete live.o;
    setShapes((rows) => [...rows, live]);
  }

  async function aiDraw() {
    const prompt = words.trim();
    if (!prompt || busy) return;
    const canvas = canvasRef.current;
    const w = canvas?.width || 800;
    const h = canvas?.height || 480;
    setBusy("Drawing");
    try {
      const out = await askAgent({ prompt: `W=${w} H=${h}.\nDraw: ${prompt}`, task: DRAW_RULES, mode });
      let next = extractArray(out.text);
      if (!next.length) next = fallbackShapes(prompt, out.text, w, h, color);
      setShapes((rows) => [...rows, ...next.slice(0, 40).map((shape) => ({ ...shape, t: String(shape.t || "text"), color: shape.color || color, size }))]);
      setBusy(out.engine);
    } catch (error) {
      setBusy(error instanceof Error ? error.message : "The drawing did not finish.");
    }
  }

  async function aiWrite() {
    const prompt = words.trim();
    if (!prompt || busy) return;
    setBusy("Writing");
    try {
      const out = await askAgent({ prompt: `Write a short note for a canvas. Plain text only, under 80 words.\n${prompt}`, mode });
      setShapes((rows) => [...rows, { t: "note", x: 24, y: 24, w: 240, h: 120, text: out.text.slice(0, 400), color, size }]);
      setBusy(out.engine);
    } catch (error) {
      setBusy(error instanceof Error ? error.message : "The note did not finish.");
    }
  }

  function savePng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "nexus-agent.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    });
  }

  function onImage(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        bgRef.current = img;
        redraw();
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  }

  async function runTask(task: Task) {
    setBusy(`Running ${task.name}`);
    try {
      const out = await askAgent({ prompt: task.prompt, mode: task.mode });
      const run = { at: Date.now(), text: out.text.slice(0, 2000), engine: out.engine, sroute: out.sroute };
      setTasks((rows) => rows.map((row) => (row.id === task.id ? { ...row, runs: [run, ...row.runs].slice(0, 20) } : row)));
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification("Nexus Agent", { body: `${task.name} finished.` });
      }
      setBusy(`${task.name} finished via ${out.engine}`);
    } catch (error) {
      setBusy(error instanceof Error ? error.message : "The task did not run.");
    }
  }

  useEffect(() => {
    let stop = false;
    async function tick() {
      const due = loadTasks().filter((task) => taskIsDue(task)).slice(0, 2);
      for (const task of due) {
        if (stop) return;
        await runTask(task);
      }
    }
    const first = window.setTimeout(() => void tick(), 1500);
    const timer = window.setInterval(() => void tick(), 30000);
    return () => {
      stop = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  function addTask() {
    const prompt = taskPrompt.trim();
    if (!prompt) {
      setBusy("Tell the task what to do");
      return;
    }
    const every = taskEvery === "custom" ? Math.max(1, taskCustom || 30) : Number(taskEvery);
    const task: Task = { id: uid(), name: taskName.trim() || prompt.slice(0, 40), prompt, every, mode: taskMode, created: Date.now(), runs: [] };
    setTasks((rows) => [task, ...rows]);
    setTaskName("");
    setTaskPrompt("");
    setBusy(`Task saved: ${everyLabel(every)}`);
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
  }

  return (
    <div className="flex h-dvh flex-col bg-[#07080c] text-[#e8eef8]">
      <header className="flex flex-wrap items-center gap-2 border-b border-[#243040] px-3 py-2">
        <div className="min-w-0">
          <div className="font-display text-sm font-extrabold tracking-[0.16em]">NEXUS AGENT</div>
          <div className="text-[11px] text-[#8b97ab]">QAI2 V18</div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <a className="rounded-lg bg-[#7ee0c6] px-3 py-2 text-xs font-semibold text-[#07080c]" href={ZIP} download>
            Download Browser Extension
          </a>
          <InstallNexusButton className="rounded-lg border border-[#243040] px-3 py-2 text-xs" label="Install on Phone/Desktop" />
        </div>
      </header>
      <nav className="grid grid-cols-4 border-b border-[#243040] text-center text-xs">
        {(["chat", "build", "canvas", "tasks"] as Tab[]).map((id) => (
          <button key={id} type="button" className={`py-3 ${tab === id ? "text-[#7ee0c6]" : "text-[#8b97ab]"}`} onClick={() => setTab(id)}>
            {id === "chat" ? "Chat" : id === "build" ? "Build" : id === "canvas" ? "Write & Draw" : "Tasks"}
          </button>
        ))}
      </nav>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {tab === "chat" && (
          <div className="mx-auto flex h-full max-w-3xl flex-col">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <button type="button" className={`rounded-full border px-3 py-1 ${mode === "fast" ? "border-[#7ee0c6] text-[#7ee0c6]" : "border-[#243040]"}`} onClick={() => setMode("fast")}>Fast</button>
              <button type="button" className={`rounded-full border px-3 py-1 ${mode === "deep" ? "border-[#7ee0c6] text-[#7ee0c6]" : "border-[#243040]"}`} onClick={() => setMode("deep")}>Deep</button>
              <button type="button" className="rounded-full border border-[#243040] px-3 py-1" onClick={() => { const next = spoken === "joseph" ? "fast" : "joseph"; setSpoken(next); stopQ(); }}>{spoken === "joseph" ? "Joseph voice" : "Fast voice"}</button>
              <label className="flex items-center gap-1 text-[#8b97ab]"><input type="checkbox" checked={autoSpeak} onChange={(e) => setAutoSpeak(e.target.checked)} /> Speak replies</label>
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-auto">
              {chat.length === 0 && <p className="text-sm text-[#8b97ab]">What's up. Ask QAI2 V18 anything.</p>}
              {chat.map((row, i) => (
                <div key={i} className={`rounded-xl px-3 py-2 text-sm ${row.role === "user" ? "bg-[#151b22]" : "border border-[#243040]"}`}>
                  <p className="whitespace-pre-wrap">{row.content}</p>
                  {row.role === "assistant" && (
                    <>
                      {row.sroute && <SRoutePill route={row.sroute} />}
                      <div className="mt-2 flex gap-2">
                        <button type="button" className="rounded border border-[#243040] px-2 py-1 text-[11px]" onClick={() => void say(row.content)}>Speak</button>
                        <button type="button" className="rounded border border-[#243040] px-2 py-1 text-[11px]" onClick={() => void navigator.clipboard.writeText(row.content)}>Copy</button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void sendChat(); }}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message Nexus Agent" className="min-w-0 flex-1 rounded-lg border border-[#243040] bg-[#0b0f14] px-3 py-2 text-sm" />
              <button className="rounded-lg bg-[#7ee0c6] px-3 py-2 text-sm font-semibold text-[#07080c]" disabled={!!busy && busy.endsWith("answering")}>Send</button>
            </form>
          </div>
        )}
        {tab === "build" && (
          <div className={`mx-auto grid h-full max-w-5xl gap-3 ${full ? "" : "lg:grid-cols-2"}`}>
            <div className={full ? "hidden" : ""}>
              <textarea value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="Describe the website" className="mb-2 min-h-24 w-full rounded-lg border border-[#243040] bg-[#0b0f14] p-2 text-sm" />
              <div className="mb-2 flex flex-wrap gap-2 text-xs">
                <button type="button" className="rounded-lg bg-[#7ee0c6] px-3 py-2 font-semibold text-[#07080c]" onClick={() => void build(false)}>Build</button>
                <button type="button" className="rounded-lg border border-[#243040] px-3 py-2" onClick={() => void build(true)}>Apply change</button>
                <button type="button" className="rounded-lg border border-[#243040] px-3 py-2" onClick={() => { setCode(code); setBusy("Preview updated"); }}>Update preview</button>
                <button type="button" className="rounded-lg border border-[#243040] px-3 py-2" onClick={downloadSite}>Download .html</button>
                <button type="button" className="rounded-lg border border-[#243040] px-3 py-2" onClick={() => void navigator.clipboard.writeText(code)}>Copy</button>
                <button type="button" className="rounded-lg border border-[#243040] px-3 py-2" onClick={() => setFull(true)}>Full screen</button>
              </div>
              {buildRoute && <SRoutePill route={buildRoute} />}
              <textarea value={code} onChange={(e) => setCode(e.target.value)} placeholder="HTML appears here" className="mt-2 h-64 w-full rounded-lg border border-[#243040] bg-[#0b0f14] p-2 font-mono text-xs" />
            </div>
            <div className={full ? "fixed inset-0 z-40 bg-[#07080c] p-3" : "min-h-64"}>
              {full && <button type="button" className="mb-2 rounded-lg border border-[#243040] px-3 py-2 text-xs" onClick={() => setFull(false)}>Exit full screen</button>}
              <iframe title="Site preview" sandbox="allow-scripts allow-forms allow-modals" srcDoc={code || "<p style='font:14px system-ui;padding:20px;color:#8b97ab'>Describe a site, then build it.</p>"} className="h-[70dvh] w-full rounded-xl border border-[#243040] bg-white" />
            </div>
          </div>
        )}
        {tab === "canvas" && (
          <div className="flex h-full flex-col">
            <div className="mb-2 flex gap-2 overflow-auto text-xs">
              {["pen", "hi", "rect", "circle", "arrow", "text", "note"].map((id) => (
                <button key={id} type="button" className={`rounded-full border px-3 py-1 ${tool === id ? "border-[#7ee0c6] text-[#7ee0c6]" : "border-[#243040]"}`} onClick={() => setTool(id)}>
                  {id === "hi" ? "highlighter" : id === "note" ? "sticky" : id}
                </button>
              ))}
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color" />
              <input type="range" min={1} max={16} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Size" />
            </div>
            <div className="mb-2 flex flex-wrap gap-2 text-xs">
              <input value={words} onChange={(e) => setWords(e.target.value)} placeholder="Words, AI Draw, or AI Write" className="min-w-40 flex-1 rounded-lg border border-[#243040] bg-[#0b0f14] px-2 py-2" />
              <button type="button" className="rounded-lg border border-[#243040] px-2 py-2" onClick={() => void aiDraw()}>AI Draw</button>
              <button type="button" className="rounded-lg border border-[#243040] px-2 py-2" onClick={() => void aiWrite()}>AI Write</button>
              <button type="button" className="rounded-lg border border-[#243040] px-2 py-2" onClick={() => setShapes((rows) => rows.slice(0, -1))}>Undo</button>
              <button type="button" className="rounded-lg border border-[#243040] px-2 py-2" onClick={() => { bgRef.current = null; setShapes([]); }}>Clear</button>
              <button type="button" className="rounded-lg border border-[#243040] px-2 py-2" onClick={savePng}>Save PNG</button>
              <label className="rounded-lg border border-[#243040] px-2 py-2">Upload<input type="file" accept="image/*" className="hidden" onChange={(e) => onImage(e.target.files?.[0] || null)} /></label>
            </div>
            <p className="mb-2 text-[11px] text-[#8b97ab]">Blank board, or upload a screenshot. Most websites block a live embed, so a picture works better than a page address.</p>
            <canvas ref={canvasRef} className="min-h-72 w-full flex-1 touch-none rounded-xl border border-[#243040]" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          </div>
        )}
        {tab === "tasks" && (
          <div className="mx-auto max-w-3xl">
            <p className="mb-2 text-xs text-[#8b97ab]">Runs while this page is open, and catches up when you return. Background runs need the browser extension or the Nexus Agent desk.</p>
            <input value={taskName} onChange={(e) => setTaskName(e.target.value)} placeholder="Task name" className="mb-2 w-full rounded-lg border border-[#243040] bg-[#0b0f14] px-3 py-2 text-sm" />
            <textarea value={taskPrompt} onChange={(e) => setTaskPrompt(e.target.value)} placeholder="What should QAI2 V18 do?" className="mb-2 min-h-20 w-full rounded-lg border border-[#243040] bg-[#0b0f14] p-2 text-sm" />
            <div className="mb-2 flex flex-wrap gap-2 text-xs">
              <select value={taskEvery} onChange={(e) => setTaskEvery(e.target.value)} className="rounded-lg border border-[#243040] bg-[#0b0f14] px-2 py-2">
                <option value="15">Every 15 min</option>
                <option value="60">Hourly</option>
                <option value="360">Every 6 h</option>
                <option value="1440">Daily</option>
                <option value="10080">Weekly</option>
                <option value="custom">Custom</option>
              </select>
              {taskEvery === "custom" && <input type="number" min={1} value={taskCustom} onChange={(e) => setTaskCustom(Number(e.target.value) || 1)} className="w-24 rounded-lg border border-[#243040] bg-[#0b0f14] px-2 py-2" aria-label="Minutes" />}
              <select value={taskMode} onChange={(e) => setTaskMode(e.target.value === "deep" ? "deep" : "fast")} className="rounded-lg border border-[#243040] bg-[#0b0f14] px-2 py-2">
                <option value="fast">Fast</option>
                <option value="deep">Deep</option>
              </select>
              <button type="button" className="rounded-lg bg-[#7ee0c6] px-3 py-2 font-semibold text-[#07080c]" onClick={addTask}>Save task</button>
            </div>
            <div className="space-y-2">
              {tasks.length === 0 && <p className="text-sm text-[#8b97ab]">No tasks yet.</p>}
              {tasks.map((task) => (
                <article key={task.id} className="rounded-xl border border-[#243040] p-3 text-sm">
                  <div className="font-semibold">{task.name}</div>
                  <p className="text-xs text-[#8b97ab]">{everyLabel(task.every)} · {task.mode === "deep" ? "Deep" : "Fast"}{task.paused ? " · paused" : ""}</p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    <button type="button" className="rounded border border-[#243040] px-2 py-1" onClick={() => void runTask(task)}>Run now</button>
                    <button type="button" className="rounded border border-[#243040] px-2 py-1" onClick={() => setTasks((rows) => rows.map((row) => row.id === task.id ? { ...row, paused: !row.paused } : row))}>{task.paused ? "Resume" : "Pause"}</button>
                    <button type="button" className="rounded border border-[#243040] px-2 py-1" onClick={() => setTasks((rows) => rows.filter((row) => row.id !== task.id))}>Delete</button>
                  </div>
                  {task.runs[0] && (
                    <div className="mt-2 text-xs text-[#8b97ab]">
                      {task.runs[0].sroute && <SRoutePill route={task.runs[0].sroute} />}
                      <p className="mt-1 whitespace-pre-wrap">{task.runs[0].engine}: {task.runs[0].text.slice(0, 400)}</p>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
      {busy && <p className="border-t border-[#243040] px-3 py-2 text-xs text-[#7ee0c6]">{busy}</p>}
    </div>
  );
}
