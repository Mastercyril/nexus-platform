// Destiny's World "world spec": the data file QAI2 edits so the Unity WebGL build can change without a recompile.
// Schema: docs/world-spec.schema.json. normalizeSpec() is the single gate every spec passes through before it is
// stored or served: unknown keys are dropped, enums are checked, numbers are clamped, counts are capped.
export const SPEC_SCHEMA = 'destiny-world-spec';
export const SPEC_VERSION = 1;
export const BOUNDS = 38; // world is x,z in [-38, 38]
export const ENUMS = {
  buildingType: ['rowhouse', 'tower', 'asylum', 'church', 'warehouse', 'ruin', 'shop'],
  buildingStyle: ['gothic', 'brick', 'concrete', 'wood', 'stone'],
  propType: ['lamp', 'barricade', 'debris', 'car', 'crate', 'barrel', 'fence', 'bench', 'bodybag', 'gurney', 'wheelchair', 'sign', 'fire'],
  creatureType: ['ancient_one', 'gaunt', 'crawler', 'wraith'],
  npcOutfit: ['civilian', 'police', 'patient', 'doctor', 'priest'],
  pickupKind: ['fragment', 'note', 'health', 'battery'],
};
export const CAPS = { buildings: 40, props: 120, creatureGroups: 8, creaturesTotal: 16, npcs: 12, pickups: 30, objectives: 12, patrol: 8, dialogue: 6, text: 600, title: 80, id: 40 };

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const str = (v, max, d = '') => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, '').trim().slice(0, max) : d);
const oneOf = (v, list, d) => { const s = String(v ?? '').toLowerCase().trim().replace(/[\s-]+/g, '_'); return list.includes(s) ? s : d; };
const color = (v, d) => (typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v.trim()) ? '#' + v.trim().replace('#', '').toLowerCase() : d);
const xz = (v, d = [0, 0]) => { const a = Array.isArray(v) ? v : isObj(v) ? [v.x, v.z] : d; return [num(a[0], -BOUNDS, BOUNDS, d[0]), num(a[1], -BOUNDS, BOUNDS, d[1])]; };
const ident = (v, prefix, i) => { const s = String(v ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, CAPS.id); return s || `${prefix}_${i}`; };
const list = (v, cap) => (Array.isArray(v) ? v.filter(isObj).slice(0, cap) : []);
function uniqueIds(items) { const seen = new Set(); for (const it of items) { let id = it.id, k = 2; while (seen.has(id)) id = `${it.id}_${k++}`; it.id = id; seen.add(id); } return items; }

export function defaultSpec() {
  return normalizeSpec({
    name: "Thornhaven — Evacuated Block",
    notes: 'Base spec. Mirrors the shipped Act 1 slice; everything below is added on top of the default block.',
    base: { keepDefaultBlock: true, keepDefaultEnemy: true },
    atmosphere: { timeOfDay: 23.5, fogDensity: 0.032, fogColor: '#0f1a1f', ambient: '#0f141c', rain: 0.8, moonIntensity: 0.25, grade: { filter: '#dbedff', saturation: -18, contrast: 14, exposure: -0.15, grain: 0.28, vignette: 0.32 } },
    buildings: [], props: [], creatures: [], npcs: [], pickups: [], objectives: [],
    player: { spawn: [-6.5, -24], yaw: 18, maxHealth: 100, walkSpeed: 4.2, sprintSpeed: 7, flashlight: true, maxPlacements: 6 },
  });
}

export function normalizeSpec(input) {
  const s = isObj(input) ? input : {};
  const warnings = [];
  const a = isObj(s.atmosphere) ? s.atmosphere : {}; const g = isObj(a.grade) ? a.grade : {};
  const p = isObj(s.player) ? s.player : {}; const b = isObj(s.base) ? s.base : {};
  const out = {
    schema: SPEC_SCHEMA, version: SPEC_VERSION,
    name: str(s.name, CAPS.title, "Thornhaven"), notes: str(s.notes, CAPS.text),
    seed: int(s.seed, 0, 2147483647, 1313),
    base: { keepDefaultBlock: bool(b.keepDefaultBlock, true), keepDefaultEnemy: bool(b.keepDefaultEnemy, true) },
    atmosphere: {
      timeOfDay: num(a.timeOfDay, 0, 24, 23.5), fogDensity: num(a.fogDensity, 0, 0.15, 0.032),
      fogColor: color(a.fogColor, '#0f1a1f'), ambient: color(a.ambient, '#0f141c'),
      rain: num(a.rain, 0, 1, 0.8), moonIntensity: num(a.moonIntensity, 0, 2, 0.25),
      grade: { filter: color(g.filter, '#dbedff'), saturation: num(g.saturation, -100, 50, -18), contrast: num(g.contrast, -50, 60, 14), exposure: num(g.exposure, -3, 2, -0.15), grain: num(g.grain, 0, 1, 0.28), vignette: num(g.vignette, 0, 1, 0.32) },
    },
    buildings: uniqueIds(list(s.buildings, CAPS.buildings).map((x, i) => ({
      id: ident(x.id, 'building', i), type: oneOf(x.type, ENUMS.buildingType, 'rowhouse'), position: xz(x.position),
      size: (() => { const z = Array.isArray(x.size) ? x.size : [8, 12, 10]; return [num(z[0], 2, 30, 8), num(z[1], 2, 40, 12), num(z[2], 2, 30, 10)]; })(),
      rotation: num(x.rotation, -360, 360, 0), style: oneOf(x.style, ENUMS.buildingStyle, 'gothic'), decay: num(x.decay, 0, 1, 0.6), windowsLit: num(x.windowsLit, 0, 1, 0.15),
    }))),
    props: uniqueIds(list(s.props, CAPS.props).map((x, i) => ({
      id: ident(x.id, 'prop', i), type: oneOf(x.type, ENUMS.propType, 'debris'), position: xz(x.position), rotation: num(x.rotation, -360, 360, 0),
      scale: num(x.scale, 0.25, 4, 1), color: color(x.color, ''), flicker: bool(x.flicker, true), intensity: num(x.intensity, 0, 8, 2.6),
    }))),
    creatures: [], npcs: [], pickups: [], objectives: [],
    player: { spawn: xz(p.spawn, [-6.5, -24]), yaw: num(p.yaw, -360, 360, 18), maxHealth: num(p.maxHealth, 10, 500, 100), walkSpeed: num(p.walkSpeed, 1, 10, 4.2), sprintSpeed: num(p.sprintSpeed, 1, 14, 7), flashlight: bool(p.flashlight, true), maxPlacements: int(p.maxPlacements, 0, 20, 6) },
  };
  let total = 0;
  for (const [i, x] of list(s.creatures, CAPS.creatureGroups).entries()) {
    const want = int(x.count, 1, 8, 1); const count = Math.min(want, CAPS.creaturesTotal - total);
    if (count <= 0) { warnings.push('creature cap reached; dropped group ' + (x.id || i)); continue; }
    if (count < want) warnings.push(`creature group ${x.id || i} trimmed to ${count}`);
    total += count;
    const sp = isObj(x.spawn) ? x.spawn : {};
    out.creatures.push({
      id: ident(x.id, 'creatures', i), type: oneOf(x.type, ENUMS.creatureType, 'gaunt'), count,
      spawn: { center: xz(sp.center ?? x.position, [0, 14]), radius: num(sp.radius, 0, 20, 4) },
      aggression: num(x.aggression, 0, 1, 0.6), speed: num(x.speed, 0.5, 8, 3.4), health: num(x.health, 10, 500, 80), damage: num(x.damage, 1, 60, 18),
      patrol: list((x.patrol || []).map((q) => ({ q })), CAPS.patrol).map(({ q }) => xz(q)),
    });
  }
  uniqueIds(out.creatures);
  out.npcs = uniqueIds(list(s.npcs, CAPS.npcs).map((x, i) => ({
    id: ident(x.id, 'npc', i), name: str(x.name, CAPS.title, 'Survivor'), outfit: oneOf(x.outfit, ENUMS.npcOutfit, 'civilian'), position: xz(x.position), rotation: num(x.rotation, -360, 360, 0),
    dialogue: (Array.isArray(x.dialogue) ? x.dialogue : typeof x.dialogue === 'string' ? [x.dialogue] : []).map((d) => str(d, CAPS.text)).filter(Boolean).slice(0, CAPS.dialogue),
  })));
  out.pickups = uniqueIds(list(s.pickups, CAPS.pickups).map((x, i) => {
    const kind = oneOf(x.kind, ENUMS.pickupKind, 'note');
    return { id: ident(x.id, 'pickup', i), kind, fragmentId: kind === 'fragment' ? str(x.fragmentId, 12, `F${String(i + 3).padStart(2, '0')}`).replace(/[^A-Za-z0-9_-]/g, '') : '', title: str(x.title, CAPS.title, kind === 'fragment' ? 'Temporal Fragment' : 'Note'), text: str(x.text, CAPS.text, ''), position: xz(x.position) };
  }));
  const pickupIds = new Set(out.pickups.map((x) => x.id));
  out.objectives = uniqueIds(list(s.objectives, CAPS.objectives).map((x, i) => ({
    id: ident(x.id, 'objective', i), title: str(x.title, CAPS.title, 'Objective'), description: str(x.description, CAPS.text),
    requires: (Array.isArray(x.requires) ? x.requires : []).map((r) => ident(r, 'pickup', 0)).filter((r) => { if (pickupIds.has(r)) return true; warnings.push(`objective ${x.id || i}: unknown pickup ${r} dropped`); return false; }).slice(0, 10),
  })));
  if (out.player.sprintSpeed < out.player.walkSpeed) out.player.sprintSpeed = out.player.walkSpeed;
  Object.defineProperty(out, '_warnings', { value: warnings, enumerable: false });
  return out;
}

// Strict check used before saving: catches things normalize silently fixes, so the UI can tell the user.
export function validateSpec(input) {
  const errors = [];
  if (!isObj(input)) return { ok: false, errors: ['spec must be a JSON object'] };
  if (input.schema && input.schema !== SPEC_SCHEMA) errors.push('schema must be ' + SPEC_SCHEMA);
  const known = new Set(['schema', 'version', 'name', 'notes', 'seed', 'base', 'atmosphere', 'buildings', 'props', 'creatures', 'npcs', 'pickups', 'objectives', 'player']);
  for (const k of Object.keys(input)) if (!known.has(k)) errors.push('unknown key: ' + k);
  for (const k of ['buildings', 'props', 'creatures', 'npcs', 'pickups', 'objectives']) {
    if (input[k] !== undefined && !Array.isArray(input[k])) errors.push(k + ' must be an array');
    else if (Array.isArray(input[k]) && input[k].length > (CAPS[k] || CAPS.creatureGroups)) errors.push(`${k}: at most ${CAPS[k] || CAPS.creatureGroups}`);
  }
  for (const [i, x] of (Array.isArray(input.props) ? input.props : []).entries()) if (isObj(x) && x.type && !ENUMS.propType.includes(String(x.type).toLowerCase())) errors.push(`props[${i}].type "${x.type}" not supported (${ENUMS.propType.join(', ')})`);
  for (const [i, x] of (Array.isArray(input.creatures) ? input.creatures : []).entries()) if (isObj(x) && x.type && !ENUMS.creatureType.includes(String(x.type).toLowerCase())) errors.push(`creatures[${i}].type "${x.type}" not supported (${ENUMS.creatureType.join(', ')})`);
  for (const [i, x] of (Array.isArray(input.buildings) ? input.buildings : []).entries()) if (isObj(x) && x.type && !ENUMS.buildingType.includes(String(x.type).toLowerCase())) errors.push(`buildings[${i}].type "${x.type}" not supported`);
  const spec = normalizeSpec(input);
  return { ok: errors.length === 0, errors, warnings: spec._warnings, spec };
}

// Patch format QAI2 returns: {"ops":[{op:"set",path:"atmosphere.fogDensity",value:0.05},{op:"add",path:"props",value:{...}},
// {op:"remove",path:"creatures",id:"x"},{op:"update",path:"props",id:"lamp_1",value:{intensity:4}}]}
const SAFE_PATH = /^[a-zA-Z]+(\.[a-zA-Z]+){0,2}$/;
const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
export function applyOps(spec, ops) {
  const next = structuredClone(spec); const applied = []; const rejected = [];
  for (const o of Array.isArray(ops) ? ops.slice(0, 60) : []) {
    const path = String(o?.path || '');
    if (!isObj(o) || !SAFE_PATH.test(path) || path.split('.').some((k) => BAD_KEYS.has(k))) { rejected.push({ op: o, why: 'bad path' }); continue; }
    const keys = path.split('.'); const last = keys.pop(); let t = next;
    for (const k of keys) { if (!isObj(t[k])) t[k] = {}; t = t[k]; }
    if (o.op === 'set') { t[last] = o.value; applied.push(o.op + ' ' + path); }
    else if (o.op === 'add') { if (!Array.isArray(t[last])) t[last] = []; for (const v of Array.isArray(o.value) ? o.value : [o.value]) if (isObj(v)) t[last].push(v); applied.push('add ' + path); }
    else if (o.op === 'remove' && Array.isArray(t[last])) { const n = t[last].length; t[last] = t[last].filter((x) => x.id !== o.id && !(o.type && x.type === o.type && o.id === undefined)); applied.push(`remove ${path} (${n - t[last].length})`); }
    else if (o.op === 'update' && Array.isArray(t[last]) && isObj(o.value)) { const it = t[last].find((x) => x.id === o.id); if (it) { Object.assign(it, o.value, { id: it.id }); applied.push('update ' + path + ' ' + o.id); } else rejected.push({ op: o, why: 'id not found' }); }
    else rejected.push({ op: o, why: 'unsupported op' });
  }
  return { spec: next, applied, rejected };
}

// Short schema text for prompts (kept small so it fits QAI2's context with the current spec).
export const SCHEMA_BRIEF = `World spec (JSON, schema "${SPEC_SCHEMA}" v${SPEC_VERSION}). Coordinates are [x,z] metres in [-${BOUNDS},${BOUNDS}]; the default street runs north-south along x=0, sidewalks at x=±9.5, default buildings at x=±17.
Keys: name, notes, base{keepDefaultBlock,keepDefaultEnemy},
atmosphere{timeOfDay 0-24, fogDensity 0-0.15, fogColor "#hex", ambient "#hex", rain 0-1, moonIntensity 0-2, grade{filter "#hex", saturation -100..50, contrast -50..60, exposure -3..2, grain 0-1, vignette 0-1}},
buildings[{id,type:${ENUMS.buildingType.join('|')},position[x,z],size[w,h,d],rotation,style:${ENUMS.buildingStyle.join('|')},decay 0-1,windowsLit 0-1}] (max ${CAPS.buildings}),
props[{id,type:${ENUMS.propType.join('|')},position[x,z],rotation,scale 0.25-4,color "#hex",flicker,intensity 0-8}] (max ${CAPS.props}),
creatures[{id,type:${ENUMS.creatureType.join('|')},count 1-8,spawn{center[x,z],radius 0-20},aggression 0-1,speed 0.5-8,health 10-500,damage 1-60,patrol[[x,z]...]}] (max ${CAPS.creaturesTotal} creatures total),
npcs[{id,name,outfit:${ENUMS.npcOutfit.join('|')},position[x,z],rotation,dialogue[strings]}],
pickups[{id,kind:${ENUMS.pickupKind.join('|')},fragmentId,title,text,position[x,z]}],
objectives[{id,title,description,requires[pickup ids]}],
player{spawn[x,z],yaw,maxHealth 10-500,walkSpeed 1-10,sprintSpeed 1-14,flashlight,maxPlacements 0-20}.
Art direction: gritty Outlast/asylum horror, gaunt scarred creatures, decaying gothic buildings, teal-green grade, fog.`;

// JSON Schema (draft 2020-12) generated from the same enums/caps as normalizeSpec. docs/world-spec.schema.json is this output.
export function buildJsonSchema() {
  const n=(min,max,d,desc)=>({type:'number',minimum:min,maximum:max,default:d,...(desc?{description:desc}:{})});
  const XZ={type:'array',items:{type:'number',minimum:-BOUNDS,maximum:BOUNDS},minItems:2,maxItems:2,description:'[x, z] metres'};
  const hex={type:'string',pattern:'^#[0-9a-fA-F]{6}$'};
  const ID={type:'string',pattern:'^[a-z0-9_-]{1,40}$'};
  const s={ $schema:'https://json-schema.org/draft/2020-12/schema', $id:'https://quantumnexus-josephdougherty483-7465s-projects.vercel.app/docs/world-spec.schema.json',
 title:"Destiny's World — world spec", description:'Data file QAI2 edits; the Unity WebGL build loads it at startup / on reload. Server normalizes (clamps, caps, drops unknown keys) before saving.',
 type:'object', additionalProperties:false,
 properties:{
  schema:{const:SPEC_SCHEMA}, version:{const:SPEC_VERSION}, name:{type:'string',maxLength:CAPS.title}, notes:{type:'string',maxLength:CAPS.text}, seed:{type:'integer',minimum:0},
  base:{type:'object',additionalProperties:false,properties:{keepDefaultBlock:{type:'boolean',default:true},keepDefaultEnemy:{type:'boolean',default:true}}},
  atmosphere:{type:'object',additionalProperties:false,properties:{timeOfDay:n(0,24,23.5),fogDensity:n(0,0.15,0.032),fogColor:hex,ambient:hex,rain:n(0,1,0.8),moonIntensity:n(0,2,0.25),
   grade:{type:'object',additionalProperties:false,properties:{filter:hex,saturation:n(-100,50,-18),contrast:n(-50,60,14),exposure:n(-3,2,-0.15),grain:n(0,1,0.28),vignette:n(0,1,0.32)}}}},
  buildings:{type:'array',maxItems:CAPS.buildings,items:{type:'object',additionalProperties:false,required:['type','position'],properties:{id:ID,type:{enum:ENUMS.buildingType},position:XZ,size:{type:'array',items:{type:'number'},minItems:3,maxItems:3,description:'[width 2-30, height 2-40, depth 2-30]'},rotation:n(-360,360,0),style:{enum:ENUMS.buildingStyle},decay:n(0,1,0.6),windowsLit:n(0,1,0.15)}}},
  props:{type:'array',maxItems:CAPS.props,items:{type:'object',additionalProperties:false,required:['type','position'],properties:{id:ID,type:{enum:ENUMS.propType},position:XZ,rotation:n(-360,360,0),scale:n(0.25,4,1),color:{anyOf:[hex,{const:''}]},flicker:{type:'boolean',default:true},intensity:n(0,8,2.6,'light intensity for lamp/fire')}}},
  creatures:{type:'array',maxItems:CAPS.creatureGroups,description:`at most ${CAPS.creaturesTotal} creatures in total`,items:{type:'object',additionalProperties:false,required:['type'],properties:{id:ID,type:{enum:ENUMS.creatureType},count:{type:'integer',minimum:1,maximum:8,default:1},spawn:{type:'object',properties:{center:XZ,radius:n(0,20,4)}},aggression:n(0,1,0.6,'scales detection range/FOV'),speed:n(0.5,8,3.4),health:n(10,500,80),damage:n(1,60,18),patrol:{type:'array',maxItems:CAPS.patrol,items:XZ}}}},
  npcs:{type:'array',maxItems:CAPS.npcs,items:{type:'object',additionalProperties:false,properties:{id:ID,name:{type:'string',maxLength:CAPS.title},outfit:{enum:ENUMS.npcOutfit},position:XZ,rotation:n(-360,360,0),dialogue:{type:'array',maxItems:CAPS.dialogue,items:{type:'string',maxLength:CAPS.text}}}}},
  pickups:{type:'array',maxItems:CAPS.pickups,items:{type:'object',additionalProperties:false,properties:{id:ID,kind:{enum:ENUMS.pickupKind},fragmentId:{type:'string',maxLength:12},title:{type:'string',maxLength:CAPS.title},text:{type:'string',maxLength:CAPS.text},position:XZ}}},
  objectives:{type:'array',maxItems:CAPS.objectives,items:{type:'object',additionalProperties:false,properties:{id:ID,title:{type:'string',maxLength:CAPS.title},description:{type:'string',maxLength:CAPS.text},requires:{type:'array',items:ID,description:'pickup ids'}}}},
  player:{type:'object',additionalProperties:false,properties:{spawn:XZ,yaw:n(-360,360,18),maxHealth:n(10,500,100),walkSpeed:n(1,10,4.2),sprintSpeed:n(1,14,7),flashlight:{type:'boolean',default:true},maxPlacements:{type:'integer',minimum:0,maximum:20,default:6}}}
 }};
  return s;
}
