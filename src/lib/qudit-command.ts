import { runQudit } from "../../api/_lib/qudit.mjs";

/** Browser-only command. No credentials, model requests or quantum submissions. */
export function quditCommand(query: string) {
  const input = query.slice(6).trim();
  try {
    const request = /^\d+$/.test(input)
      ? {
          d: Number(input),
          registers: 2,
          gates: [{ op: "F" }, { op: "SUM" }],
        }
      : JSON.parse(input);
    const result = runQudit(request);
    const summary =
      "Simulated " +
      result.registers +
      " logical register(s) of dimension " +
      result.d +
      " on " +
      result.qubits +
      " binary qubits. No hardware job was submitted.";
    const lines = result.outcomes
      .filter((row) => row.probability > 1e-12)
      .map(
        (row) =>
          row.level.join(", ") +
          "  |  " +
          row.bits +
          "  |  " +
          (row.probability * 100).toFixed(5) +
          "%",
      );
    const obs = result.observed;
    const content = [
      summary,
      result.unused + " unused binary states. Register 0 is the low-order group.",
      "Levels  |  Gray bits  |  Probability\n\n```text\n" + lines.join("\n") + "\n```",
      obs
        ? "Supplied counts: " +
          obs.leaked +
          " of " +
          obs.shots +
          " shots outside the code space (" +
          (100 * obs.leakage).toFixed(3) +
          "%). Source not verified."
        : "",
      "OpenQASM 3 before hardware-specific transpilation (" +
        result.instructionCount +
        " instructions)",
      "```qasm\n" + result.qasm + "\n```",
    ]
      .filter(Boolean)
      .join("\n\n");
    return { summary, content };
  } catch (error) {
    const summary = "Use /qudit followed by a dimension from 3 through 9, or a JSON circuit.";
    return {
      summary,
      content:
        (error instanceof RangeError ? error.message + ". " : "") +
        summary +
        '\n\nTry `/qudit 3` or `/qudit {"d":5,"initial":[1],"gates":[{"op":"X"},{"op":"F"}]}`.',
    };
  }
}
