// @ts-nocheck
/**
 * Small statevector simulator. Up to 10 qubits.
 * Qubit 0 is the least-significant bit. Measurement probabilities are |amplitude|².
 */
export const MAX_QUBITS = 10;
const C0 = { re: 0, im: 0 };
function cadd(a, b) {
    return { re: a.re + b.re, im: a.im + b.im };
}
function cmul(a, b) {
    return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}
function cscale(a, s) {
    return { re: a.re * s, im: a.im * s };
}
function mag2(a) {
    return a.re * a.re + a.im * a.im;
}
function rx(theta) {
    const c = Math.cos(theta / 2);
    const s = Math.sin(theta / 2);
    return [
        [{ re: c, im: 0 }, { re: 0, im: -s }],
        [{ re: 0, im: -s }, { re: c, im: 0 }],
    ];
}
function ry(theta) {
    const c = Math.cos(theta / 2);
    const s = Math.sin(theta / 2);
    return [
        [{ re: c, im: 0 }, { re: -s, im: 0 }],
        [{ re: s, im: 0 }, { re: c, im: 0 }],
    ];
}
function rz(theta) {
    const c = Math.cos(theta / 2);
    const s = Math.sin(theta / 2);
    return [
        [{ re: c, im: -s }, C0],
        [C0, { re: c, im: s }],
    ];
}
const H = 1 / Math.sqrt(2);
const MAT = {
    h: [
        [{ re: H, im: 0 }, { re: H, im: 0 }],
        [{ re: H, im: 0 }, { re: -H, im: 0 }],
    ],
    x: [
        [C0, { re: 1, im: 0 }],
        [{ re: 1, im: 0 }, C0],
    ],
    y: [
        [C0, { re: 0, im: -1 }],
        [{ re: 0, im: 1 }, C0],
    ],
    z: [
        [{ re: 1, im: 0 }, C0],
        [C0, { re: -1, im: 0 }],
    ],
    s: [
        [{ re: 1, im: 0 }, C0],
        [C0, { re: 0, im: 1 }],
    ],
    t: [
        [{ re: 1, im: 0 }, C0],
        [C0, { re: Math.SQRT1_2, im: Math.SQRT1_2 }],
    ],
};
function blank(n) {
    const state = Array.from({ length: 1 << n }, () => ({ ...C0 }));
    state[0] = { re: 1, im: 0 };
    return state;
}
function apply1(state, q, m) {
    const bit = 1 << q;
    const next = state.map(() => ({ ...C0 }));
    for (let i = 0; i < state.length; i++) {
        if (i & bit)
            continue;
        const i1 = i | bit;
        const a0 = state[i];
        const a1 = state[i1];
        next[i] = cadd(cmul(m[0][0], a0), cmul(m[0][1], a1));
        next[i1] = cadd(cmul(m[1][0], a0), cmul(m[1][1], a1));
    }
    return next;
}
function applyControlled(state, control, target, kind) {
    const cb = 1 << control;
    const tb = 1 << target;
    const next = state.map(() => ({ ...C0 }));
    for (let i = 0; i < state.length; i++) {
        if (i & cb) {
            if (kind === "cnot") {
                const j = i ^ tb;
                next[j] = cadd(next[j], state[i]);
                continue;
            }
            if (i & tb) {
                next[i] = cscale(state[i], -1);
                continue;
            }
        }
        next[i] = cadd(next[i], state[i]);
    }
    return next;
}
function applySwap(state, a, b) {
    const ba = 1 << a;
    const bb = 1 << b;
    const next = state.map((amp) => ({ ...amp }));
    for (let i = 0; i < state.length; i++) {
        if ((i & ba) && !(i & bb)) {
            const j = i ^ ba ^ bb;
            const tmp = next[i];
            next[i] = next[j];
            next[j] = tmp;
        }
    }
    return next;
}
function applyCCX(state, c1, c2, target) {
    const b1 = 1 << c1;
    const b2 = 1 << c2;
    const bt = 1 << target;
    const next = state.map((amp) => ({ ...amp }));
    for (let i = 0; i < state.length; i++) {
        if ((i & b1) && (i & b2) && !(i & bt)) {
            const j = i | bt;
            const tmp = next[i];
            next[i] = next[j];
            next[j] = tmp;
        }
    }
    return next;
}
function applyCP(state, control, target, theta) {
    const bc = 1 << control;
    const bt = 1 << target;
    const phase = { re: Math.cos(theta), im: Math.sin(theta) };
    return state.map((amp, i) => ((i & bc) && (i & bt) ? cmul(amp, phase) : { ...amp }));
}
function qubitOf(op) {
    const q = op.q ?? op.target;
    if (!Number.isInteger(q))
        throw new Error(`${op.gate} needs a qubit`);
    return q;
}
function matrixFor(op) {
    const gate = op.gate;
    if (gate === "rx")
        return rx(op.theta || 0);
    if (gate === "ry")
        return ry(op.theta || 0);
    if (gate === "rz")
        return rz(op.theta || 0);
    return MAT[gate] || null;
}
export function bitstring(n, index) {
    return index.toString(2).padStart(n, "0");
}
export function simulate(n, ops) {
    if (!Number.isInteger(n) || n < 1 || n > MAX_QUBITS) {
        throw new Error(`Use 1 to ${MAX_QUBITS} qubits`);
    }
    let state = blank(n);
    for (const raw of ops || []) {
        const gate = String(raw.gate || "").toLowerCase();
        if (gate === "measure" || gate === "barrier" || gate === "id" || gate === "reset")
            continue;
        const op = { ...raw, gate };
        if (gate === "cnot" || gate === "cx" || gate === "cz") {
            const control = Number(op.control);
            const target = qubitOf(op);
            if (![control, target].every((i) => Number.isInteger(i) && i >= 0 && i < n) || control === target) {
                throw new Error(`${gate} needs two different qubits`);
            }
            state = applyControlled(state, control, target, gate === "cz" ? "cz" : "cnot");
            continue;
        }
        if (gate === "swap") {
            const a = qubitOf(op);
            const b = Number(op.target ?? op.control);
            if (![a, b].every((i) => Number.isInteger(i) && i >= 0 && i < n) || a === b)
                throw new Error("swap needs two qubits");
            state = applySwap(state, a, b);
            continue;
        }
        if (gate === "ccx" || gate === "toffoli") {
            const controls = op.controls?.length === 2 ? op.controls : [Number(op.control), Number(op.controls?.[0])];
            const target = qubitOf(op);
            const [c1, c2] = controls.map(Number);
            if (![c1, c2, target].every((i) => Number.isInteger(i) && i >= 0 && i < n))
                throw new Error("ccx needs three qubits");
            if (new Set([c1, c2, target]).size !== 3)
                throw new Error("ccx needs three different qubits");
            state = applyCCX(state, c1, c2, target);
            continue;
        }
        if (gate === "cp" || gate === "cphase" || gate === "cu1" || gate === "crz") {
            const control = Number(op.control);
            const target = qubitOf(op);
            const theta = gate === "crz" ? op.theta || 0 : op.theta || 0;
            if (![control, target].every((i) => Number.isInteger(i) && i >= 0 && i < n) || control === target) {
                throw new Error("cp needs two qubits");
            }
            state = applyCP(state, control, target, theta);
            continue;
        }
        const m = matrixFor(op);
        if (!m)
            throw new Error(`Unknown gate ${gate}`);
        const q = qubitOf(op);
        if (q < 0 || q >= n)
            throw new Error(`${gate} qubit out of range`);
        state = apply1(state, q, m);
    }
    const raw = state.map(mag2);
    const norm = raw.reduce((s, p) => s + p, 0) || 1;
    return { probabilities: raw.map((p) => p / norm) };
}
export function shotCounts(probabilities, shots = 1024) {
    const n = Math.round(Math.log2(probabilities.length));
    const rows = probabilities.map((p, i) => ({ bit: bitstring(n, i), p, count: Math.round(p * shots) }));
    const drift = shots - rows.reduce((s, row) => s + row.count, 0);
    if (rows.length && drift) {
        let idx = 0;
        for (let i = 1; i < rows.length; i++)
            if (rows[i].p > rows[idx].p)
                idx = i;
        rows[idx].count += drift;
    }
    return rows.filter((row) => row.count > 0 || row.p > 1e-8);
}
export function toOpenQASM(n, ops) {
    const lines = ["OPENQASM 2.0;", 'include "qelib1.inc";', `qreg q[${n}];`, `creg c[${n}];`];
    for (const op of ops) {
        const gate = op.gate.toLowerCase();
        const q = op.q ?? op.target ?? 0;
        if (gate === "cnot" || gate === "cx")
            lines.push(`cx q[${op.control}],q[${q}];`);
        else if (gate === "cz")
            lines.push(`cz q[${op.control}],q[${q}];`);
        else if (gate === "swap")
            lines.push(`swap q[${q}],q[${op.target ?? op.control}];`);
        else if (gate === "ccx" || gate === "toffoli") {
            const c1 = op.controls?.[0] ?? op.control;
            const c2 = op.controls?.[1];
            lines.push(`ccx q[${c1}],q[${c2}],q[${q}];`);
        }
        else if (gate === "cp" || gate === "cphase" || gate === "crz" || gate === "cu1") {
            lines.push(`cp(${fmt(op.theta || 0)}) q[${op.control}],q[${q}];`);
        }
        else if (gate === "rx" || gate === "ry" || gate === "rz")
            lines.push(`${gate}(${fmt(op.theta || 0)}) q[${q}];`);
        else if (gate !== "measure")
            lines.push(`${gate} q[${q}];`);
    }
    lines.push("measure q -> c;");
    return lines.join("\n");
}
function fmt(n) {
    const x = Math.abs(n) < 1e-12 ? 0 : n;
    return String(+x.toFixed(6));
}
function pack(n, ops, label) {
    return { n, ops, label, qasm: toOpenQASM(n, ops) };
}
export function bellCircuit() {
    return pack(2, [
        { gate: "h", q: 0 },
        { gate: "cx", control: 0, q: 1 },
    ], "Bell");
}
export function ghzCircuit(n = 3) {
    const qubits = Math.max(2, Math.min(MAX_QUBITS, n));
    const ops = [{ gate: "h", q: 0 }];
    for (let i = 1; i < qubits; i++)
        ops.push({ gate: "cx", control: 0, q: i });
    return pack(qubits, ops, `GHZ(${qubits})`);
}
export function hadamardCircuit() {
    return pack(1, [{ gate: "h", q: 0 }], "Hadamard");
}
export function grover2Circuit() {
    return pack(2, [
        { gate: "h", q: 0 },
        { gate: "h", q: 1 },
        { gate: "cz", control: 0, q: 1 },
        { gate: "h", q: 0 },
        { gate: "h", q: 1 },
        { gate: "x", q: 0 },
        { gate: "x", q: 1 },
        { gate: "cz", control: 0, q: 1 },
        { gate: "x", q: 0 },
        { gate: "x", q: 1 },
        { gate: "h", q: 0 },
        { gate: "h", q: 1 },
    ], "Grover |11>");
}
export function qftCircuit(n = 2) {
    const qubits = Math.max(1, Math.min(6, n));
    const ops = [];
    for (let j = 0; j < qubits; j++) {
        ops.push({ gate: "h", q: j });
        for (let k = j + 1; k < qubits; k++) {
            ops.push({ gate: "cp", control: k, q: j, theta: Math.PI / 2 ** (k - j) });
        }
    }
    for (let i = 0; i < Math.floor(qubits / 2); i++) {
        ops.push({ gate: "swap", q: i, target: qubits - 1 - i });
    }
    return pack(qubits, ops, `QFT(${qubits})`);
}
export function teleportCircuit() {
    return pack(3, [
        { gate: "x", q: 0 },
        { gate: "h", q: 1 },
        { gate: "cx", control: 1, q: 2 },
        { gate: "cx", control: 0, q: 1 },
        { gate: "h", q: 0 },
    ], "Teleport |1>");
}
function clampInt(value, min, max) {
    if (!Number.isFinite(value))
        return min;
    return Math.max(min, Math.min(max, Math.round(value)));
}
export function circuitFromQuestion(text) {
    const t = String(text || "");
    if (/\bbell\b/i.test(t))
        return bellCircuit();
    const ghz = t.match(/\bghz\b(?:\s*\(?\s*(\d+)\s*\)?)?/i);
    if (ghz)
        return ghzCircuit(clampInt(Number(ghz[1] || 3), 2, MAX_QUBITS));
    if (/\bgrover\b/i.test(t))
        return grover2Circuit();
    const qft = t.match(/\bqft\b(?:\s*\(?\s*(\d+)\s*\)?)?/i);
    if (qft)
        return qftCircuit(clampInt(Number(qft[1] || 2), 1, 6));
    if (/\bteleport/i.test(t))
        return teleportCircuit();
    if (/\bhadamard\b|\bh gate\b|\bone qubit\b|\bsingle qubit\b/i.test(t))
        return hadamardCircuit();
    return null;
}
function evalAngle(raw) {
    const s = raw.trim().replace(/π/g, "pi").replace(/\s+/g, "");
    if (!/^[-+*/().\dpi]+$/i.test(s) || s.length > 48)
        throw new Error("angle");
    const js = s.replace(/pi/gi, "Math.PI");
    const value = Function(`"use strict"; return (${js});`)();
    if (typeof value !== "number" || !Number.isFinite(value))
        throw new Error("angle");
    return value;
}
function parseQasm(text) {
    if (!/openqasm|qreg\s+q\[|qubit\s*\[|q\[/i.test(text))
        return null;
    let n = 0;
    const sized = text.match(/qreg\s+q\s*\[\s*(\d+)\s*\]/i) || text.match(/qubit\s*\[\s*(\d+)\s*\]/i);
    if (sized)
        n = Number(sized[1]);
    const ops = [];
    const lines = text.replace(/\/\*[\s\S]*?\*\//g, "\n").split(/[;\n]/);
    for (const rawLine of lines) {
        const line = rawLine.replace(/\/\/.*$/, "").trim();
        if (!line)
            continue;
        let m = line.match(/^(h|x|y|z|s|t)\s+q\[(\d+)\]/i);
        if (m) {
            ops.push({ gate: m[1].toLowerCase(), q: Number(m[2]) });
            n = Math.max(n, Number(m[2]) + 1);
            continue;
        }
        m = line.match(/^(rx|ry|rz)\(\s*([^)]+?)\s*\)\s+q\[(\d+)\]/i);
        if (m) {
            ops.push({ gate: m[1].toLowerCase(), q: Number(m[3]), theta: evalAngle(m[2]) });
            n = Math.max(n, Number(m[3]) + 1);
            continue;
        }
        m = line.match(/^(cx|cnot|cz|swap)\s+q\[(\d+)\]\s*,\s*q\[(\d+)\]/i);
        if (m) {
            const gate = m[1].toLowerCase() === "cnot" ? "cx" : m[1].toLowerCase();
            const a = Number(m[2]);
            const b = Number(m[3]);
            if (gate === "swap")
                ops.push({ gate, q: a, target: b });
            else
                ops.push({ gate, control: a, q: b });
            n = Math.max(n, a + 1, b + 1);
            continue;
        }
        m = line.match(/^(ccx|toffoli)\s+q\[(\d+)\]\s*,\s*q\[(\d+)\]\s*,\s*q\[(\d+)\]/i);
        if (m) {
            const c1 = Number(m[2]);
            const c2 = Number(m[3]);
            const target = Number(m[4]);
            ops.push({ gate: "ccx", controls: [c1, c2], q: target });
            n = Math.max(n, c1 + 1, c2 + 1, target + 1);
            continue;
        }
        m = line.match(/^(cp|cphase|crz|cu1)\(\s*([^)]+?)\s*\)\s+q\[(\d+)\]\s*,\s*q\[(\d+)\]/i);
        if (m) {
            const a = Number(m[3]);
            const b = Number(m[4]);
            ops.push({ gate: "cp", control: a, q: b, theta: evalAngle(m[2]) });
            n = Math.max(n, a + 1, b + 1);
        }
    }
    if (!ops.length || n < 1 || n > MAX_QUBITS)
        return null;
    return pack(n, ops, "OpenQASM");
}
function parseJsonGates(text) {
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const blobs = [fence?.[1], text.match(/\{[\s\S]*"gates"[\s\S]*\}/)?.[0], text.match(/\[[\s\S]*"gate"[\s\S]*\]/)?.[0]].filter((item) => Boolean(item));
    for (const blob of blobs) {
        try {
            const parsed = JSON.parse(blob);
            const record = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
            const list = Array.isArray(parsed) ? parsed : record?.gates || record?.ops;
            if (!Array.isArray(list) || !list.length)
                continue;
            const ops = [];
            let n = Number(record?.n || record?.qubits || 0);
            for (const item of list) {
                if (!item || typeof item !== "object" || !item.gate)
                    continue;
                const gate = String(item.gate).toLowerCase();
                const op = {
                    gate,
                    q: item.q ?? item.target,
                    target: item.target,
                    control: item.control,
                    controls: item.controls,
                    theta: item.theta,
                };
                ops.push(op);
                for (const index of [op.q, op.target, op.control, ...(op.controls || [])]) {
                    if (Number.isInteger(index))
                        n = Math.max(n, Number(index) + 1);
                }
            }
            if (ops.length && n >= 1 && n <= MAX_QUBITS)
                return pack(n, ops, "JSON gates");
        }
        catch {
            /* try the next blob */
        }
    }
    return null;
}
export function parseCircuit(text) {
    return parseJsonGates(text) || parseQasm(text);
}
export function simulateCircuit(circuit, shots = 1024) {
    const { probabilities } = simulate(circuit.n, circuit.ops);
    const counts = shotCounts(probabilities, shots);
    const ranked = counts
        .map((row) => ({ bit: row.bit, p: probabilities[Number.parseInt(row.bit, 2)] }))
        .sort((a, b) => b.p - a.p);
    return {
        n: circuit.n,
        label: circuit.label,
        qasm: circuit.qasm,
        probabilities: ranked,
        counts: counts.filter((row) => row.count > 0).sort((a, b) => b.count - a.count).map((row) => ({ bit: row.bit, count: row.count })),
        shots,
    };
}
export function formatSimulation(result) {
    const lines = [
        "STATEVECTOR SIMULATION (real amplitudes, not a formula, not IBM)",
        `Circuit: ${result.label}. ${result.n} qubits. ${result.shots} ideal shots.`,
        "OpenQASM 2:",
        result.qasm,
        "Probabilities:",
    ];
    for (const row of result.probabilities.slice(0, 16))
        lines.push(`${row.bit} ${row.p.toFixed(6)}`);
    lines.push("Counts:");
    for (const row of result.counts.slice(0, 16))
        lines.push(`${row.bit} ${row.count}`);
    return lines.join("\n");
}
export function citeSimulation(reply, userText) {
    if (String(reply || "").includes("STATEVECTOR SIMULATION"))
        return reply;
    const circuit = parseCircuit(reply) || parseCircuit(userText) || circuitFromQuestion(userText) || circuitFromQuestion(reply);
    if (!circuit)
        return reply;
    try {
        return `${reply}\n\n${formatSimulation(simulateCircuit(circuit))}`.slice(0, 12000);
    }
    catch {
        return reply;
    }
}
