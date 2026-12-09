/**
 * Chamber Studio text routes. Image and video stay in the browser.
 * Gemini: gemini-4-hydrogen with thinking_level, then gemini-3.5-flash-lite.
 * Temperature is never sent. A Gemini failure stays on the server.
 */

import { geminiKeyFromEnv } from "../lib/gemini-models.js";
import { STUDIO_MODELS, studioGenerationConfig } from "../src/lib/studio/gemini-body.js";

export const config = { maxDuration: 30 };

const BIOMES = ["basalt-citadel", "solar-canyon", "cryo-outpost", "obsidian-rift", "verdant-spire"];
const CRAFTS = ["hover-striker", "aegis-mech", "orbital-skiff"];
const ENEMIES = ["sentinel-drone", "basalt-stalker", "vortex-turret"];
const SCALES = ["pentatonic-minor", "dorian", "lydian"];

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  cors(res);
  res.end(JSON.stringify(data));
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick(list, n) {
  return list[n % list.length];
}

function titleFrom(prompt) {
  const words = String(prompt || "Chamber")
    .replace(/[^a-z0-9 ]/gi, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  const title = words.map((w) => w.slice(0, 1).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
  return title || "Chamber Arena";
}

function localGame(prompt, genre, difficulty) {
  const n = hash(`${prompt}|${genre}|${difficulty}`);
  const speed = difficulty === "intense" ? 18 : difficulty === "tactical" ? 14 : 15.5;
  const title = titleFrom(prompt);
  return {
    id: `game_${n.toString(16).slice(0, 8)}`,
    title,
    tagline: `${genre} · Chamber layout`,
    genre,
    prompt,
    unityVersion: "Unity 6000.0 LTS (URP 17)",
    renderPipeline: "Universal Render Pipeline + Chamber runtime",
    createdAt: new Date().toISOString(),
    overview: `${title} is a local Chamber layout for “${prompt.slice(0, 180)}”. Gemini did not produce this project.`,
    coreLoop: [
      "Strafe the arena and read the telegraph.",
      "Dash through the hazard window.",
      "Clear the wave and collect the cores.",
    ],
    sceneHierarchy: ["ChamberRoot", "EnvironmentRig", "Player", "CombatPools", "HUD"],
    worldConfig: {
      biome: pick(BIOMES, n),
      skyTopHex: "#0C1220",
      skyHorizonHex: "#332920",
      fogHex: "#241F1C",
      fogDensity: 0.0115,
      sunHex: "#FFD59A",
      groundHex: "#252932",
      accentHex: "#F59E0B",
      hazardHex: "#EF4444",
      arenaRadius: 30 + (n % 10),
      terrainRelief: 0.7 + (n % 5) * 0.05,
      playerCraftType: pick(CRAFTS, n >> 3),
      playerSpeed: speed,
      dashSpeed: 36,
      fireCooldown: difficulty === "intense" ? 0.14 : 0.19,
      playerMaxHealth: 100,
      enemyArchetype: pick(ENEMIES, n >> 5),
      enemyBaseSpeed: 5 + (n % 4),
      enemyFireRate: 1.8,
      wavesToWin: difficulty === "intense" ? 5 : 3,
      coresPerWave: 4,
      gravityScale: 1,
      ambientScale: pick(SCALES, n >> 7),
    },
    scripts: [
      {
        path: "Assets/Scripts/Core/ChamberGameManager.cs",
        language: "csharp",
        summary: "Local layout note. The playable scene uses the world config.",
        code: `// Chamber local layout\n// ${title}\n// ${prompt.slice(0, 240).replace(/\n/g, " ")}\n`,
      },
    ],
    source: "local",
  };
}

function asHex(value, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value || "")) ? String(value) : fallback;
}

function mergeGame(local, text) {
  const match = String(text || "").match(/\{[\s\S]*\}/);
  if (!match) return local;
  let parsed;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return local;
  }
  const world = parsed.worldConfig && typeof parsed.worldConfig === "object" ? parsed.worldConfig : {};
  const base = local.worldConfig;
  const biome = BIOMES.includes(world.biome) ? world.biome : base.biome;
  const craft = CRAFTS.includes(world.playerCraftType) ? world.playerCraftType : base.playerCraftType;
  const enemy = ENEMIES.includes(world.enemyArchetype) ? world.enemyArchetype : base.enemyArchetype;
  const scale = SCALES.includes(world.ambientScale) ? world.ambientScale : base.ambientScale;
  return {
    ...local,
    title: String(parsed.title || local.title).slice(0, 80),
    tagline: String(parsed.tagline || local.tagline).slice(0, 140),
    overview: String(parsed.overview || local.overview).slice(0, 800),
    coreLoop: Array.isArray(parsed.coreLoop) ? parsed.coreLoop.map((x) => String(x).slice(0, 180)).slice(0, 6) : local.coreLoop,
    worldConfig: {
      ...base,
      biome,
      playerCraftType: craft,
      enemyArchetype: enemy,
      ambientScale: scale,
      skyTopHex: asHex(world.skyTopHex, base.skyTopHex),
      skyHorizonHex: asHex(world.skyHorizonHex, base.skyHorizonHex),
      fogHex: asHex(world.fogHex, base.fogHex),
      sunHex: asHex(world.sunHex, base.sunHex),
      groundHex: asHex(world.groundHex, base.groundHex),
      accentHex: asHex(world.accentHex, base.accentHex),
      hazardHex: asHex(world.hazardHex, base.hazardHex),
      arenaRadius: clamp(world.arenaRadius, 28, 46, base.arenaRadius),
      terrainRelief: clamp(world.terrainRelief, 0.2, 1.6, base.terrainRelief),
      playerSpeed: clamp(world.playerSpeed, 8, 22, base.playerSpeed),
      dashSpeed: clamp(world.dashSpeed, 20, 48, base.dashSpeed),
      playerMaxHealth: Math.round(clamp(world.playerMaxHealth, 40, 200, base.playerMaxHealth)),
      wavesToWin: Math.round(clamp(world.wavesToWin, 2, 5, base.wavesToWin)),
      coresPerWave: Math.round(clamp(world.coresPerWave, 2, 8, base.coresPerWave)),
    },
    source: "gemini",
  };
}

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

async function geminiText(prompt) {
  const key = geminiKeyFromEnv(process.env);
  if (!key) return "";
  for (const model of STUDIO_MODELS) {
    const configs = String(model).includes("hydrogen")
      ? [studioGenerationConfig(model, 4096), { maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: "LOW" } }]
      : [studioGenerationConfig(model, 4096)];
    for (const generationConfig of configs) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: String(prompt).slice(0, 12000) }] }],
              generationConfig,
            }),
            signal: AbortSignal.timeout(20000),
          },
        );
        if (!res.ok) {
          if (res.status === 401 || res.status === 402) return "";
          if (res.status === 400) continue;
          continue;
        }
        const data = await res.json().catch(() => ({}));
        const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
        if (text) return text;
      } catch {
        /* try the next config or model */
      }
    }
  }
  return "";
}

function localReport(file, prompt) {
  const text = String(file.text || "");
  const lines = text ? text.split(/\n/) : [];
  const findings = [];
  if (!text) findings.push({ category: "record", severity: "info", detail: "No text was extracted. Size and type were recorded locally." });
  else findings.push({ category: "size", severity: "info", detail: `${lines.length} lines and ${text.length} characters were read locally.` });
  if (/AKIA[0-9A-Z]{16}|api[_-]?key\s*[:=]\s*\S{8,}/i.test(text)) {
    findings.push({ category: "secrets", severity: "warning", detail: "The text looks like it contains a credential. Review it before sharing." });
  }
  if (lines.some((line) => line.length > 240)) {
    findings.push({ category: "shape", severity: "highlight", detail: "At least one line is longer than 240 characters." });
  }
  return {
    id: `rep_${hash(file.name + text.slice(0, 200)).toString(16)}`,
    filename: String(file.name || "file").slice(0, 180),
    mimeType: String(file.mimeType || "application/octet-stream").slice(0, 120),
    sizeBytes: Number(file.size) || text.length,
    inspectionMode: text ? "text" : "binary-forensic",
    createdAt: new Date().toISOString(),
    detectedType: String(file.mimeType || "file"),
    executiveSummary: text
      ? `Local read of ${file.name || "the file"}${prompt ? ` for “${String(prompt).slice(0, 120)}”` : ""}.`
      : `Local record of ${file.name || "the file"} (${Number(file.size) || 0} bytes).`,
    findings,
    metrics: [
      { label: "Bytes", value: String(Number(file.size) || text.length) },
      { label: "Lines", value: String(lines.length) },
      { label: "Source", value: "local" },
    ],
    recommendations: ["Ask a follow-up if you want a closer read."],
    detailedAnalysis: text ? text.slice(0, 4000) : "No text payload was included. Nothing was sent to Gemini for this record.",
  };
}

function readBody(req) {
  if (typeof req.body === "string") {
    try {
      return Promise.resolve(JSON.parse(req.body || "{}"));
    } catch {
      return Promise.resolve({});
    }
  }
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}


// Small stub endpoints share this one function so the project stays under the Hobby plan's 12-function limit.
// vercel.json rewrites /api/connector/* and /api/sparklink/{keys,logs} here.
function stubOp(req, res, op, body) {
  if (op === "connector-info") {
    const host = req.headers["x-forwarded-host"] || req.headers.host || "";
    const proto = req.headers["x-forwarded-proto"] || "https";
    return send(res, 200, {
      endpointUrl: host ? `${proto}://${host}/api/mcp` : "/api/mcp",
      streamEndpointUrl: "/api/studio?op=stream",
      protocolVersion: "2025-03-26",
      transport: "JSON",
      authRequired: false,
      activeSessions: 0,
      tools: [],
      artifactCount: 0,
      name: "Chamber",
    });
  }
  if (op === "connector-logs") {
    return send(res, 200, req.method === "DELETE" ? { ok: true } : { logs: [], artifacts: [], activeSessions: 0 });
  }
  if (op === "sparklink-logs") {
    return send(res, 200, req.method === "DELETE" ? { ok: true } : { logs: [] });
  }
  if (op === "sparklink-keys") {
    if (req.method !== "POST") return send(res, 200, { keys: [] });
    const label = String(body.label || "Chamber").slice(0, 80);
    const scopes = Array.isArray(body.scopes) ? body.scopes.slice(0, 8).map(String) : [];
    const code = `chamber-${Date.now().toString(36)}`;
    return send(res, 200, {
      credential: {
        id: code,
        label,
        code,
        tokenPrefix: "chamber",
        scopes,
        createdAt: new Date().toISOString(),
        expiresAt: null,
        revoked: false,
        usageCount: 0,
        lastUsedAt: null,
      },
      apiToken: `chamber-session-${code}`,
      note: "Chamber session code. It is not stored and it does not call a remote key service.",
    });
  }
  return false;
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const url = new URL(req.url || "/", "http://localhost");
  const body = req.method === "POST" ? await readBody(req) : {};
  const op = String(body.op || url.searchParams.get("op") || "info").toLowerCase();

  if (op.startsWith("connector-") || op.startsWith("sparklink-")) {
    const handled = stubOp(req, res, op, body);
    if (handled !== false) return handled;
  }

  if (op === "info" || req.method === "GET") {
    return send(res, 200, {
      ok: true,
      name: "Chamber Studio",
      models: STUDIO_MODELS,
      gemini: Boolean(geminiKeyFromEnv(process.env)),
      note: "Chamber Studio",
    });
  }

  if (op === "game") {
    const prompt = String(body.prompt || "").trim().slice(0, 2500);
    if (!prompt) return send(res, 400, { error: "Prompt must be between 1 and 2500 characters." });
    const genre = String(body.genre || "3D Hover Arena").slice(0, 100);
    const difficulty = ["standard", "tactical", "intense"].includes(body.difficulty) ? body.difficulty : "standard";
    const local = localGame(prompt, genre, difficulty);
    const text = await geminiText(
      `Design a short playable 3D arena. Return only JSON with title, tagline, overview, coreLoop (array of strings), and worldConfig. worldConfig.biome is one of ${BIOMES.join(", ")}. playerCraftType is one of ${CRAFTS.join(", ")}. enemyArchetype is one of ${ENEMIES.join(", ")}. ambientScale is one of ${SCALES.join(", ")}. Use hex colors. Concept: ${prompt}. Genre: ${genre}. Difficulty: ${difficulty}.`,
    );
    const game = text ? mergeGame(local, text) : local;
    if (!text) game.overview = local.overview;
    return send(res, 200, game);
  }

  if (op === "analyze" || op === "analyze-folder") {
    const prompt = String(body.prompt || "").slice(0, 2000);
    const files = op === "analyze-folder" ? (Array.isArray(body.files) ? body.files.slice(0, 12) : []) : [body.file || body];
    if (!files.length || !files[0] || !(files[0].name || files[0].filename)) {
      return send(res, 400, { error: "Send a file name and, when it is text, its text." });
    }
    const reports = files.map((file) =>
      localReport(
        {
          name: file.name || file.filename || file.path,
          mimeType: file.mimeType,
          size: file.size || file.sizeBytes,
          text: file.text,
        },
        prompt,
      ),
    );
    const report = reports[0];
    if (op === "analyze-folder") {
      report.filename = String(body.folderName || "folder").slice(0, 80);
      report.executiveSummary = `Local read of ${reports.length} files in ${report.filename}.`;
      report.detailedAnalysis = reports
        .map((item) => `## ${item.filename}\n${item.detailedAnalysis}`)
        .join("\n\n")
        .slice(0, 8000);
      report.metrics.push({ label: "Files", value: String(reports.length) });
    }
    const extra = await geminiText(
      `Summarize this local file record in 4 sentences. Do not invent metrics. File: ${report.filename}. Notes: ${report.executiveSummary}\n${report.detailedAnalysis.slice(0, 6000)}`,
    );
    if (extra) {
      report.executiveSummary = extra.slice(0, 900);
      report.metrics = report.metrics.map((metric) => (metric.label === "Source" ? { ...metric, value: "local+gemini" } : metric));
    }
    return send(res, 200, report);
  }

  if (op === "stream") {
    const prompt = String(body.prompt || "").trim().slice(0, 4000);
    const context = String(body.context || "").slice(0, 8000);
    if (!prompt) return send(res, 400, { error: "Prompt must be between 1 and 4000 characters." });
    const text = await geminiText(`Answer the follow-up using only this context.\n\nCONTEXT:\n${context}\n\nQUESTION:\n${prompt}`);
    const reply = text || `Local note: ${context.slice(0, 700) || "No earlier report was attached."}`;
    return send(res, 200, { ok: true, reply });
  }

  return send(res, 400, { error: "Unknown op. Use info, game, analyze, analyze-folder, or stream." });
}
