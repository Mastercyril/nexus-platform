/**
 * Destiny's World spec for the Game Maker.
 * Unity fetches /api/game?op=get&raw=1. The maker uses versions, generate, and rollback.
 * Kept off the QAI house chat.
 */
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "/tmp/nexus-game-world.json";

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
  writeFileSync(FILE, JSON.stringify(state));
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
    addMany(next.buildings, buildings, (i) => ({ id: "shell-" + (i + 3), name: "Street shell", x: -16 + i * 6, z: 16, w: 6, d: 5, h: 5, decay: 0.35 }));
    applied.push(buildings + " building" + (buildings > 1 ? "s" : ""));
  }
  return { spec: next, applied, changed: applied.length > 0 };
}

function send(res, code, body) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,x-game-key");
  res.status(code).json(body);
}

export default function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,x-game-key");
    res.status(204).end();
    return;
  }
  const op = String(req.query?.op || "");
  const state = load();
  if (req.method === "GET" && op === "versions") {
    send(res, 200, {
      ok: true,
      current: state.current,
      store: "function",
      versions: state.versions.map(({ spec, ...meta }) => meta),
    });
    return;
  }
  if (req.method === "GET" && op === "get") {
    const want = Number(req.query?.v || state.current);
    const row = state.versions.find((v) => v.v === want) || state.versions.find((v) => v.v === state.current);
    const spec = row?.spec || baseSpec();
    if (String(req.query?.raw || "") === "1") {
      send(res, 200, spec);
      return;
    }
    send(res, 200, { ok: true, version: row?.v || 1, spec });
    return;
  }
  if (req.method === "POST" && op === "rollback") {
    const version = Number(req.body?.version);
    const row = state.versions.find((v) => v.v === version);
    if (!row) {
      send(res, 400, { ok: false, error: "That version is not in the list." });
      return;
    }
    const next = state.versions.reduce((n, v) => Math.max(n, v.v), 0) + 1;
    state.versions.unshift({ v: next, at: new Date().toISOString(), note: "Rollback to v" + version, source: "rollback", via: "server", spec: row.spec, counts: counts(row.spec) });
    state.current = next;
    save(state);
    send(res, 200, { ok: true, version: next });
    return;
  }
  if (req.method === "POST" && op === "generate") {
    const t0 = Date.now();
    const instruction = String(req.body?.instruction || req.body?.goal || "Add a lamp and a creature near the precinct.").slice(0, 500);
    const before = currentSpec(state);
    const result = applyInstruction(before, instruction);
    if (!result.changed) {
      send(res, 200, { ok: true, changed: false, saved: false, summary: "Say how many lamps, creatures, or buildings to add.", via: "server", ms: Date.now() - t0, instruction });
      return;
    }
    const next = state.versions.reduce((n, v) => Math.max(n, v.v), 0) + 1;
    const c = counts(result.spec);
    result.spec.lamps = c.lamps;
    state.versions.unshift({ v: next, at: new Date().toISOString(), note: instruction.slice(0, 140), source: "maker", via: "server", spec: result.spec, counts: c });
    state.current = next;
    save(state);
    send(res, 200, {
      ok: true,
      changed: true,
      saved: true,
      version: next,
      summary: "Added " + result.applied.join(", ") + ".",
      applied: result.applied,
      spec: result.spec,
      via: "server",
      ms: Date.now() - t0,
      instruction,
    });
    return;
  }
  send(res, 400, { ok: false, error: "Unknown game op." });
}
