import { ATTACHMENT_ACCEPT, prepareAttachment, validateAttachments, type ChatAttachment } from "@/lib/chat-attachments";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUp, ImagePlus, Mic, Settings, Square, Video, X } from "lucide-react";
import { askChamber, planClip, probeKey, readSite, workSite } from "@/lib/chamber.functions";
import { freeClip, freeImage } from "@/lib/local-studio";
import { cloudClip, cloudPicture, cloudRead } from "@/lib/studio-cloud";
import { askBackup } from "@/lib/astra-bridge";
import { visitorChat, visitorSignedIn } from "@/lib/visitor-lane";
import { pickAssist } from "@/lib/deep-assist-pick";
import { connectorById, connectorFromPhrase, CONNECTORS } from "@/lib/connectors";
import { renderMarkdown } from "@/lib/markdown";
import { scoreText, tryAnalog } from "@/lib/analog";
import { QFace, resumeQAudio, setQIdentity, setQLang, setQSpokenVoice, setQVoicePreference, speakAsQ, stopQ } from "@/components/q-face";
import { ENTITIES, sroute, type SRoute } from "@/lib/sroute";
import { splitJob, studioIntent, type TaskStep } from "@/lib/task-split";
import { ensureIdentity, formatNexusNumber, nexusHeaders, userScopeKey, type NexusIdentity } from "@/lib/nexus-identity";
import { captureFrame, sightAsked } from "@/lib/qlink/eyes";
import { listenFor as listenMic, stopListening } from "@/lib/qlink/mic";
import { connectGoogle, disconnectGoogle, forgetGoogleToken, googleClientId, googleConnected, googleSetupMessage, rememberGoogleToken, workspaceContext } from "@/lib/google-workspace";
import { InstallNexusButton } from "@/components/install-nexus";
import { answerWake, isEvolveDue, LISTEN_MS, nextEvolveAt, planWake, readEvolveCache, summaryFromPageText, wikiSummaryUrl } from "@/lib/qlink/wake";
import { SUBJECTS } from "@/lib/wakeup";
import {
  loadBank,
  addFact,
  removeFact,
  addEntry,
  removeEntry,
  clearBank,
  exportBankJson,
  localPlan,
  learnLocal,
  importReceipts,
  lookupReceipts,
  recallForQuery,
  type MemoryBank,
  type SearchHit,
} from "@/lib/memory-bank";

type Role = "user" | "assistant";
type Msg = { id: string; role: Role; content: string; meta?: string; image?: string; video?: string; lane?: "studio" | "qudit" };
type FileChip = ChatAttachment;
type RouteMode = "fast" | "deep" | "math" | "research" | "grok" | "supreme";
type Lane = "house" | "fable" | "carbon" | "argon" | "hydrogen" | "neon" | "astra";
type Session = { id: number; title: string; turns: { role: Role; text: string }[] };

const QUANTUM = "/quantum/";
const GAMES = "/game-maker/";
const BUILDER = "/game-builder/index.html";
const APP_TEST = "https://play.google.com/apps/testing/com.aistudio.quantumnexus.qxchamber";
const PREFS = "prefs";
const FACTS = "facts";
const HISTORY = "history";
const SESSIONS = "sessions";
const KEYS = "keys";
const CONNECTORS_APP = String(import.meta.env.VITE_CONNECTORS_URL || "https://nexus-connectors-nexus-1b3b.vercel.app").replace(/\/$/, "");

type SchedTask = {
  id: string;
  task: string;
  schedule: string;
  enabled?: boolean;
  deleted?: boolean;
  every?: number;
  unit?: string;
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  lastStatus?: string | null;
  lastPreview?: string | null;
};

function taskDue(task: SchedTask, now = Date.now()) {
  if (!task || task.enabled === false || task.deleted) return false;
  if (task.nextRunAt) return new Date(task.nextRunAt).getTime() <= now;
  if (task.schedule === "once") return !task.lastRunAt;
  if (!task.lastRunAt) return true;
  return now - new Date(task.lastRunAt).getTime() >= 23 * 60 * 60 * 1000;
}
const MODE_HINT: Record<RouteMode, string> = {
  fast: "",
  deep: "Think carefully. Short answer first, then the reasoning.",
  math: "Show every step, then the final answer with units.",
  research: "Give findings, what to check, and what is unverified.",
  grok: "NEXUS Agent mode on QAI2: multi-step agent answers with your josephdougherty483/qai2 model.",
  supreme: "NEXUS Supreme — full capability on QAI2 foundation (13th Chamber). Never claim to be any third-party brand. Maximum reasoning; complete the task end to end.",
};

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function NexusApp() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<FileChip[]>([]);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [selfEvolve, setSelfEvolve] = useState(true);
  const [deep, setDeep] = useState(false);
  const [assist, setAssist] = useState(false);
  // Free browser-side backup. Only used if QAI2 fails. Stored on this device only.
  const [backupOn, setBackupOn] = useState<boolean>(() => {
    try { return typeof window === "undefined" ? true : window.localStorage.getItem("nexus.backup.on") !== "0"; }
    catch { return true; }
  });
  const [lang, setLang] = useState("en-US");
  useEffect(() => {
    try { window.localStorage.setItem("nexus.backup.on", backupOn ? "1" : "0"); } catch { /* storage blocked */ }
  }, [backupOn]);
  const [busy, setBusy] = useState(false);
  const [speakOn, setSpeakOn] = useState(false);
  const [fallback, setFallback] = useState(true);
  const [voice, setVoice] = useState("");
  const [spoken, setSpoken] = useState<"joseph" | "fast">("joseph");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [facts, setFacts] = useState<string[]>([]);
  const [mode, setMode] = useState<RouteMode>("fast");
  const [route, setRoute] = useState<SRoute>(() => sroute("QAI2 v21 Nexus"));
  const [menu, setMenu] = useState(false);
  const [studioBusy, setStudioBusy] = useState(false);
  const studioRunning = useRef(false);
  const [plan, setPlan] = useState<TaskStep[] | null>(null);
  const [settings, setSettings] = useState(false);
  const [toast, setToast] = useState("");
  const [face, setFace] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const [wakeLeft, setWakeLeft] = useState(0);
  const [faceStatus, setFaceStatus] = useState("Q-Link · hear, route, speak");
  const [faceLog, setFaceLog] = useState("Idle.");
  const [archive, setArchive] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [bank, setBank] = useState<MemoryBank | null>(null);
  const [memDraft, setMemDraft] = useState("");
  const [vectorQuery, setVectorQuery] = useState("");
  const [vectorHits, setVectorHits] = useState<SearchHit[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [siteOpen, setSiteOpen] = useState(false);
  const [siteUrl, setSiteUrl] = useState("");
  const [siteTask, setSiteTask] = useState("");
  const [siteSteps, setSiteSteps] = useState<string[]>([]);
  const [siteAnswer, setSiteAnswer] = useState("");
  const [siteHtml, setSiteHtml] = useState("");
  const [siteBusy, setSiteBusy] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [focusId, setFocusId] = useState("gdrive");
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [keyDraft, setKeyDraft] = useState("");
  const [extraDraft, setExtraDraft] = useState("");
  const [connectNote, setConnectNote] = useState("");
  const [connectBusy, setConnectBusy] = useState(false);
  const [schedulesOpen, setSchedulesOpen] = useState(false);
  const [linkedAccounts, setLinkedAccounts] = useState<{ id: string; name: string; extra: string; hasKey: boolean }[]>([]);
  const [googleOn, setGoogleOn] = useState(false);
  const [schedules, setSchedules] = useState<SchedTask[]>([]);
  const [schedTask, setSchedTask] = useState("");
  const [schedKind, setSchedKind] = useState<"once" | "interval" | "hourly" | "daily" | "weekly" | "monthly">("interval");
  const [schedEveryN, setSchedEveryN] = useState(2);
  const [schedUnit, setSchedUnit] = useState<"minutes" | "hours">("hours");
  const [schedOnce, setSchedOnce] = useState("");
  const [schedClock, setSchedClock] = useState("14:00");
  const [schedDays, setSchedDays] = useState<number[]>([1]);
  const [schedMonthDay, setSchedMonthDay] = useState(1);
  const [schedEdit, setSchedEdit] = useState<string | null>(null);
  const [schedNote, setSchedNote] = useState("");
  const [schedBusy, setSchedBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const liveRef = useRef<Session | null>(null);
  const identityRef = useRef<NexusIdentity | null>(null);
  const langRef = useRef("en-US");
  const selfEvolveRef = useRef(true);
  langRef.current = lang;
  selfEvolveRef.current = selfEvolve;

  function currentId() {
    if (!identityRef.current) {
      identityRef.current = ensureIdentity();
      setQIdentity(() => identityRef.current);
    }
    return identityRef.current;
  }

  function scoped(name: string) {
    return userScopeKey(currentId().code, name);
  }

  useEffect(() => {
    void fetch("/api/chat?op=warmup").catch(() => undefined);
  }, []);

  useEffect(() => {
    const p = load(scoped(PREFS), { speak: false, fallback: true, voice: "", spoken: "joseph" as "joseph" | "fast", lang: "en-US", assist: false, selfEvolve: true, mode: "fast" as RouteMode });
    setSelfEvolve(p.selfEvolve !== false);
    setSpeakOn(!!p.speak);
    setFallback(p.fallback !== false);
    setVoice(p.voice || "");
    setSpoken(p.spoken === "fast" ? "fast" : "joseph");
    setLang(p.lang || "en-US");
    setAssist(!!p.assist);
    setMode(p.mode || "fast");
    const b = loadBank(currentId().code);
    setBank(b);
    setFacts(b.facts);
    const hist = load(scoped(HISTORY), [] as Msg[]);
    if (hist.length) setMessages(hist.slice(-30));
    setSessions(load(scoped(SESSIONS), [] as Session[]));
    const bag = load(scoped(KEYS), {} as Record<string, { key?: string; extra?: string }>);
    setSavedIds(Object.keys(bag).filter((id) => (bag[id]?.key || "").length >= 8 || (id === "ollama" && !!bag[id]?.extra)));
    const q = new URLSearchParams(window.location.search);
    const studio = q.get("studio");
    const prompt = (q.get("prompt") || "").trim();
    const lane = q.get("lane");
    if (prompt && (studio === "image" || studio === "video")) {
      if (studio === "video") void clip(prompt);
      else void draw(prompt);
    } else if (lane === "hydrogen" || lane === "carbon" || lane === "neon" || lane === "argon") {
      void runTurn(q.get("q") || "Say what you can do in one line.", [], { lane, label: lane });
    }
  // Read query parameters once at mount; the Studio helpers are intentionally
  // recreated with the component and are not state dependencies.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    localStorage.setItem(scoped(PREFS), JSON.stringify({ speak: speakOn, fallback, voice, spoken, assist, mode, selfEvolve, lang }));
  }, [speakOn, fallback, voice, spoken, assist, mode, selfEvolve, lang]);

  useEffect(() => {
    setQVoicePreference(voice);
    setQSpokenVoice(spoken);
    const match = voices.find((item) => item.name === voice);
    if (match?.lang) setLang(match.lang);
  }, [voice, spoken, voices]);

  useEffect(() => {
    setQLang(lang);
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    // Prefer listing male voices first in settings
    const fill = () => {
      const list = window.speechSynthesis?.getVoices?.() || [];
      const scored = [...list].sort((a, b) => {
        const am = /male|guy|daniel|david|mark|alex|fred|george|brian|andrew/i.test(a.name) ? 0 : /female|samantha|zira|aria|jenny/i.test(a.name) ? 2 : 1;
        const bm = /male|guy|daniel|david|mark|alex|fred|george|brian|andrew/i.test(b.name) ? 0 : /female|samantha|zira|aria|jenny/i.test(b.name) ? 2 : 1;
        return am - bm || a.name.localeCompare(b.name);
      });
      setVoices(scored);
    };
    fill();
    window.speechSynthesis?.addEventListener?.("voiceschanged", fill);
    return () => window.speechSynthesis?.removeEventListener?.("voiceschanged", fill);
  }, []);
  useEffect(() => {
    localStorage.setItem(scoped(FACTS), JSON.stringify(facts.slice(-50)));
  }, [facts]);
  useEffect(() => {
    localStorage.setItem(scoped(HISTORY), JSON.stringify(messages.filter(m=>m.lane !== "qudit").slice(-30).map(({ image, video, ...m }) => m)));
  }, [messages]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  useEffect(() => {
    const id = currentId();
    setQIdentity(() => identityRef.current);
    let timer = 0;
    let tick = 0;
    let alive = true;
    let running = false;
    const nextKey = () => userScopeKey(id.code, "wake.next");

    function arm(when: number) {
      localStorage.setItem(nextKey(), String(when));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void rise(), Math.max(1000, when - Date.now()));
    }

    async function rise() {
      if (!alive || running) return;
      if (!selfEvolveRef.current) {
        arm(nextEvolveAt(Date.now(), id.code));
        return;
      }
      running = true;
      const idNow = currentId();
      setFace(true);
      setFaceStatus("Q is reading");
      let entries = readEvolveCache(localStorage.getItem(userScopeKey(idNow.code, "evolve")));
      try {
        const res = await fetch("/api/evolve", { headers: nexusHeaders(idNow) });
        if (res.ok) {
          const data = (await res.json()) as { entries?: typeof entries };
          if (Array.isArray(data.entries) && data.entries.length) entries = data.entries as typeof entries;
        }
      } catch {
        /* local evolve cache */
      }
      const ask = async (prompt: string) => {
        const out = await askChamber({
          data: {
            messages: [{ role: "user", content: prompt }],
            lane: "house",
            fallback: false,
            mode: "fast",
            qlink: false,
            nexusCode: idNow.code,
            nexusSecret: idNow.secret,
          },
        });
        if (!out.ok) throw new Error(out.error);
        return out.text;
      };
      let planned: { subject: string; summary: string; question: string };
      try {
        planned = await planWake({
          entries,
          catalog: SUBJECTS,
          ask,
          readSummary: async (subject) => {
            const page = await readSite({ data: { url: wikiSummaryUrl(subject) } });
            return page.ok ? summaryFromPageText(page.text || "") : subject;
          },
        });
      } catch {
        running = false;
        arm(nextEvolveAt(Date.now(), id.code));
        return;
      }
      const { subject, summary, question } = planned;
      setFaceStatus("Asking out loud");
      setFaceLog(`${subject}\nListening for five minutes.`);
      setMessages((m) => [...m, { id: uid(), role: "assistant", content: question, meta: "QAI2 v21 · evolve" }]);
      setRoute(sroute(subject + " " + summary));
      await speakAsQ(question);
      if (!alive) return;
      const deadline = Date.now() + LISTEN_MS;
      window.clearInterval(tick);
      tick = window.setInterval(() => {
        setWakeLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      }, 1000);
      setWakeLeft(Math.ceil(LISTEN_MS / 1000));
      const heard = await new Promise<string>((resolve) => {
        listenMic({
          lang: langRef.current || "en-US",
          ms: LISTEN_MS,
          onHeard: (text) => resolve(text),
          onDone: () => resolve(""),
          onStatus: (text) => setFaceStatus(text),
        });
      });
      window.clearInterval(tick);
      setWakeLeft(0);
      setListening(false);
      const reply = await answerWake({ subject, question, heard, summary, ask });
      if (!alive || !selfEvolveRef.current || currentId().code !== idNow.code) {
        running = false;
        if (alive) arm(nextEvolveAt(Date.now(), id.code));
        return;
      }
      const entry = { id: uid(), subject, summary: summary.slice(0, 500), question, heard, reply, ts: Date.now() };
      const nextEntries = [entry, ...entries].slice(0, 80);
      localStorage.setItem(userScopeKey(idNow.code, "evolve"), JSON.stringify(nextEntries));
      void fetch("/api/evolve", {
        method: "POST",
        headers: nexusHeaders(idNow),
        body: JSON.stringify({ evolve: entry }),
      }).catch(() => undefined);
      setBank((b) =>
        addEntry(b || loadBank(idNow.code), {
          title: `Evolved: ${subject}`,
          body: `Study excerpt (unverified): ${summary.slice(0, 500)}\nSource: ${wikiSummaryUrl(subject)}\nQuestion: ${question}`,
          kind: "convo",
        }),
      );
      setMessages((m) => [
        ...m,
        ...(heard ? [{ id: uid(), role: "user" as const, content: heard }] : []),
        { id: uid(), role: "assistant" as const, content: reply, meta: "QAI2 v21 · evolve" },
      ]);
      setFaceStatus("Saved the study note");
      await speakAsQ(reply);
      running = false;
      arm(nextEvolveAt(Date.now(), idNow.code));
    }

    function check() {
      if (document.visibilityState === "hidden") return;
      const next = Number(localStorage.getItem(nextKey()) || 0);
      if (isEvolveDue(Date.now(), next || null)) void rise();
      else arm(next);
    }
    const onVis = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVis);
    const boot = window.setTimeout(check, 1500);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.clearTimeout(boot);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVis);
      stopListening();
    };
  }, []);


  function savedConnectors() {
    const bag = load(scoped(KEYS), {} as Record<string, { key?: string; extra?: string }>);
    const local = Object.entries(bag).flatMap(([id, value]) => {
      const item = connectorById(id);
      if (!item) return [];
      const extra = String(value?.extra || "").trim();
      const hasKey = Boolean(String(value?.key || "").trim());
      if (!extra && !hasKey) return [];
      return [{ id, name: item.name, extra, hasKey }];
    });
    const seen = new Set(local.map((row) => row.id));
    return [...local, ...linkedAccounts.filter((row) => !seen.has(row.id))];
  }

  useEffect(() => {
    const key = scoped("nexus.linked.v1");
    setLinkedAccounts(load(key, [] as { id: string; name: string; extra: string; hasKey: boolean }[]));
    setGoogleOn(googleConnected());
    function onMessage(event: MessageEvent) {
      const data = event.data as { type?: string; token?: string; disconnected?: boolean; connectors?: { id?: string; name?: string; extra?: string; connected?: boolean }[] };
      if (data?.type === "nexus-google" && event.origin === new URL(CONNECTORS_APP).origin) {
        if (typeof data.token === "string") rememberGoogleToken(data.token);
        if (data.disconnected) forgetGoogleToken();
        setGoogleOn(googleConnected());
        return;
      }
      if (!data || data.type !== "nexus-connectors" || !Array.isArray(data.connectors)) return;
      if (event.origin !== new URL(CONNECTORS_APP).origin) return;
      const rows = data.connectors.flatMap((row) => {
        const id = String(row?.id || "").trim();
        const name = String(row?.name || id).trim();
        if (!id || !name) return [];
        return [{ id, name, extra: String(row.extra || "").slice(0, 240), hasKey: Boolean(row.connected) }];
      });
      setLinkedAccounts(rows);
      localStorage.setItem(key, JSON.stringify(rows));
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  async function loadSchedules() {
    const res = await fetch("/api/tasks?op=list");
    const data = (await res.json()) as { ok?: boolean; tasks?: SchedTask[]; error?: string };
    if (!res.ok || data.ok === false) throw new Error(data.error || "Schedules did not load");
    setSchedules(data.tasks || []);
    return data.tasks || [];
  }

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const res = await fetch("/api/tasks?op=list");
        const data = (await res.json()) as { tasks?: SchedTask[] };
        const due = (data.tasks || []).filter((task) => taskDue(task)).slice(0, 3);
        for (const task of due) {
          if (stop) return;
          await fetch("/api/tasks?op=run", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ op: "run", id: task.id }),
          });
        }
        if (!stop && schedulesOpen) {
          const fresh = await fetch("/api/tasks?op=list");
          const again = (await fresh.json()) as { tasks?: SchedTask[] };
          setSchedules(again.tasks || []);
        }
      } catch {
        /* schedules stay quiet when the browser is offline */
      }
    }
    const first = window.setTimeout(() => void tick(), 15000);
    const iv = window.setInterval(() => void tick(), 60000);
    return () => {
      stop = true;
      window.clearTimeout(first);
      window.clearInterval(iv);
    };
  }, [schedulesOpen]);

  function ping(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(""), 3200);
  }

  useEffect(() => {
    const notify = () => ping("Joseph voice unavailable. Your text reply is still here.");
    window.addEventListener("nexus:joseph-unavailable", notify);
    return () => window.removeEventListener("nexus:joseph-unavailable", notify);
  }, []);

  function rememberTurn(role: Role, content: string) {
    const live = liveRef.current || {
      id: Date.now(),
      title: "session · " + new Date().toLocaleString(),
      turns: [],
    };
    live.turns.push({ role, text: content.slice(0, 4000) });
    liveRef.current = live;
    const next = [...sessions.filter((s) => s.id !== live.id), live].slice(-40);
    setSessions(next);
    localStorage.setItem(scoped(SESSIONS), JSON.stringify(next));
  }

  function speak(value: string) {
    if (!speakOn || !value) return;
    void speakAsQ(value);
  }

  function memoryCommand(q: string): string | null {
    const m = q.trim().match(/^(?:please\s+)?remember(?:\s+that)?\s+(.+)$/i);
    if (m?.[1]) {
      const line = m[1].trim();
      setFacts((f) => [...f, line].slice(-100));
      setBank((b) => addFact(b || loadBank(), line));
      return `Saved to your memory bank: **${line}**`;
    }
    if (/what do you (?:remember|know) about me/i.test(q)) {
      const b = bank || loadBank();
      return b.facts.length
        ? `Nexus number **${b.nexusNumber}**\n\n` + b.facts.map((f) => "- " + f).join("\n")
        : 'I don\'t have anything saved yet. Open Memory bank in the menu, or say "remember that …".';
    }
    if (/^(?:please\s+)?(?:forget everything|clear (?:my )?memory)\s*[.!]?$/i.test(q.trim())) {
      setFacts([]);
      setBank((b) => clearBank(b || loadBank()));
      return "Done. I cleared your memory bank.";
    }
    return null;
  }

  function pickLane(opts?: { lane?: Lane; deep?: boolean; mode?: RouteMode }): Lane {
    if (opts?.lane) return opts.lane;
    // Everyday chat is QAI v21 (house). Deep Assist auto-picks the right secondary model.
    // NEXUS Supreme maps to foundation supreme path.
    if (opts?.mode === "supreme") return "house"; // foundation QAI — never Astra
    if (assist) return "fable";
    if (opts?.deep || deep) return "argon";
    return "house";
  }

  async function onFiles(list: FileList | null) {
    if (!list?.length || uploadBusy) return;
    setUploadBusy(true);
    try {
      let next = [...files];
      for (const file of Array.from(list)) {
        try {
          const attachment = await prepareAttachment(file);
          next = validateAttachments([...next, attachment]);
        } catch (e) { ping(e instanceof Error ? e.message : `Could not read ${file.name}`); }
      }
      setFiles(next);
    } finally {
      setUploadBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function runSite(kind: "read" | "do" | "build") {
    if (siteBusy) return;
    setSiteBusy(true);
    setSiteAnswer("");
    setSiteHtml("");
    try {
      if (kind === "read") {
        const page = await readSite({ data: { url: siteUrl } });
        if (!page.ok) {
          setSiteSteps([page.error]);
          return;
        }
        setSiteSteps([`Opened ${page.title || page.url}`, `${page.text.length} characters of public text`]);
        setSiteAnswer(page.text.slice(0, 4000));
        return;
      }
      const out = await workSite({
        data: {
          url: siteUrl,
          task: siteTask,
          mode: kind === "build" ? "build" : "do",
          deep: true,
          lane: kind === "build" ? "fable" : "house",
        },
      });
      setSiteSteps(out.ok ? out.steps : out.steps || [out.error]);
      if (!out.ok) {
        setSiteAnswer(out.error);
        return;
      }
      setSiteAnswer(out.answer);
      setSiteHtml(out.html || "");
    } catch (e) {
      setSiteSteps([e instanceof Error ? e.message : "Site agent is busy"]);
    } finally {
      setSiteBusy(false);
    }
  }

  async function runTurn(raw: string, attached: FileChip[] = [], opts?: { deep?: boolean; lane?: Lane; extra?: string; label?: string; mode?: RouteMode }) {
    const q = raw.trim();
    if (speakOn || face) resumeQAudio();
    if (!attached.length && /^\/record(?:\s|$)/i.test(q)) {
      if (busy || uploadBusy) return;
      const job = q.slice(7).trim().toLowerCase();
      const valid = /^d[a-z0-9]{19}$/.test(job);
      const records = valid ? lookupReceipts(loadBank(currentId().code),job) : [];
      const content = records.join("\n\n") || (valid ? "No matching imported record." : "Use /record followed by an IBM job ID.");
      setText("");
      setMessages(rows=>[...rows,{id:uid(),role:"user",content:q,lane:"qudit"},
        {id:uid(),role:"assistant",content,meta:"Local archive · not a new run",lane:"qudit"}]);
      return;
    }
    if (!attached.length && /^\/qudit(?:\s|$)/i.test(q)) {
      if (busy || uploadBusy) return;
      setBusy(true);
      setText("");
      try {
        const { quditCommand } = await import("@/lib/qudit-command.ts");
        const result = quditCommand(q);
        setMessages(rows => [...rows, { id:uid(), role:"user",content:q,lane:"qudit" },
          { id:uid(),role:"assistant",content:result.content,meta:"Qudit Lab · local simulation",lane:"qudit" }]);
        if (face) void speakAsQ(result.summary);
        else speak(result.summary);
      } catch {
        setText(q);
        ping("Could not load Qudit Lab. Please try again.");
      } finally {
        setBusy(false);
      }
      return;
    }
    const intent = studioIntent(q);
    if (intent && !attached.length) {
      setText("");
      if (intent.kind === "video") void clip(intent.prompt || q);
      else void draw(intent.prompt || q);
      return;
    }
    const wanted = !attached.length ? connectorFromPhrase(q) : null;
    if (wanted) {
      setFocusId(wanted.id);
      setKeyDraft("");
      setExtraDraft("");
      setConnectNote(`Paste your own ${wanted.name} key. Nexus does not ship one.`);
      setConnectOpen(true);
      setMenu(false);
      setMessages((m) => [
        ...m,
        { id: uid(), role: "user", content: q },
        { id: uid(), role: "assistant", content: `Opening ${wanted.name}. Sign in there, then paste your key here.`, meta: "QAI2 v21 · connector" },
      ]);
      return;
    }
    if (!q && !attached.length) return;
    if (busy || uploadBusy) return;
    const lane = pickLane({ ...opts, mode: opts?.mode || mode });
    const display = [attached.map((f) => `[${f.name}]`).join(" "), q].filter(Boolean).join("\n");
    const userMsg: Msg = { id: uid(), role: "user", content: display };
    setMessages((m) => [...m, userMsg]);
    rememberTurn("user", display);
    setText("");
    const sr = sroute(q || attached.map((f) => f.name).join(" "));
    setRoute(sr);

    const mem = !attached.length ? memoryCommand(q) : null;
    if (mem) {
      const reply: Msg = { id: uid(), role: "assistant", content: mem, meta: "QAI2 v21 · memory" };
      setMessages((m) => [...m, reply]);
      rememberTurn("assistant", mem);
      speak(mem);
      return;
    }
    const analog = !attached.length ? tryAnalog(q) : null;
    if (analog) {
      const gate = scoreText(q, analog);
      const meta = `QAI2 v21 · S-Route ${sr.winner} · SCORE ${gate.gate} · local analog`;
      const reply: Msg = { id: uid(), role: "assistant", content: "```\n" + analog + "\n```", meta };
      setMessages((m) => [...m, reply]);
      rememberTurn("assistant", analog);
      return;
    }

    if (sightAsked(q) && !cameraOn && !attached.length) {
      const reply: Msg = { id: uid(), role: "assistant", content: "Turn the camera on so Q can look. Frames are never stored.", meta: "QAI2 v21 · camera" };
      setMessages((m) => [...m, reply]);
      return;
    }
    const frames: FileChip[] = [];
    if (cameraOn && sightAsked(q) && camVideoRef.current) {
      const shot = captureFrame(camVideoRef.current);
      if (shot) frames.push({ name: "frame.jpg", mimeType: "image/jpeg", dataUrl: shot });
    }
    const packet = [...frames, ...attached];

    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    const bNow = bank || loadBank();
    const plan = localPlan(bNow, q, selfEvolve);
    const memCtx = lane === "house" && !packet.length ? plan.hint + "\n" + plan.context : "";
    const seen = frames.length ? "" : await workspaceContext(q).catch(() => "");
    const hint = [MODE_HINT[mode], opts?.extra || "", memCtx, seen, frames.length ? "One camera frame is attached for this turn only. It is not stored. Describe only what is visible." : ""].filter(Boolean).join("\n");
    const history = [...messages, userMsg]
      .filter((m) => !m.lane && !m.meta?.startsWith("Studio ·") && (m.role === "user" || m.role === "assistant"))
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));
    if (attached.length) history[history.length - 1] = { role: "user", content: q || "Analyze the attached files and photos. Summarize their contents and key findings." };
    const pick = pickAssist(q || attached.map((f) => f.name).join(" "), { hasImage: attached.some((f) => Boolean(f.dataUrl)) });
    const deepLane = lane !== "house" && lane !== "astra";
    try {
      if (!frames.length && attached.some((f) => f.dataUrl) && visitorSignedIn() && !studioIntent(q)) {
        const first = attached.find((f) => f.dataUrl);
        const read = first?.dataUrl ? await cloudRead(first.dataUrl, first.mimeType) : null;
        if (read && read.length > 12) {
          setFiles([]);
          const gate = scoreText(q || first?.name || "", read);
          const reply: Msg = { id: uid(), role: "assistant", content: read, meta: `QAI2 v21 · Chamber Vision · SCORE ${gate.gate}` };
          setMessages((m) => [...m, reply]);
          rememberTurn("assistant", read);
          return;
        }
      }
      if (!frames.length && deepLane && visitorSignedIn()) {
        try {
          const text = await visitorChat(
            [{ role: "system", content: "You are NEXUS for 13th Chamber LLC. Be direct and complete." }, ...history],
            pick.models,
          );
          const b = { text };
          if (ac.signal.aborted) throw new DOMException("Stopped", "AbortError");
          setFiles([]);
          const gate = scoreText(q, b.text);
          const reply: Msg = { id: uid(), role: "assistant", content: b.text, meta: `QAI2 v21 · ${pick.label} · SCORE ${gate.gate}` };
          setMessages((m) => [...m, reply]);
          rememberTurn("assistant", b.text);
          if (face) speakAsQ(b.text);
          else speak(b.text);
          return;
        } catch (cloudError) {
          if (ac.signal.aborted || (cloudError instanceof DOMException && cloudError.name === "AbortError")) throw cloudError;
        }
      }
      const idNow = currentId();
      const out = await askChamber({
        data: {
          messages: history,
          lane,
          fallback,
          mode: (opts?.mode || mode) === "grok" ? "grok" : lane === "house" ? "fast" : (opts?.mode || mode) === "math" ? "math" : (opts?.mode || mode) === "research" ? "research" : lane === "fable" ? "task" : "deep",
          routeHint: `${sr.qlink} ${sr.winner} p=${sr.pWin.toFixed(3)} QAS=${sr.qas.toFixed(3)} R18=${sr.r18.toFixed(3)} Q-Token ${sr.tokens}`,
          extra: hint,
          attachments: packet,
          connectors: savedConnectors(),
          nexusCode: idNow.code,
          nexusSecret: idNow.secret,
        },
      });
      if (ac.signal.aborted) throw new DOMException("Stopped", "AbortError");
      if (!out.ok) throw new Error(out.error);
      setFiles([]);
      const gate = scoreText(q, out.text);
      const eng = (out as { engine?: string }).engine || "";
      const engLabel =
        eng === "astra-6.2" || eng === "qai2-deep"
          ? "NEXUS Supreme"
          : eng === "grok-bot-qai2"
            ? "NEXUS Agent · QAI2"
            : eng === "puter-argon" || eng === "puter-fable" || eng === "puter-genesis" || eng === "chamber-carbon" || eng === "astra-mcp"
              ? "Deep Assist"
              : eng === "gemini-fallback" || eng === "gemini-vision"
                ? "Deep Assist"
                : eng === "colab-backup"
                  ? "Colab backup"
                  : "QAI2 house";
      const qlink = Boolean((out as { qlink?: boolean }).qlink);
      if (qlink) setBank((b) => addFact(b || loadBank(currentId().code), "Q-Link consulted."));
      const meta = qlink
        ? "QAI2 v21 · Q-Link consulted"
        : [eng === "gemini-fallback" ? "Text backup" : eng === "gemini-vision" ? "Vision" : engLabel,
          out.note === "Checked by QLang" ? out.note : "", "S-Route " + sr.winner, "Q-Token " + sr.tokens,
          "SCORE " + gate.gate, opts?.label].filter(Boolean).join(" · ");
      const reply: Msg = { id: uid(), role: "assistant", content: out.text, meta };
      setMessages((m) => [...m, reply]);
      rememberTurn("assistant", out.text);
      // User-controlled, browser-local episodic learning, never training on uploads.
      if (selfEvolve && !packet.length && eng === "qai2-v21" && idNow.code === currentId().code) {
        try {
          setBank(learnLocal(loadBank(idNow.code),q,out.text,plan,out.evidenceOK !== false));
        } catch { ping("Reply received, but local memory is full. Clear old memory entries to keep learning."); }
      }
      if (face) speakAsQ(out.text);
      else speak(out.text);
    } catch (e) {
      const stopped = e instanceof DOMException && e.name === "AbortError";
      // House chat stays on QAI2. Chamber Cloud sign-in opens only from Deep Assist,
      // and only after our own prompt. A visitor who is already signed in can still
      // use the backup when QAI2 itself fails.
      if (!stopped && backupOn && fallback) {
        try {
          const pick = pickAssist(q, { hasImage: attached.some((f) => Boolean(f.dataUrl)) });
          const b = await askBackup(
            [{ role: "system", content: "You are NEXUS for 13th Chamber LLC. Be direct and complete." }, ...history],
            { signal: ac.signal, models: pick.models },
          );
          const reply: Msg = { id: uid(), role: "assistant", content: b.text, meta: `NEXUS Supreme · ${pick.label} · Backup · QAI2 was unavailable` };
          setMessages((m) => [...m, reply]);
          rememberTurn("assistant", b.text);
          if (face) speakAsQ(b.text);
          else speak(b.text);
          return;
        } catch (be) {
          const bm = be instanceof Error ? be.message : "Backup did not answer.";
          setMessages((m) => [...m, { id: uid(), role: "assistant", content: bm, meta: "NEXUS Supreme · Backup" }]);
          return;
        }
      }
      const rawMsg = stopped ? "Stopped." : e instanceof Error ? e.message : "Chamber engine is busy";
      const msg = /failed to fetch|network|abort|\b40[123]\b/i.test(rawMsg)
        ? "QAI is still here. That turn did not leave the app. Try again."
        : rawMsg;
      setMessages((m) => [...m, { id: uid(), role: "assistant", content: msg, meta: "QAI2 v21" }]);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  function onSend() {
    if (uploadBusy) return;
    if (busy && abortRef.current) {
      abortRef.current.abort();
      return;
    }
    void runTurn(text, files);
  }

  /** Image lane. Chat intent calls this. There is no create button. */
  async function draw(promptRaw: string) {
    const prompt = (promptRaw || text || "").trim();
    if (!prompt) return;
    if (studioRunning.current) return;
    studioRunning.current = true;
    setMenu(false);
    setStudioBusy(true);
    setMessages((m) => [
      ...m,
      { id: uid(), role: "user", lane: "studio", content: `Picture: ${prompt}` },
    ]);
    try {
      const cloud = await cloudPicture(prompt);
      const url = cloud || (await freeImage(prompt));
      const reply: Msg = {
        id: uid(),
        lane: "studio",
        role: "assistant",
        content: `Drawn from: ${prompt}`,
        meta: cloud ? "Studio · picture" : "Studio · picture · on this device",
        image: url,
      };
      setMessages((m) => [...m, reply]);
    } catch (e) {
      const msg = studioMessage(e);
      setMessages((m) => [...m, { id: uid(), role: "assistant", content: msg, lane: "studio", meta: "Studio · image" }]);
      ping(msg);
    } finally {
      setStudioBusy(false);
      studioRunning.current = false;
    }
  }

  function studioMessage(error: unknown) {
    const message = error instanceof Error ? error.message : "";
    if (/failed to fetch|network|abort|\b40[123]\b/i.test(message) || !message) {
      return "Picture or clip stayed on this device and did not finish. Chat is unchanged.";
    }
    return message;
  }

  /** Video-only lane; never invokes QAI or text fallback. */
  async function clip(promptRaw: string) {
    const prompt = (promptRaw || text || "").trim();
    if (!prompt) return;
    if (studioRunning.current) return;
    studioRunning.current = true;
    setMenu(false);
    setStudioBusy(true);
    setMessages((m) => [...m, { id: uid(), role: "user", lane: "studio", content: `Clip: ${prompt}` }]);
    try {
      const cloud = await cloudClip(prompt);
      let script = prompt;
      if (!cloud) {
        try {
          const board = await planClip({ data: { prompt } });
          if (board.ok && board.text) script = board.text;
        } catch {
          /* local renderer still runs */
        }
      }
      const url = cloud || (await freeClip(script));
      setMessages((m) => [...m, {
        id: uid(), role: "assistant", lane: "studio", content: `Clip from: ${prompt}`,
        meta: `Studio · clip · ${url.startsWith("data:video/mp4") ? "mp4" : "webm"}`, video: url,
      }]);
    } catch (e) {
      const msg = studioMessage(e);
      setMessages((m) => [...m, { id: uid(), role: "assistant", lane: "studio", content: msg, meta: "Studio · video" }]);
      ping(msg);
    } finally {
      setStudioBusy(false);
      studioRunning.current = false;
    }
  }

  async function startCamera() {
    setCameraError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      camStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      camStreamRef.current = stream;
      setCameraOn(true);
      // attach after paint
      requestAnimationFrame(() => {
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = stream;
          void camVideoRef.current.play().catch(() => {});
        }
      });
      setFaceStatus("Camera on — Q can see you");
    } catch {
      setCameraOn(false);
      setCameraError("Camera blocked — allow camera for this site");
      setFaceStatus("Camera blocked — allow camera, then try again");
    }
  }

  function stopCamera() {
    camStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    camStreamRef.current = null;
    if (camVideoRef.current) camVideoRef.current.srcObject = null;
    setCameraOn(false);
  }

  async function faceAsk(heard: string) {
    const frames: FileChip[] = [];
    if (cameraOn && camVideoRef.current) {
      const shot = captureFrame(camVideoRef.current);
      if (shot) frames.push({ name: "frame.jpg", mimeType: "image/jpeg", dataUrl: shot });
    }
    const sr = sroute(heard);
    setRoute(sr);
    const idNow = currentId();
    const notes = frames.length ? "" : await workspaceContext(heard).catch(() => "");
    const voicePlan = localPlan(loadBank(idNow.code),heard,selfEvolveRef.current);
    const allowLearning = !frames.length && selfEvolveRef.current;
    const out = await askChamber({
      data: {
        messages: [{ role: "user", content: heard }],
        lane: "house",
        mode: "fast",
        fallback,
        routeHint: sr.winner,
        extra: [
          "You are speaking face to face as Q. Keep the spoken answer under 90 words unless asked for detail.",
          frames.length ? "" : voicePlan.context,
          frames.length ? "One camera frame is attached for this turn only. It is not stored. Describe only what is visible." : "",
          notes,
        ].filter(Boolean).join("\n"),
        attachments: frames,
        connectors: savedConnectors(),
        nexusCode: idNow.code,
        nexusSecret: idNow.secret,
      },
    });
    const said = out.ok ? out.text : "I am here. Ask again in a moment.";
    const meta = out.ok && out.qlink ? "QAI2 v21 · Q-Link consulted" :
      [out.ok ? out.engine === "qai2-v21" ? "QAI2" : out.engine === "gemini-vision" ? "Vision" : "Backup" : "Unavailable",
        "S-Route " + sr.winner].join(" · ");
    if (allowLearning && selfEvolveRef.current && currentId().code===idNow.code && out.ok && out.engine==="qai2-v21") {
      try {
        setBank(learnLocal(loadBank(idNow.code), heard, out.text, voicePlan, out.evidenceOK === true));
      } catch { ping("Your voice reply could not be saved locally."); }
    }
    if (out.ok && out.qlink) setBank((b) => addFact(b || loadBank(idNow.code), "Q-Link consulted."));
    setFaceLog(`${sr.winner}\n${said}`);
    setFaceStatus("Speaking");
    await speakAsQ(said);
    setMessages((m) => [...m, { id: uid(), role: "user", content: heard }, { id: uid(), role: "assistant", content: said, meta }]);
  }

  function listen(into: "composer" | "face") {
    resumeQAudio();
    setListening(true);
    if (into === "face") setFaceStatus("Listening… speak now");
    listenMic({
      lang: langRef.current || "en-US",
      ms: into === "face" ? 20000 : 15000,
      onStatus: (text) => {
        if (into === "face") setFaceStatus(text);
        else ping(text);
      },
      onHeard: (heard) => {
        setListening(false);
        if (into === "composer") {
          setText(heard);
          void runTurn(heard, files);
          return;
        }
        setFaceStatus("Heard: " + heard);
        void faceAsk(heard);
      },
      onDone: () => setListening(false),
    });
  }



  function personCode() {
    const shown = formatNexusNumber(currentId().code);
    const b = bank || loadBank(currentId().code);
    if (!bank) setBank(b);
    navigator.clipboard?.writeText(shown).catch(() => {});
    ping(`Your Nexus number is ${shown}`);
  }

  const bars = useMemo(() => ENTITIES.map((e) => ({ e, p: route.probs[e] })).sort((a, b) => b.p - a.p), [route]);
  const canSend = text.trim().length > 0 || files.length > 0;

  return (
    <div className="flex h-dvh flex-col bg-bg text-fg">
      <header className="z-20 flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line/70 bg-bg/80 px-3 py-1.5 backdrop-blur">
        <div className="font-display text-base font-extrabold tracking-[0.18em]">
          NEX<span className="text-accent">US</span>
        </div>
        <div className="flex items-center gap-1">
          <a className="rounded-full px-2.5 py-2 text-[13px] text-muted hover:bg-white/5 hover:text-accent" href={BUILDER}>
            Unity builder
          </a>
          <a className="rounded-full px-2.5 py-2 text-[13px] text-muted hover:bg-white/5 hover:text-accent" href={GAMES} target="_blank" rel="noreferrer">
            Game Maker
          </a>
          <a className="rounded-full px-2.5 py-2 text-[13px] text-muted hover:bg-white/5 hover:text-accent" href={QUANTUM} target="_blank" rel="noreferrer">
            Quantum
          </a>
          <a className="rounded-full px-2.5 py-2 text-[13px] text-muted hover:bg-white/5 hover:text-accent" href="/download">
            Download
          </a>
          <InstallNexusButton className="rounded-full px-2.5 py-2 text-[13px] font-semibold text-accent hover:bg-white/5" />
          <span className="hidden rounded-full border border-line px-2.5 py-1 font-mono text-[10px] tracking-wide text-muted sm:inline">
            v21 · {route.winner} · QT {route.tokens}
          </span>
          <button type="button" className="grid size-11 place-items-center rounded-full text-muted hover:bg-white/5 hover:text-fg" aria-label="Settings" onClick={() => setSettings(true)}>
            <Settings className="size-5" />
          </button>
        </div>
      </header>

      <div className="relative z-40 px-3 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="rounded-lg border border-line px-3 py-2 text-[12px] font-bold" onClick={() => { if (text.trim()) void runTurn(text, [], { lane: "house", label: "Q", mode: "fast" }); }}>
            Q
          </button>
          <button type="button" className="rounded-lg border border-accent/80 bg-accent/10 px-3 py-2 text-[12px] font-bold text-accent" onClick={() => { if (text.trim()) void runTurn(text, [], { lane: "house", label: "grok-bot", mode: "grok", extra: MODE_HINT.grok }); }}>
            NEXUS Agent
          </button>
          <button type="button" className="rounded-lg border border-line px-3 py-2 text-[12px] font-bold" onClick={() => { setSchedulesOpen(true); void loadSchedules().catch((e) => setSchedNote(e instanceof Error ? e.message : "Schedules did not load")); }}>
            Schedules
          </button>
          <button type="button" className="rounded-lg border border-accent/80 bg-accent/10 px-3 py-2 text-[12px] font-bold text-accent" onClick={() => setMenu((v) => !v)}>
            Options {menu ? "▴" : "▾"}
          </button>
          <a
            className="rounded-lg border border-accent/80 bg-accent/10 px-3 py-2 text-[12px] font-bold text-accent hover:bg-accent/20"
            href={APP_TEST}
            target="_blank"
            rel="noopener"
          >
            Get the App
          </a>
        </div>
        <div className="text-xs text-muted" role="status">
          {studioBusy ? "A picture or clip is rendering. Chat stays available." : "Ask in the chat for a picture or a clip."}
        </div>
        {menu && (
          <div className="absolute left-3 top-full z-50 max-h-[70vh] w-[min(340px,calc(100vw-24px))] overflow-auto rounded-xl border border-line bg-[#0f0f18] p-3 shadow-2xl">
            <Group title="STUDIO">
              <p className="px-1 text-[11px] leading-snug text-[#8d8da6]">Ask in the chat for a picture or a clip, or attach a file.</p>
              <MenuBtn onClick={() => { setPlan(splitJob(text || "Plan the next job")); setMenu(false); }}>Plan job · Deep Research takes the heavy steps</MenuBtn>
            </Group>
            <Group title="AI">
              <p className="px-1 text-[11px] leading-snug text-[#8d8da6]">
                Deep Assist auto-picks the right model for the task. NEXUS Supreme uses the foundation model at full capability.
              </p>
              <MenuBtn
                onClick={() => {
                  setMenu(false);
                  void runTurn(text || "Assist on this end to end.", [], {
                    lane: "fable",
                    label: "deep-assist",
                    mode: "deep",
                    extra: "Deep Assist: automatically choose the best approach for this task and complete it.",
                  });
                }}
              >
                Deep Assist
              </MenuBtn>
              <MenuBtn
                onClick={() => {
                  setMenu(false);
                  setMode("supreme");
                  void runTurn(text || "Work this at full capability.", [], {
                    lane: "house",
                    label: "NEXUS Supreme",
                    mode: "supreme",
                    deep: true,
                    extra: MODE_HINT.supreme,
                  });
                }}
              >
                NEXUS Supreme
              </MenuBtn>
            </Group>
            <Group title="VOICE">
              <MenuBtn on={speakOn} onClick={() => { setSpeakOn((v) => !v); if (speakOn) { window.speechSynthesis?.cancel(); stopQ(); } }}>Read aloud: {speakOn ? "on" : "off"}</MenuBtn>
              <MenuBtn on={spoken === "joseph"} onClick={() => { setSpoken((v) => (v === "joseph" ? "fast" : "joseph")); stopQ(); window.speechSynthesis?.cancel(); }}>{spoken === "fast" ? "Fast voice" : "Joseph voice"}</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); listen("composer"); }}>Talk</MenuBtn>
            </Group>
            <Group title="INSTALL">
              <a data-testid="link-nexus-one" href="/download#nexus-one" className="flex items-center justify-between gap-2 rounded-lg border border-accent/60 px-2.5 py-2 text-left text-xs font-semibold text-accent hover:bg-accent/10">
                Nexus One <span className="text-[11px]">Experimental</span>
              </a>
              <InstallNexusButton className="w-full rounded-lg border border-line px-2.5 py-2 text-left text-xs font-semibold" />
              <a className="rounded-lg border border-[#2e2e46] bg-white/5 px-2.5 py-2 text-left text-xs font-semibold text-[#cfcfe0]" href="/download">Download</a>
            </Group>
            <Group title="SESSION">
              <MenuBtn onClick={() => { setArchive(true); setMenu(false); }}>Archive</MenuBtn>
              <MenuBtn onClick={() => { setFace(true); setMenu(false); }}>Face to face with Q</MenuBtn>
              <MenuBtn onClick={() => { setBank(loadBank()); setMemoryOpen(true); setMenu(false); }}>Memory bank</MenuBtn>
              <MenuBtn onClick={() => { personCode(); setMenu(false); }}>My memory code</MenuBtn>
            </Group>
            <Group title="ROUTE">
              <MenuBtn onClick={() => { const order: RouteMode[] = ["fast", "deep", "math", "research", "grok", "supreme"]; const next = order[(order.indexOf(mode) + 1) % order.length]; setMode(next); ping("Route: " + next); }}>Route: {mode}</MenuBtn>
            </Group>
            <Group title="S-ROUTE">
              <div className="rounded-lg border border-line bg-bg px-2.5 py-2">
                <div className="mb-1 font-mono text-[11px] text-accent">{route.winner} · QAS {route.qas.toFixed(3)} · R18 {route.r18.toFixed(3)} · Q-Token {route.tokens}</div>
                {bars.slice(0, 4).map((b) => (
                  <div key={b.e} className="mt-1 grid grid-cols-[72px_1fr_36px] items-center gap-1 text-[10px] text-muted">
                    <span>{b.e}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-accent" style={{ width: `${Math.round(b.p * 100)}%` }} /></span>
                    <span className="text-right">{b.p.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </Group>
            <Group title="CONNECTORS">
              <MenuBtn onClick={() => { setConnectOpen(true); setMenu(false); }}>Connect a service{savedIds.length ? ` · ${savedIds.length}` : ""}</MenuBtn>
              <a className="rounded-lg border border-[#2e2e46] bg-white/5 px-2.5 py-2 text-left text-xs font-semibold text-[#cfcfe0]" href={CONNECTORS_APP} target="_blank" rel="noopener noreferrer">Connectors</a>
            </Group>
            <Group title="SITE">
              <MenuBtn onClick={() => { setSiteOpen(true); setMenu(false); }}>Open a page</MenuBtn>
              <MenuBtn onClick={() => { setSiteOpen(true); setSiteTask((t) => t || "Do the useful next step on this page and show the result."); setMenu(false); }}>Do the task</MenuBtn>
              <MenuBtn onClick={() => { setSiteOpen(true); setSiteTask((t) => t || "Rebuild this page as a cleaner phone-ready page."); setMenu(false); }}>Build on this site</MenuBtn>
            </Group>
            <Group title="ASSIST">
              <MenuBtn on={assist} onClick={() => setAssist((v) => !v)}>Deep assist: {assist ? "on" : "off"}</MenuBtn>
              <MenuBtn on={backupOn} onClick={() => setBackupOn((v) => !v)}>Free backup if QAI2 is down: {backupOn ? "on" : "off"}</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "Work this in the Deep Research chain: plan, research, reason, code, then compress.", [], { lane: "argon", label: "deep-research", extra: "Run as Deep Research. Plan, research, reason, code, then compress into the final answer." }); }}>Deep Research chain</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); fileRef.current?.click(); }}>Analyze image</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "Solve 2x + 6 = 20", [], { extra: "Solve this carefully. Show each step, then the final answer.", label: "math", lane: "carbon" }); }}>Math / logic</MenuBtn>
              <MenuBtn on={mode === "grok"} onClick={() => setMode((m) => (m === "grok" ? "fast" : "grok"))}>NEXUS Agent: {mode === "grok" ? "on" : "off"}</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "Research this and give a clear plan with steps.", [], { extra: MODE_HINT.grok, label: "grok-bot", lane: "house", mode: "grok" }); }}>Run NEXUS Agent once</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "Work as a worker.", [], { extra: "Work as a worker. Break the job into steps and return what you did.", label: "worker", lane: "fable" }); }}>Worker bot · Deep Assist</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "Handle this task.", [], { extra: "Handle this task end to end. If code is needed, give complete runnable code.", label: "task", lane: "fable" }); }}>Handle task</MenuBtn>
            </Group>
            <Group title="GAME">
              <MenuBtn onClick={() => { setMenu(false); window.location.href = BUILDER; }}>Unity game builder</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "Design the first playable for the 13th Chamber game studio.", [], { extra: "One-page game design: loop, controls, first playable.", label: "game design", lane: "carbon" }); }}>Game design</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "A player moves a light through a dark chamber.", [], { extra: "Write runnable Unity C# for this job.", label: "unity", lane: "fable" }); }}>Unity code</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "A player moves a light through a dark chamber.", [], { extra: "Write Unreal C++ plus the Blueprint wiring for this job.", label: "unreal", lane: "fable" }); }}>Unreal code</MenuBtn>
              <MenuBtn onClick={() => { setMenu(false); void runTurn(text || "Chamber exploration, first playable.", [], { extra: "Return JSON a Unity builder can take as its brief: title, loop, controls, scenes, assets.", label: "spec", lane: "argon" }); }}>Studio spec</MenuBtn>
            </Group>
          </div>
        )}
      </div>

      <div ref={logRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-5 px-4 py-5">
          {messages.length === 0 && (
            <div className="m-auto flex max-w-lg flex-col items-center gap-3 px-2 text-center">
              <h1 className="text-2xl font-semibold tracking-tight">What can I help with?</h1>
              <p className="text-[13px] text-muted">Nexus · QAI2 v21 · foundation chat</p>
              <a
                className="rounded-lg border border-accent/80 bg-accent/10 px-3.5 py-2 text-[13px] font-bold text-accent hover:bg-accent/20"
                href={APP_TEST}
                target="_blank"
                rel="noopener"
              >
                Get the App
              </a>
              <div className="flex flex-wrap justify-center gap-2">
                {["encode ATGCCGTAA", "What is 13th Chamber?", "Write a Python function to reverse a string"].map((c) => (
                  <button key={c} type="button" className="rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] hover:border-accent" onClick={() => void runTurn(c)}>
                    {c}
                  </button>
                ))}
              </div>
              <p className="text-[13px] text-muted">
                <a className="text-accent" href={QUANTUM} target="_blank" rel="noreferrer">
                  Quantum Calculator
                </a>{" "}
                — local simulator by default
              </p>
            </div>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="max-w-[85%] self-end whitespace-pre-wrap rounded-2xl border border-accent/20 bg-surface-2 px-3.5 py-2.5 text-[15px]">
                {m.content}
              </div>
            ) : (
              <div key={m.id} className="w-full text-[15px] leading-relaxed">
                {m.image && <img src={m.image} alt="" className="mb-3 max-h-80 w-full rounded-xl border border-line object-cover" />}
                {m.video && (
                  <video src={m.video} controls playsInline className="mb-3 max-h-80 w-full rounded-xl border border-line" />
                )}
                <div dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />
                {m.meta && <div className="mt-1.5 text-[11px] text-muted">{m.meta}</div>}
              </div>
            ),
          )}
          {busy && (
            <div className="flex gap-1.5 py-2">
              <i className="nx-dot size-1.5 rounded-full bg-accent" />
              <i className="nx-dot size-1.5 rounded-full bg-accent" />
              <i className="nx-dot size-1.5 rounded-full bg-accent" />
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl px-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        {uploadBusy && <p role="status" className="px-3 py-1 text-xs text-muted">Reading attachments…</p>}
        {files.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1.5 px-1">
            {files.map((f, i) => (
              <span key={f.name + i} className="inline-flex max-w-[200px] items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs">
                <span className="truncate">{f.name}</span>
                <button type="button" aria-label={"Remove " + f.name} onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1 rounded-[26px] border border-line bg-surface p-1.5 focus-within:border-accent/60">
          <input ref={fileRef} aria-label="Upload files and photos" disabled={uploadBusy || busy} type="file" hidden multiple accept={ATTACHMENT_ACCEPT} onChange={(e) => void onFiles(e.target.files)} />
          <IconBtn label={uploadBusy ? "Reading attachments" : "Attach files"} onClick={() => fileRef.current?.click()}>
            <ImagePlus className="size-[18px]" />
          </IconBtn>
          <button
            type="button"
            aria-pressed={deep}
            className={`mb-0.5 h-9 shrink-0 rounded-full px-3 text-[13px] ${deep ? "bg-accent/15 text-accent" : "text-muted"}`}
            onClick={() => setDeep((v) => !v)}
          >
            Deep
          </button>
          <textarea
            ref={areaRef}
            rows={1}
            value={text}
            placeholder="Ask Nexus…"
            className="max-h-36 min-h-9 flex-1 resize-none bg-transparent px-1 py-2 text-[15px] outline-none placeholder:text-muted"
            onChange={(e) => {
              setText(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px";
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
          />
          <IconBtn label={listening ? "Listening" : "Voice input"} onClick={() => listen("composer")}>
            <Mic className={`size-[18px] ${listening ? "text-accent" : ""}`} />
          </IconBtn>
          <IconBtn label="Face to face with Q" onClick={() => setFace(true)}>
            <Video className="size-[18px]" />
          </IconBtn>
          <button
            type="button"
            aria-label={busy ? "Stop" : "Send"}
            disabled={!busy && !canSend}
            className={`grid size-9 shrink-0 place-items-center rounded-full ${busy || canSend ? "bg-fg text-bg" : "text-muted"}`}
            onClick={onSend}
          >
            {busy ? <Square className="size-3.5 fill-current" /> : <ArrowUp className="size-[18px]" />}
          </button>
        </div>
      </div>

      {plan && (
        <div className="fixed inset-x-3 bottom-3 z-50 max-h-[70vh] overflow-auto rounded-2xl border border-line bg-[#0f0f18] p-3 shadow-2xl sm:inset-x-auto sm:right-4 sm:w-[380px]">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-display font-bold">Plan</h2>
            <button type="button" className="rounded-lg border border-line px-2 py-1 text-xs" onClick={() => setPlan(null)}>close</button>
          </div>
          <p className="mb-2 text-xs text-muted">Local split. Heavy steps go to Deep Research. Chat stays on QAI2.</p>
          <ol className="mb-2 list-decimal pl-4 text-sm">
            {plan.map((step) => (
              <li key={step.id} className="mb-2">
                <div>{step.title}</div>
                <div className="text-[11px] text-muted">{step.lane === "argon" ? "deep research" : step.lane} · {step.detail}</div>
                {step.lane === "argon" && (
                  <button type="button" className="mt-1 rounded-lg border border-accent px-2 py-1 text-[11px] text-accent" onClick={() => void runTurn(step.title, [], { lane: "argon", mode: "research", extra: "Heavy step. Keep it short." })}>
                    Run on Deep Research
                  </button>
                )}
                {step.lane === "qai" && (
                  <button type="button" className="mt-1 rounded-lg border border-line px-2 py-1 text-[11px]" onClick={() => void runTurn(step.title)}>
                    Run on QAI
                  </button>
                )}
                {step.lane === "studio" && <div className="text-[11px] text-muted">Ask for this picture or clip in the chat.</div>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full border border-line bg-surface px-3 py-2 text-xs text-fg">
          {toast}
        </div>
      )}

      {settings && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/50 p-3 sm:place-items-center" onClick={() => setSettings(false)}>
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-4" role="dialog" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 id="settings-title" className="font-display text-lg font-bold">
                Settings
              </h2>
              <button type="button" aria-label="Close" className="grid size-9 place-items-center" onClick={() => setSettings(false)}>
                <X className="size-4" />
              </button>
            </div>
            <a
              className="mb-3 flex w-full items-center justify-between rounded-lg border border-line px-3 py-2 text-sm hover:bg-white/5"
              href={/^https?:\/\//i.test(String(import.meta.env.VITE_NEXUS_AGENT_URL || "").trim()) ? String(import.meta.env.VITE_NEXUS_AGENT_URL).trim() : undefined}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!/^https?:\/\//i.test(String(import.meta.env.VITE_NEXUS_AGENT_URL || "").trim())) e.preventDefault();
              }}
            >
              Nexus Agent
            </a>
            <label className="mb-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={fallback} onChange={(e) => setFallback(e.target.checked)} />
              If QAI2 is busy, use the backup lane
            </label>
            <p className="mb-3 text-xs text-muted">Photos and PDFs use a configured vision provider, separately from text fallback. Attach up to 6 files: text/code (60,000 characters each), PDF (1.5 MB each), or JPEG/PNG/WebP photos (resized before analysis). Files are included for the current request only.</p>
            <label className="mb-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={selfEvolve} onChange={(e) => setSelfEvolve(e.target.checked)} />
              Self-evolve through conversation memory
            </label>
            <p className="mb-3 text-xs text-muted">Saves successful text turns in this browser's Memory bank for relevant recall. Uploads are excluded. This does not retrain the model. Review or delete entries in Memory bank; turn this off to stop learning.</p>
            <label className="mb-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={speakOn} onChange={(e) => setSpeakOn(e.target.checked)} />
              Read replies aloud
            </label>
            <label className="mb-3 block text-sm">
              Spoken voice
              <select className="mt-1 w-full rounded-lg border border-line bg-bg px-2 py-2" value={spoken} onChange={(e) => setSpoken(e.target.value === "fast" ? "fast" : "joseph")}>
                <option value="joseph">Joseph voice</option>
                <option value="fast">Fast voice</option>
              </select>
            </label>
            <p className="mb-3 text-xs text-muted">Joseph voice is the default. Fast voice answers sooner.</p>
            <label className="mb-3 block text-sm">
              Voice
              <select className="mt-1 w-full rounded-lg border border-line bg-bg px-2 py-2" value={voice} onChange={(e) => setVoice(e.target.value)}>
                <option value="">Default</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </label>
            <label className="mb-3 block text-sm">
              Listening language
              <select className="mt-1 w-full rounded-lg border border-line bg-bg px-2 py-2" value={lang} onChange={(e) => setLang(e.target.value)}>
                <option value="en-US">English (US)</option>
                <option value="en-GB">English (UK)</option>
                <option value="es-ES">Spanish</option>
                <option value="fr-FR">French</option>
              </select>
            </label>
            <p className="mb-3 text-xs leading-relaxed text-muted">
              Everyday chat is Cyril-QAI, QAI2, with S-Route and a Q-Token. Q-Link is the male humanoid. A backup lane answers only if QAI2 does not. Ask in the chat for a picture or a clip. Say "remember that …" to save a fact.
              {facts.length ? ` ${facts.length} facts saved.` : ""}
            </p>
            <button
              type="button"
              className="w-full rounded-lg border border-line py-2 text-sm"
              onClick={() => {
                setMessages([]);
                liveRef.current = null;
                localStorage.removeItem(scoped(HISTORY));
                setSettings(false);
                ping("Chat cleared");
              }}
            >
              Clear chat
            </button>
          </div>
        </div>
      )}

      {face && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#05060a]" role="dialog" aria-label="Face to face with Q">
          <div className="flex h-11 items-center justify-between gap-2 px-3 text-sm">
            <div className="flex min-w-0 items-center gap-2 text-[#9ec4c8]">
              <span className={`size-2 shrink-0 rounded-full ${listening ? "bg-amber-400" : "bg-[#3ee0a0]"}`} />
              <span className="truncate">Face to face with Q</span>
              <span className="truncate text-[#848d9f]">{wakeLeft > 0 ? `Listening ${Math.floor(wakeLeft / 60)}:${String(wakeLeft % 60).padStart(2, "0")}` : faceStatus}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className={`rounded-full border px-2.5 py-1 text-[11px] ${cameraOn ? "border-accent text-accent" : "border-line text-muted"}`}
                onClick={() => (cameraOn ? stopCamera() : void startCamera())}
              >
                {cameraOn ? "Cam on" : "Cam"}
              </button>
              <button
                type="button"
                className="grid size-9 place-items-center rounded-full text-muted"
                aria-label="Close and return to chat"
                onClick={() => {
                  stopCamera();
                  setFace(false);
                  stopQ();
                }}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
          <div className="relative min-h-0 flex-1">
            <QFace />
            <div className="pointer-events-none absolute bottom-3 left-3 grid size-7 place-items-center rounded-md bg-black/50 text-xs">Q</div>
            {/* Local camera so you appear on-screen while talking to Q */}
            <div className="absolute bottom-3 right-3 overflow-hidden rounded-xl border border-white/20 bg-black/80 shadow-lg">
              {cameraOn ? (
                <div>
                  <video ref={camVideoRef} className="h-28 w-40 scale-x-[-1] object-cover" muted playsInline autoPlay />
                  <p className="px-1 py-0.5 text-center text-[10px] text-[#848d9f]">Frames are never stored.</p>
                </div>
              ) : (
                <button
                  type="button"
                  className="flex h-28 w-40 flex-col items-center justify-center gap-1 px-2 text-center text-[11px] text-[#9ec4c8]"
                  onClick={() => void startCamera()}
                >
                  <span>Turn on camera</span>
                  <span className="text-[#848d9f]">{cameraError || "so Q can see you"}</span>
                  <span className="text-[#848d9f]">Frames are never stored.</span>
                </button>
              )}
            </div>
          </div>
          <p className="px-3 pb-1 text-[11px] text-[#848d9f]">{faceLog}</p>
          <form
            className="flex items-center gap-2 px-3 pb-[max(12px,env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              const heard = text.trim();
              if (!heard) {
                listen("face");
                return;
              }
              setText("");
              setFaceStatus("Speaking · Q-Link");
              void faceAsk(heard);
            }}
          >
            <button
              type="button"
              className={`grid size-11 place-items-center rounded-full border ${listening ? "border-accent bg-accent/20 text-accent" : "border-line"}`}
              aria-label="Microphone"
              onClick={() => listen("face")}
            >
              <Mic className="size-4" />
            </button>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Tap mic or type to Q…"
              className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface px-4 text-sm"
            />
            <button type="submit" className="grid size-11 place-items-center rounded-full bg-fg text-bg" aria-label="Send">
              <ArrowUp className="size-4" />
            </button>
          </form>
        </div>
      )}


      {memoryOpen && (
        <Panel title="Vector memory bank" onClose={() => setMemoryOpen(false)}>
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-[12px] text-muted">
              <div>Nexus number: <span className="text-fg">{(bank || loadBank(currentId().code)).nexusNumber}</span></div>
              <div>
                Nexus number: <span className="text-accent">{(bank || loadBank(currentId().code)).nexusNumber}</span> · {(bank || loadBank(currentId().code)).facts.length} facts · {(bank || loadBank(currentId().code)).entries.length} notes ·{" "}
                <span className="text-accent">{(bank || loadBank()).vectors?.length || 0}</span> vectors (dim 256)
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Vector recall</div>
              <div className="flex gap-2">
                <input
                  value={vectorQuery}
                  onChange={(e) => setVectorQuery(e.target.value)}
                  placeholder="Query by meaning…"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm"
                />
                <button
                  type="button"
                  className="rounded-lg border border-line px-3 text-xs"
                  onClick={() => {
                    const b = bank || loadBank();
                    const hits = recallForQuery(b, vectorQuery || "who am I", 5);
                    setVectorHits(hits);
                    if (!hits.length) ping("No vector hits — add facts first");
                  }}
                >
                  Search
                </button>
              </div>
              {vectorHits.length > 0 && (
                <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto text-[12px]">
                  {vectorHits.map((h) => (
                    <li key={h.id} className="rounded border border-line bg-bg px-2 py-1">
                      <span className="font-mono text-accent">{h.score.toFixed(2)}</span> · {h.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">IBM archive</div>
              <p className="mb-2 text-xs text-muted">Import a Continuity receipt, then use /record followed by the job ID. Local lookup only. This does not submit jobs or authenticate exports.</p>
              <label className="inline-block cursor-pointer rounded-lg border border-line px-3 py-2 text-xs">
                Import receipt JSON
                <input type="file" accept="application/json,.json" className="sr-only" onChange={async e=>{
                  const file=e.currentTarget.files?.[0];
                  e.currentTarget.value="";
                  if (!file) return;
                  const code=currentId().code;
                  try {
                    if (file.size>2000000) throw Error("Select a receipt under 2 MB.");
                    const raw=await file.text();
                    if (currentId().code!==code) return;
                    setBank(importReceipts(loadBank(code),raw));
                    ping("Archive saved locally.");
                  } catch (err) { ping(err instanceof SyntaxError ? "Invalid JSON." : err instanceof Error ? err.message : "Import failed."); }
                }}/>
              </label>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Add fact</div>
              <div className="flex gap-2">
                <input
                  value={memDraft}
                  onChange={(e) => setMemDraft(e.target.value)}
                  placeholder="Something to remember…"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm"
                />
                <button
                  type="button"
                  className="rounded-lg bg-fg px-3 text-sm text-bg"
                  onClick={() => {
                    const line = memDraft.trim();
                    if (!line) return;
                    const next = addFact(bank || loadBank(), line);
                    setBank(next);
                    setFacts(next.facts);
                    setMemDraft("");
                    ping("Saved + embedded in vector bank");
                  }}
                >
                  Save
                </button>
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Facts</div>
              {(bank || loadBank()).facts.length === 0 ? (
                <p className="text-xs text-muted">Empty. Say “remember that …” in chat or save above.</p>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto">
                  {(bank || loadBank()).facts.map((f, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-lg border border-line bg-bg px-2 py-1.5">
                      <span className="min-w-0 flex-1 text-[13px]">{f}</span>
                      <button
                        type="button"
                        className="shrink-0 text-xs text-muted hover:text-fg"
                        onClick={() => {
                          const next = removeFact(bank || loadBank(), i);
                          setBank(next);
                          setFacts(next.facts);
                        }}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Notes / convo files</div>
              {(bank || loadBank()).entries.length === 0 ? (
                <p className="text-xs text-muted">No notes yet. Save a chat snippet below.</p>
              ) : (
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {(bank || loadBank()).entries.map((e) => (
                    <li key={e.id} className="rounded-lg border border-line bg-bg px-2 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium">{e.title}</span>
                        <button type="button" className="text-xs text-muted" onClick={() => setBank(removeEntry(bank || loadBank(), e.id))}>
                          Remove
                        </button>
                      </div>
                      <p className="mt-0.5 line-clamp-3 text-[12px] text-muted">{e.body}</p>
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                className="mt-2 w-full rounded-lg border border-line py-2 text-xs"
                onClick={() => {
                  const snippet = messages
                    .filter(m=>m.lane !== "qudit")
                    .slice(-6)
                    .map((m) => `${m.role}: ${m.content}`)
                    .join("\n")
                    .slice(0, 4000);
                  if (!snippet.trim()) {
                    ping("No chat to save");
                    return;
                  }
                  const next = addEntry(bank || loadBank(), {
                    title: `Convo ${new Date().toLocaleString()}`,
                    body: snippet,
                    kind: "convo",
                  });
                  setBank(next);
                  ping("Conversation saved to memory bank");
                }}
              >
                Save recent chat to bank
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded-lg border border-line px-3 py-2 text-xs"
                onClick={() => {
                  const json = exportBankJson(bank || loadBank());
                  void navigator.clipboard?.writeText(json);
                  ping("Memory bank JSON copied");
                }}
              >
                Export JSON
              </button>
              <button
                type="button"
                className="rounded-lg border border-line px-3 py-2 text-xs text-muted"
                onClick={() => {
                  if (!confirm("Clear entire memory bank?")) return;
                  const next = clearBank(bank || loadBank());
                  setBank(next);
                  setFacts([]);
                  ping("Memory bank cleared");
                }}
              >
                Clear bank
              </button>
            </div>
          </div>
        </Panel>
      )}

      {archive && (
        <Panel title="Archive" onClose={() => setArchive(false)}>
          {sessions.length === 0 && <p className="text-sm text-muted">No saved sessions yet.</p>}
          {[...sessions].reverse().map((s) => (
            <div key={s.id} className="border-t border-line py-2">
              <div className="text-sm font-semibold text-accent">{s.title}</div>
              <div className="text-[11px] text-muted">{s.turns.length} turns</div>
              <button
                type="button"
                className="mt-1 rounded-lg border border-line px-2 py-1 text-xs"
                onClick={() => {
                  setMessages(s.turns.map((t) => ({ id: uid(), role: t.role, content: t.text })));
                  setArchive(false);
                  ping("Session restored");
                }}
              >
                Load
              </button>
            </div>
          ))}
        </Panel>
      )}

      {connectOpen && (
        <Panel title="Connectors" onClose={() => setConnectOpen(false)}>
          <div className="mb-3 rounded-lg border border-line p-2">
            <div className="text-sm font-semibold">Google Workspace</div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {googleClientId() ? "Drive, Gmail, Calendar, Docs, and Sheets. The sign-in stays in this browser and is not saved on a server." : googleSetupMessage()}
            </p>
            <div className="mt-2 flex gap-2">
              {googleOn ? (
                <button type="button" className="rounded-lg border border-line px-3 py-2 text-xs" onClick={() => { disconnectGoogle(); setGoogleOn(false); }}>Disconnect</button>
              ) : (
                <button type="button" className="rounded-lg border border-accent px-3 py-2 text-xs text-accent disabled:opacity-50" disabled={!googleClientId()} onClick={() => void connectGoogle().then((ok) => setGoogleOn(ok || googleConnected())).catch(() => setGoogleOn(false))}>Connect Google Workspace</button>
              )}
            </div>
          </div>
          <p className="mb-2 text-xs leading-relaxed text-muted">
            Say “connect to my Google Drive”. Each key is yours. It is checked once, then kept only in this browser.
          </p>
          <div className="mb-2 flex max-h-28 flex-wrap gap-1 overflow-auto">
            {CONNECTORS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`rounded-full border px-2 py-1 text-[11px] ${focusId === c.id ? "border-accent text-accent" : "border-line text-muted"}`}
                onClick={() => {
                  setFocusId(c.id);
                  setConnectNote("");
                  setKeyDraft("");
                }}
              >
                {c.name}
                {savedIds.includes(c.id) ? " · on" : ""}
              </button>
            ))}
          </div>
          {connectorById(focusId) && (
            <div className="space-y-2">
              <p className="text-xs text-muted">{connectorById(focusId)?.hint}</p>
              {connectorById(focusId)?.extraLabel && (
                <input
                  value={extraDraft}
                  onChange={(e) => setExtraDraft(e.target.value)}
                  placeholder={connectorById(focusId)?.extraLabel}
                  className="w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm"
                />
              )}
              <input
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                type="password"
                autoComplete="off"
                placeholder={connectorById(focusId)?.keyLabel}
                className="w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                {connectorById(focusId)?.signIn ? (
                  <a
                    className="rounded-lg border border-line px-3 py-2 text-xs"
                    href={connectorById(focusId)?.signIn}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {connectorById(focusId)?.signInLabel || "Open sign-in"}
                  </a>
                ) : null}
                <button
                  type="button"
                  disabled={connectBusy}
                  className="rounded-lg bg-fg px-3 py-2 text-xs font-semibold text-bg"
                  onClick={() => {
                    const item = connectorById(focusId);
                    if (!item) return;
                    setConnectBusy(true);
                    setConnectNote("Checking…");
                    void probeKey({ data: { id: item.id, key: keyDraft, extra: extraDraft } }).then((out) => {
                      setConnectBusy(false);
                      if (!out.ok) {
                        setConnectNote(out.error);
                        return;
                      }
                      const bag = load<Record<string, { key: string; extra: string }>>(scoped(KEYS), {});
                      bag[item.id] = { key: keyDraft, extra: extraDraft };
                      localStorage.setItem(scoped(KEYS), JSON.stringify(bag));
                      setSavedIds((ids) => [...new Set([...ids, item.id])]);
                      setKeyDraft("");
                      setConnectNote(out.detail + ". Saved on this device.");
                    });
                  }}
                >
                  Test and save
                </button>
                {savedIds.includes(focusId) && (
                  <button
                    type="button"
                    className="rounded-lg border border-line px-3 py-2 text-xs"
                    onClick={() => {
                      const bag = load<Record<string, { key: string }>>(scoped(KEYS), {});
                      delete bag[focusId];
                      localStorage.setItem(scoped(KEYS), JSON.stringify(bag));
                      setSavedIds((ids) => ids.filter((id) => id !== focusId));
                      setConnectNote("Removed from this browser.");
                    }}
                  >
                    Forget
                  </button>
                )}
              </div>
              {connectNote && <p className="text-xs text-accent">{connectNote}</p>}
            </div>
          )}
        </Panel>
      )}

      {schedulesOpen && (
        <Panel title="Schedules" onClose={() => setSchedulesOpen(false)}>
          <p className="mb-2 text-xs leading-relaxed text-muted">
            Write the task in plain language. The hosted cron runs once a day. While Nexus is open, this browser also catches up on missed runs.
          </p>
          <textarea
            value={schedTask}
            onChange={(e) => setSchedTask(e.target.value)}
            placeholder="What should QAI2 do?"
            className="mb-2 min-h-16 w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm"
          />
          <div className="mb-2 flex flex-wrap gap-2">
            <select value={schedKind} onChange={(e) => setSchedKind(e.target.value as typeof schedKind)} className="rounded-lg border border-line bg-bg px-2 py-2 text-xs">
              <option value="once">Once at a time</option>
              <option value="interval">Every N minutes or hours</option>
              <option value="hourly">Hourly</option>
              <option value="daily">Daily at a time</option>
              <option value="weekly">Weekly on chosen days</option>
              <option value="monthly">Monthly</option>
            </select>
            {schedKind === "interval" && (
              <>
                <input type="number" min={1} max={1440} value={schedEveryN} onChange={(e) => setSchedEveryN(Number(e.target.value) || 1)} className="w-16 rounded-lg border border-line bg-bg px-2 py-2 text-xs" aria-label="Every" />
                <select value={schedUnit} onChange={(e) => setSchedUnit(e.target.value as "minutes" | "hours")} className="rounded-lg border border-line bg-bg px-2 py-2 text-xs">
                  <option value="minutes">minutes</option>
                  <option value="hours">hours</option>
                </select>
              </>
            )}
            {schedKind === "once" && (
              <input type="datetime-local" value={schedOnce} onChange={(e) => setSchedOnce(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-2 text-xs" aria-label="Run at" />
            )}
            {(schedKind === "daily" || schedKind === "weekly" || schedKind === "monthly") && (
              <input type="time" value={schedClock} onChange={(e) => setSchedClock(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-2 text-xs" aria-label="Time UTC" />
            )}
            {schedKind === "monthly" && (
              <input type="number" min={1} max={28} value={schedMonthDay} onChange={(e) => setSchedMonthDay(Number(e.target.value) || 1)} className="w-16 rounded-lg border border-line bg-bg px-2 py-2 text-xs" aria-label="Day of month" />
            )}
          </div>
          {schedKind === "weekly" && (
            <div className="mb-2 flex flex-wrap gap-1">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((label, index) => (
                <button
                  key={label}
                  type="button"
                  className={`rounded-full border px-2 py-1 text-[11px] ${schedDays.includes(index) ? "border-accent text-accent" : "border-line text-muted"}`}
                  onClick={() => setSchedDays((days) => (days.includes(index) ? days.filter((d) => d !== index) : [...days, index]))}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="mb-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={schedBusy}
              className="rounded-lg bg-fg px-3 py-2 text-xs font-semibold text-bg"
              onClick={() => {
                const task = schedTask.trim();
                if (!task) {
                  setSchedNote("Write what QAI2 should do.");
                  return;
                }
                const [hour, minute] = schedClock.split(":").map((n) => Number(n) || 0);
                const payload = {
                  op: schedEdit ? "update" : "create",
                  id: schedEdit || undefined,
                  task,
                  schedule: schedKind,
                  every: schedEveryN,
                  unit: schedUnit,
                  hour,
                  minute,
                  weekdays: schedDays,
                  monthDay: schedMonthDay,
                  onceAt: schedOnce ? new Date(schedOnce).toISOString() : null,
                  connectors: savedConnectors().map((row) => row.id),
                  runNow: false,
                };
                setSchedBusy(true);
                setSchedNote("Saving…");
                void fetch(`/api/tasks?op=${payload.op}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(payload),
                })
                  .then(async (res) => {
                    const data = (await res.json()) as { ok?: boolean; error?: string; task?: SchedTask };
                    if (!res.ok || data.ok === false) throw new Error(data.error || "Could not save that schedule");
                    setSchedTask("");
                    setSchedEdit(null);
                    setSchedNote(data.task?.nextRunAt ? `Saved. Next run ${data.task.nextRunAt.slice(0, 16).replace("T", " ")} UTC.` : "Saved.");
                    await loadSchedules();
                  })
                  .catch((e) => setSchedNote(e instanceof Error ? e.message : "Could not save that schedule"))
                  .finally(() => setSchedBusy(false));
              }}
            >
              {schedEdit ? "Update" : "Create"}
            </button>
            <button type="button" className="rounded-lg border border-line px-3 py-2 text-xs" onClick={() => void loadSchedules().then(() => setSchedNote("Refreshed.")).catch((e) => setSchedNote(e instanceof Error ? e.message : "Schedules did not load"))}>
              Refresh
            </button>
          </div>
          {schedNote && <p className="mb-2 text-xs text-accent">{schedNote}</p>}
          <div className="space-y-2">
            {schedules.length === 0 && <p className="text-xs text-muted">No schedules yet.</p>}
            {schedules.map((task) => (
              <div key={task.id} className="rounded-lg border border-line px-2 py-2">
                <div className="text-sm">{task.task}</div>
                <div className="mt-1 text-[11px] text-muted">
                  {task.schedule}{task.schedule === "interval" ? ` · every ${task.every || ""} ${task.unit || ""}` : ""} · {task.enabled === false ? "paused" : "on"}
                  {task.nextRunAt ? ` · next ${task.nextRunAt.slice(0, 16).replace("T", " ")} UTC` : ""}
                  {task.lastStatus ? ` · last ${task.lastStatus}` : ""}
                  {task.lastPreview ? ` · ${task.lastPreview.slice(0, 80)}` : ""}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  <button type="button" className="rounded-lg border border-line px-2 py-1 text-[11px]" onClick={() => { setSchedEdit(task.id); setSchedTask(task.task); setSchedKind((task.schedule as typeof schedKind) || "daily"); }}>Edit</button>
                  <button type="button" className="rounded-lg border border-line px-2 py-1 text-[11px]" onClick={() => void fetch("/api/tasks?op=update", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "update", id: task.id, enabled: task.enabled === false }) }).then(() => loadSchedules())}>{task.enabled === false ? "Enable" : "Disable"}</button>
                  <button type="button" className="rounded-lg border border-line px-2 py-1 text-[11px]" onClick={() => void fetch("/api/tasks?op=run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "run", id: task.id }) }).then(() => loadSchedules())}>Run now</button>
                  <button type="button" className="rounded-lg border border-line px-2 py-1 text-[11px]" onClick={() => void fetch("/api/tasks?op=delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "delete", id: task.id }) }).then(() => loadSchedules())}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {siteOpen && (
        <Panel title="Site agent" onClose={() => setSiteOpen(false)}>
          <p className="mb-2 text-xs leading-relaxed text-muted">
            Reads a public page, does the task, or rebuilds it in a preview. It does not sign in to other sites or click inside your browser.
          </p>
          <input
            value={siteUrl}
            onChange={(e) => setSiteUrl(e.target.value)}
            placeholder="https://example.com"
            className="mb-2 w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm"
          />
          <textarea
            value={siteTask}
            onChange={(e) => setSiteTask(e.target.value)}
            placeholder="Summarize it, draft the reply, or rebuild the hero…"
            className="mb-2 min-h-20 w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm"
          />
          <div className="mb-3 flex flex-wrap gap-2">
            <button type="button" disabled={siteBusy} className="rounded-lg border border-line px-3 py-2 text-xs" onClick={() => void runSite("read")}>
              Read page
            </button>
            <button type="button" disabled={siteBusy} className="rounded-lg bg-fg px-3 py-2 text-xs font-semibold text-bg" onClick={() => void runSite("do")}>
              Do the task
            </button>
            <button type="button" disabled={siteBusy} className="rounded-lg border border-accent px-3 py-2 text-xs text-accent" onClick={() => void runSite("build")}>
              Rebuild page
            </button>
          </div>
          <ol className="mb-2 list-decimal pl-4 text-xs text-muted">
            {siteSteps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          {siteAnswer && <div className="max-h-48 overflow-auto text-sm" dangerouslySetInnerHTML={{ __html: renderMarkdown(siteAnswer) }} />}
          {siteHtml && (
            <iframe title="Page preview" sandbox="allow-scripts" className="mt-2 h-64 w-full rounded-xl border border-line bg-white" srcDoc={siteHtml} />
          )}
        </Panel>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-2 flex flex-col gap-1.5">
      <div className="text-[9.5px] font-bold tracking-[0.16em] text-[#5f5f78]">{title}</div>
      {children}
    </div>
  );
}

function MenuBtn({ children, onClick, on = false }: { children: ReactNode; onClick: () => void; on?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg border px-2.5 py-2 text-left text-xs font-semibold ${on ? "border-accent text-accent" : "border-[#2e2e46] text-[#cfcfe0]"} bg-white/5`}
    >
      {children}
    </button>
  );
}

function IconBtn({ children, label, onClick }: { children: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-white/5 hover:text-fg" onClick={onClick}>
      {children}
    </button>
  );
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-x-3 bottom-3 z-50 max-h-[70vh] overflow-auto rounded-2xl border border-line bg-[#0f0f18] p-3 shadow-2xl sm:inset-x-auto sm:right-4 sm:w-[380px]">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-display font-bold">{title}</h2>
        <button type="button" className="rounded-lg border border-line px-2 py-1 text-xs" onClick={onClose}>
          close
        </button>
      </div>
      {children}
    </div>
  );
}
