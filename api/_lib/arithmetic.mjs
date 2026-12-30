import { runQLang } from "./qlang/index.mjs";

// Only fixed integer operands and a known operator reach the interpreter.
// Do not rewrite word problems, equations, explanations or approximate values.
export function checkedArithmetic(prompt) {
  const m = String(prompt)
    .trim()
    .match(
      /^(?:(?:what is|what's|calculate|compute|answer only:)\s+)?(\d{1,7})\s*(plus|minus|times|divided by|[+*/×÷-])\s*(\d{1,7})[?.]?$/i,
    );
  if (!m) return null;
  const op =
    { plus: "+", minus: "-", times: "*", "divided by": "/", "×": "*", "÷": "/" }[
      m[2].toLowerCase()
    ] ?? m[2];
  if (op === "/" && Number(m[3]) === 0) return null;
  const expression = Number(m[1]) + " " + op + " " + Number(m[3]);
  try {
    const { value } = runQLang(expression);
    return Number.isSafeInteger(value) ? { expression, value, engine: "qlang" } : null;
  } catch {
    return null;
  }
}
