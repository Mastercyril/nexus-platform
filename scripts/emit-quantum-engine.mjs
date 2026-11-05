// Erase types from the calculator modules the Node API imports.
// Node's stripper is enough: these files use only erasable TypeScript syntax.
// The browser build uses the TypeScript sources directly.
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const files = [
  ["quantum-calculator/src/engine.ts", "api/_lib/quantum-engine.js"],
  ["quantum-calculator/src/histogram.ts", "api/_lib/histogram.js"],
];

for (const [src, dest] of files) {
  const source = fs.readFileSync(src, "utf8");
  const out = stripTypeScriptTypes(source, { mode: "strip" });
  const banner = `// Generated from ${src} by scripts/emit-quantum-engine.mjs. Do not edit.\n`;
  fs.writeFileSync(dest, banner + out);
  process.stdout.write(`emitted ${dest}\n`);
}
