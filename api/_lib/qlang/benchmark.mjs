/** Generated from src/lib/qlang/benchmark.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
import { runQLang } from "./index.mjs";
export const BENCH_QLANG = `let s = 0
for i in 0..200 {
  s = s + i
}
s`;
export const BENCH_JS = `let s = 0;
for (let i = 0; i < 200; i++) {
  s = s + i;
}
s;`;
export function compactnessBenchmark() {
    const qlangChars = BENCH_QLANG.length;
    const jsChars = BENCH_JS.length;
    const t0 = performance.now();
    const result = runQLang(BENCH_QLANG);
    const qlangMs = performance.now() - t0;
    const t1 = performance.now();
    let jsValue = 0;
    for (let n = 0; n < 50; n++) {
        let s = 0;
        for (let i = 0; i < 200; i++)
            s += i;
        jsValue = s;
    }
    const jsMs = (performance.now() - t1) / 50;
    return {
        qlang_chars: qlangChars,
        js_chars: jsChars,
        compactness_ratio: Number((jsChars / Math.max(qlangChars, 1)).toFixed(3)),
        qlang_value: result.value,
        js_value: jsValue,
        qlang_ms: Number(qlangMs.toFixed(3)),
        js_ms: Number(jsMs.toFixed(3)),
        steps: result.steps,
        note: "Compactness compares source length. Speed is a local interpreter timing, not a hardware claim.",
    };
}
