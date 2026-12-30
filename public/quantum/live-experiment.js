/** Nexus live experiment: build, send to IBM, wait, score, and let QAI2 read the result. */
const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const NAMES = { caffeine: "Caffeine and light", standard: "Entanglement test", advanced: "Teleportation and Mermin test" };
const STEPS = [
  "Choose qubits and build the circuits",
  "Send the job to IBM",
  "IBM runs it on the quantum chip",
  "Receive the counts and score them",
  "QAI2 reads the result",
];
const clock = () => new Date().toLocaleTimeString();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};

function reset() {
  $("live-steps").replaceChildren(...STEPS.map((s) => {
    const li = el("li");
    li.append(el("b", s), el("span", "Waiting", "muted"));
    return li;
  }));
  for (const id of ["live-chart", "live-table", "live-read"]) $(id).replaceChildren();
}
function step(i, state, note) {
  const li = $("live-steps").children[i];
  li.dataset.state = state;
  li.lastChild.textContent = note;
}

async function call(op, body) {
  const headers = { "Content-Type": "application/json" };
  const key = $("ibm-key").value.trim();
  const crn = $("ibm-crn").value.trim();
  const owner = $("live-owner").value.trim();
  if (key) headers["X-IBM-API-Key"] = key;
  if (crn) headers["X-IBM-CRN"] = crn;
  if (owner) headers["X-Nexus-Owner-Key"] = owner;
  const r = await fetch("/api/quantum", { method: "POST", headers, body: JSON.stringify({ op, ...body }) });
  const j = await r.json().catch(() => ({ ok: false, error: `Server answered ${r.status}` }));
  if (!j.ok) throw new Error(r.status === 401 ? "Add your IBM API key in the IBM Quantum box on this page, then run again." : j.error || `Server answered ${r.status}`);
  return j;
}

function drawCurve(s) {
  const [mid, B, C] = s.energy_curve.fit;
  const W = 640, H = 230, L = 62, R = 14, T = 16, D = 34;
  const lo = Math.min(...s.energy_curve.hartree, s.ground_state.measured_hartree) - 0.04;
  const hi = Math.max(...s.energy_curve.hartree, mid + Math.hypot(B, C)) + 0.04;
  const x = (t) => L + (t / (2 * Math.PI)) * (W - L - R);
  const y = (e) => T + ((hi - e) / (hi - lo)) * (H - T - D);
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Measured energy of caffeine for six trial settings, with the fitted curve");
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text) n.textContent = text;
    svg.append(n);
  };
  const label = { fill: "#8b97ab", "font-size": 12 };
  for (let e = Math.ceil(lo * 5) / 5; e < hi; e += 0.2) {
    add("line", { x1: L, x2: W - R, y1: y(e), y2: y(e), stroke: "#243040" });
    add("text", { ...label, x: L - 6, y: y(e) + 4, "text-anchor": "end" }, e.toFixed(1));
  }
  for (const d of [0, 60, 120, 180, 240, 300, 360]) add("text", { ...label, x: x((d * Math.PI) / 180), y: H - 16, "text-anchor": d === 360 ? "end" : "middle" }, `${d}°`);
  add("text", { ...label, x: (L + W) / 2, y: H - 2, "text-anchor": "middle" }, "trial setting");
  const path = Array.from({ length: 121 }, (_, i) => (i / 120) * 2 * Math.PI)
    .map((t, i) => `${i ? "L" : "M"}${x(t).toFixed(1)} ${y(mid + B * Math.cos(t) + C * Math.sin(t)).toFixed(1)}`).join("");
  add("path", { d: path, fill: "none", stroke: "#9ec4c8", "stroke-width": 2 });
  s.energy_curve.hartree.forEach((e, i) => add("circle", { cx: x(s.energy_curve.angles[i]), cy: y(e), r: 5, fill: "#7ee0c6" }));
  $("live-chart").replaceChildren(el("h3", "Energy measured on the chip (Hartree)"), svg, el("p", "Dots: hardware. Line: fitted curve. Its lowest point is caffeine's resting energy in this model.", "muted"));
}

function table(rows) {
  const t = el("table");
  const head = el("tr");
  for (const h of ["What was tested", "IBM result", "Compare with", "Rule"]) head.append(el("th", h));
  t.append(head);
  for (const [a, b, c, pass] of rows) {
    const tr = el("tr");
    tr.append(el("td", a), el("td", b), el("td", c), el("td", pass == null ? "Info" : pass ? "Pass" : "Miss", pass == null ? "" : pass ? "good" : "bad"));
    t.append(tr);
  }
  $("live-table").replaceChildren(t);
}

function rows(s) {
  const q = s.qsam_scaled;
  const out = [["QSAM message", `"${q.text}"`, `${q.bit_errors} bit errors of ${s.sent_bits.length}`, q.bit_errors === 0]];
  if (s.experiment === "caffeine") {
    const g = s.ground_state;
    const gap = (k, name) => out.push([name, `${s[k].measured_ev.toFixed(2)} ± ${s[k].standard_error.toFixed(2)} eV`, `${s[k].exact_model_ev.toFixed(2)} eV exact model`, s[k].pass]);
    gap("triplet", "Energy to the triplet state");
    gap("singlet", "Energy to the light-absorbing state");
    out.push(["Gap between the two", `${s.splitting.measured_ev.toFixed(2)} ± ${s.splitting.standard_error.toFixed(2)} eV`, "must be above 0", s.splitting.pass]);
    out.push(["Quality of the entangled states", `fidelity at least ${(100 * Math.min(s.entanglement.triplet_fidelity_at_least, s.entanglement.singlet_fidelity_at_least)).toFixed(1)}%`, "must beat 50%", s.entanglement.pass]);
    out.push(["Resting energy", `${g.measured_hartree.toFixed(4)} ± ${g.standard_error.toFixed(4)}`, `${g.exact_model_hartree.toFixed(4)} exact model`, null]);
    out.push(["Real caffeine in the lab", `${s.laboratory.absorption_ev.toFixed(2)} eV (${s.laboratory.absorption_nm} nm)`, "model is too simple to match", null]);
  } else {
    if (s.chsh) out.push(["CHSH entanglement", `${s.chsh.S} ± ${s.chsh.standard_error}`, "classical limit 2", s.chsh.pass]);
    if (s.mermin) out.push(["Mermin entanglement", `${s.mermin.M} ± ${s.mermin.standard_error}`, "classical limit 2", s.mermin.pass]);
    if (s.teleportation) out.push(["Teleportation", `${s.teleportation.average_fidelity}`, "classical limit 0.667", s.teleportation.pass]);
    out.push([`${s.ghz.qubits}-qubit GHZ state`, `at least ${s.ghz.fidelity_at_least}`, "must beat 0.5", s.ghz.pass]);
  }
  return out;
}

async function readIt(s, list) {
  const facts = list.map(([a, b, c, p]) => `- ${a}: ${b}; ${c}; ${p == null ? "information only" : p ? "PASS" : "MISS"}`).join("\n");
  const message = `You ran a real experiment on ${s.backend}, an IBM quantum computer. Job ${s.jobId}. Topic: ${NAMES[s.experiment] || NAMES.standard}.\nMeasured results:\n${facts}\nLimits: ${s.limits.join("; ")}.\nIn four short sentences, tell Joseph what you ran, what came back, what it means, and one limit. Use only these numbers. Do not claim a speedup or a medical result.`;
  // Waking QAI2 can take over a minute, longer than one request may last.
  let answer = null;
  for (let i = 0; i < 4 && !answer; i++) answer = await ask(message);
  if (!answer) throw new Error("QAI2 did not answer. The measured result above is still valid.");
  return answer;
}

async function ask(prompt) {
  try {
    const r = await fetch("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "nexus_chat", arguments: { prompt } } }),
    });
    const out = (await r.json()).result?.structuredContent;
    return out?.text ? { reply: out.text, model: out.model || "QAI2" } : null;
  } catch {
    return null;
  }
}

let busy = false;
async function run(jobId) {
  if (busy) return;
  busy = true;
  $("live-run").disabled = $("live-open").disabled = true;
  $("live-error").textContent = "";
  reset();
  ask("Say ready."); // QAI2 sleeps when idle; wake it while IBM works.
  let at = 0;
  try {
    let job = { jobId };
    if (jobId) {
      step(0, "done", "Skipped, opening a saved job");
      step(1, "done", jobId);
    } else {
      const level = $("live-level").value;
      step(0, "busy", `${NAMES[level]}. Reading today's calibration`);
      job = await call("experiment-start", { level, message: $("live-message").value, shots: Number($("live-shots").value), backend: $("ibm-backend").value.trim() || undefined });
      const q = job.pair || job.trio || job.chain;
      step(0, "done", `${job.circuits} circuits, ${job.shots_per_circuit} shots each, main qubits ${q.join(", ")}`);
      at = 1;
      step(1, "done", `${job.backend} accepted job ${job.jobId} at ${clock()}`);
      $("live-job").value = job.jobId;
    }
    at = 2;
    const began = Date.now();
    let s;
    for (;;) {
      s = await call("experiment-result", { jobId: job.jobId });
      const secs = Math.round((Date.now() - began) / 1000);
      if (/^completed$/i.test(s.status)) break;
      if (/cancel|fail|error/i.test(s.status)) throw new Error(`IBM ended the job: ${s.reason || s.status}`);
      step(2, "busy", `${s.backend}: ${s.status}, ${secs} s`);
      if (secs > 1800) throw new Error("Still in IBM's queue. Open this job ID again later.");
      await wait(4000);
    }
    step(2, "done", `Completed on ${s.backend}${s.usage?.quantum_seconds ? `, ${s.usage.quantum_seconds} s of chip time` : ""}`);
    at = 3;
    const list = rows(s);
    if (s.energy_curve) drawCurve(s);
    table(list);
    const rules = list.filter((r) => r[3] != null);
    step(3, "done", `${rules.filter((r) => r[3]).length} of ${rules.length} rules passed at ${clock()}`);
    window.nexusLiveResult = s;
    at = 4;
    step(4, "busy", "Sending the numbers to QAI2");
    const a = await readIt(s, list);
    step(4, "done", `Answered by ${a.model} at ${clock()}`);
    $("live-read").replaceChildren(el("h3", "QAI2's own words"), el("blockquote", a.reply), el("p", "QAI2 is a language model and can misread. The table is the measured record.", "muted"));
  } catch (e) {
    step(at, "failed", "Stopped");
    $("live-error").textContent = e.message;
  } finally {
    busy = false;
    $("live-run").disabled = $("live-open").disabled = false;
  }
}

reset();
$("live-run").onclick = () => run();
$("live-open").onclick = () => {
  const id = $("live-job").value.trim();
  if (id) run(id);
  else $("live-error").textContent = "Enter a job ID first.";
};
