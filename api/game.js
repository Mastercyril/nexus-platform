/**
 * Destiny's World / Game Maker API.
 * Fast path: local instruction parser.
 * Design path: QAI2 v21 expands natural-language world design into structured spec patches.
 */
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "/tmp/nexus-game-world.json";
const QAI2_BASE = (process.env.QAI2_BASE || process.env.QAI2_API_URL || "https://mastercyril--qai-service-ollamamultiserver-serve.modal.run").replace(/\/$/, "");
const QAI2_MODEL = process.env.QAI2_MODEL || process.env.OLLAMA_MODEL || "josephdougherty483/qai2";

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.end(JSON.stringify(data));
}

function baseSpec() {
  return {
    title: "Destiny's World",
    block: "thornhaven",
    buildings: [
      { id: "precinct", name: "Precinct", x: -8, z: 12, w: 10, d: 8, h: 6, decay: 0.2 },
      { id: "asylum-gate", name: "Asylum gate", x: 14, z: -6, w: 8, d: 6, h: 5, decay: 0.45 },
    ],
    props: [
      { id: "lamp-1", kind: "lamp", x: -4, z: 2 },
      { id: "lamp-2", kind: "lamp", x: 6, z: 3 },
      { id: "sedan", kind: "car", x: 2, z: -4 },
    ],
    creatures: [{ id: "gaunt-1", kind: "gaunt", x: 10, z: 1, count: 1 }],
    npcs: [],
    pickups: [{ id: "badge", kind: "badge", x: 0, z: 1 }],
    objectives: [{ id: "act1", title: "Evacuation was yesterday", requires: "badge" }],
    lamps: 2,
  };
}

function counts(spec) {
  const lamps = (spec.props || []).filter((p) => p.kind === "lamp").length;
  return {
    props: (spec.props || []).length,
    creatures: (spec.creatures || []).reduce((n, c) => n + (c.count || 1), 0),
    buildings: (spec.buildings || []).length,
    lamps,
  };
}

function load() {
  try {
    const saved = JSON.parse(readFileSync(FILE, "utf8"));
    if (saved?.current && saved?.versions?.length) return saved;
  } catch {
    /* first boot */
  }
  const spec = baseSpec();
  return {
    current: 1,
    versions: [{ v: 1, at: new Date().toISOString(), note: "Thornhaven block", source: "built-in", via: "server", spec, counts: counts(spec) }],
  };
}

function save(state) {
  try {
    writeFileSync(FILE, JSON.stringify(state));
  } catch {
    /* ephemeral FS may fail on some hosts — still return in-memory */
  }
}

function currentSpec(state) {
  return state.versions.find((v) => v.v === state.current)?.spec || baseSpec();
}

function addMany(list, n, make) {
  const start = list.length;
  for (let i = 0; i < n; i++) list.push(make(start + i));
}

function applyInstruction(spec, text) {
  const next = structuredClone(spec);
  const applied = [];
  const creatures = Number(text.match(/(\d+)\s+\w*\s*creatures?/i)?.[1] || 0) || (/\bcreatures?\b/i.test(text) ? 1 : 0);
  const lamps = Number(text.match(/(\d+)\s+\w*\s*lamps?/i)?.[1] || 0) || (/\blamps?\b/i.test(text) ? 1 : 0);
  const buildings = Number(text.match(/(\d+)\s+\w*\s*buildings?/i)?.[1] || 0) || (/\bbuildings?\b|\basylum\b|\bprecinct\b/i.test(text) ? 1 : 0);
  if (creatures) {
    addMany(next.creatures, creatures, (i) => ({ id: "gaunt-" + (i + 2), kind: "gaunt", x: 8 + (i % 4) * 2, z: -2 - i, count: 1 }));
    applied.push(creatures + " creature" + (creatures > 1 ? "s" : ""));
  }
  if (lamps) {
    addMany(next.props, lamps, (i) => ({ id: "lamp-" + (i + 3), kind: "lamp", x: -6 + (i % 5) * 3, z: 6 + Math.floor(i / 5) }));
    next.lamps = next.props.filter((p) => p.kind === "lamp").length;
    applied.push(lamps + " lamp" + (lamps > 1 ? "s" : ""));
  }
  if (buildings) {
    addMany(next.buildings, buildings, (i) => ({
      id: "bldg-" + (i + 3),
      name: "Block house " + (i + 1),
      x: -12 + (i % 3) * 8,
      z: 8 + Math.floor(i / 3) * 6,
      w: 6,
      d: 6,
      h: 4 + (i % 3),
      decay: 0.3,
    }));
    applied.push(buildings + " building" + (buildings > 1 ? "s" : ""));
  }
  return { spec: next, applied, changed: applied.length > 0 };
}

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

function mergeQai2Patch(spec, patch) {
  const next = structuredClone(spec);
  const applied = [];
  if (!patch || typeof patch !== "object") return { spec: next, applied, changed: false };
  for (const key of ["buildings", "props", "creatures", "npcs", "pickups", "objectives"]) {
    if (Array.isArray(patch[key]) && patch[key].length) {
      next[key] = [...(next[key] || []), ...patch[key]].slice(0, 80);
      applied.push(`${patch[key].length} ${key}`);
    }
  }
  if (typeof patch.title === "string" && patch.title.trim()) {
    next.title = patch.title.trim().slice(0, 80);
    applied.push("title");
  }
  if (typeof patch.block === "string" && patch.block.trim()) {
    next.block = patch.block.trim().slice(0, 40);
    applied.push("block");
  }
  if (Array.isArray(patch.replace_objectives) && patch.replace_objectives.length) {
    next.objectives = patch.replace_objectives.slice(0, 20);
    applied.push("objectives");
  }
  next.lamps = (next.props || []).filter((p) => p.kind === "lamp").length;
  return { spec: next, applied, changed: applied.length > 0 };
}

async function designWithQai2(spec, instruction) {
  const sys =
    "You are QAI2 game designer for Destiny's World (13th Chamber Nexus). " +
    "Return ONLY JSON with optional keys: title, block, buildings[], props[], creatures[], npcs[], pickups[], replace_objectives[]. " +
    "Each building: {id,name,x,z,w,d,h,decay}. prop: {id,kind,x,z}. creature: {id,kind,x,z,count}. " +
    "Keep coordinates roughly -20..20. Prefer atmospheric horror-city details. No markdown commentary.";
  const user = `Current world JSON:\n${JSON.stringify(spec).slice(0, 6000)}\n\nDesign request:\n${instruction}\n\nReturn a patch JSON of NEW elements to add (or replace_objectives).`;
  const messages = [
    { role: "system", content: sys },
    { role: "user", content: user },
  ];
  for (const url of [`${QAI2_BASE}/api/chat`, `${QAI2_BASE}/v1/chat/completions`]) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: QAI2_MODEL, stream: false, messages }),
        signal: AbortSignal.timeout(45000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) continue;
      const text = data.message?.content || data.choices?.[0]?.message?.content || data.reply || "";
      const patch = extractJson(String(text));
      if (patch) return mergeQai2Patch(spec, patch);
    } catch {
      /* try next */
    }
  }
  return null;
}

function wantsAiDesign(text) {
  return /\b(design|story|quest|atmosphere|npc|objective|neighborhood|district|make it|build me|world|lore|chapter|mission)\b/i.test(text) || text.length > 80;
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    send(res, 204, {});
    return;
  }

  const url = new URL(req.url || "/", "http://localhost");
  const op = url.searchParams.get("op") || req.body?.op || "get";
  const state = load();

  if (req.method === "GET" && (op === "get" || op === "spec")) {
    const spec = currentSpec(state);
    if (url.searchParams.get("raw") === "1") {
      send(res, 200, spec);
      return;
    }
    send(res, 200, {
      ok: true,
      version: state.current,
      versions: state.versions.map((v) => ({ v: v.v, at: v.at, note: v.note, source: v.source, via: v.via, counts: v.counts })),
      spec,
      counts: counts(spec),
      qai2: true,
    });
    return;
  }

  if (req.method === "POST" && op === "rollback") {
    const version = Number(req.body?.version || 0);
    const row = state.versions.find((v) => v.v === version);
    if (!row) {
      send(res, 404, { ok: false, error: "That version is not in the list." });
      return;
    }
    const next = state.versions.reduce((n, v) => Math.max(n, v.v), 0) + 1;
    state.versions.unshift({
      v: next,
      at: new Date().toISOString(),
      note: "Rollback to v" + version,
      source: "rollback",
      via: "server",
      spec: row.spec,
      counts: counts(row.spec),
    });
    state.current = next;
    save(state);
    send(res, 200, { ok: true, version: next });
    return;
  }

  if (req.method === "POST" && op === "generate") {
    const t0 = Date.now();
    const instruction = String(req.body?.instruction || req.body?.goal || "Add a lamp and a creature near the precinct.").slice(0, 2000);
    const before = currentSpec(state);
    let via = "server";
    let result = applyInstruction(before, instruction);

    // QAI2 design path for richer requests or when local parser finds nothing useful
    if ((!result.changed && instruction.trim()) || wantsAiDesign(instruction) || req.body?.ai === true) {
      const ai = await designWithQai2(before, instruction);
      if (ai?.changed) {
        result = ai;
        via = "qai2-v21";
      }
    }

    if (!result.changed) {
      send(res, 200, {
        ok: true,
        changed: false,
        saved: false,
        summary: "Describe lamps, creatures, buildings, or a richer design (story, NPCs, objectives) — QAI2 will expand it.",
        via,
        ms: Date.now() - t0,
        instruction,
      });
      return;
    }

    const next = state.versions.reduce((n, v) => Math.max(n, v.v), 0) + 1;
    const c = counts(result.spec);
    result.spec.lamps = c.lamps;
    state.versions.unshift({
      v: next,
      at: new Date().toISOString(),
      note: instruction.slice(0, 140),
      source: "maker",
      via,
      spec: result.spec,
      counts: c,
    });
    state.current = next;
    save(state);
    send(res, 200, {
      ok: true,
      changed: true,
      saved: true,
      version: next,
      summary: (via === "qai2-v21" ? "QAI2 designed: " : "Added ") + result.applied.join(", ") + ".",
      applied: result.applied,
      spec: result.spec,
      via,
      model: via === "qai2-v21" ? QAI2_MODEL : undefined,
      ms: Date.now() - t0,
      instruction,
    });
    return;
  }

  // Coach endpoint for gamer mode (text advice from a frame description / situation)
  if (req.method === "POST" && op === "coach") {
    const t0 = Date.now();
    const situation = String(req.body?.situation || req.body?.prompt || "").slice(0, 4000);
    const mode = String(req.body?.mode || "house"); // house | deep | supreme
    if (!situation.trim()) {
      send(res, 400, { ok: false, error: "situation required" });
      return;
    }
    const depth =
      mode === "supreme"
        ? "Use maximum reasoning. Give precise controller actions for DualSense/PS5-style layout."
        : mode === "deep"
          ? "Think carefully. Short action plan then why."
          : "Be brief and actionable.";
    try {
      const text = await (async () => {
        const messages = [
          {
            role: "system",
            content:
              "You are Q — QAI2 gamer coach for Nexus. Player may share a screen description or game state. " +
              "Suggest button/stick actions (Cross, Circle, Square, Triangle, L1/R1, left/right stick). " +
              depth +
              " You cannot press the user's controller; they execute the moves.",
          },
          { role: "user", content: situation },
        ];
        for (const url of [`${QAI2_BASE}/api/chat`, `${QAI2_BASE}/v1/chat/completions`]) {
          const res2 = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model: QAI2_MODEL, stream: false, messages }),
            signal: AbortSignal.timeout(40000),
          });
          const data = await res2.json().catch(() => ({}));
          if (!res2.ok) continue;
          const out = data.message?.content || data.choices?.[0]?.message?.content || data.reply || "";
          if (String(out).trim()) return String(out).trim();
        }
        throw new Error("QAI2 coach unavailable");
      })();
      send(res, 200, { ok: true, text, mode, via: "qai2-v21", model: QAI2_MODEL, ms: Date.now() - t0 });
    } catch (e) {
      send(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e), mode });
    }
    return;
  }

  send(res, 400, { ok: false, error: "Unknown game op." });
}
