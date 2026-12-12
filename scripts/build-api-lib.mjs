// Rebuilds api/_lib/*.mjs from the TypeScript sources in src/lib.
// Vercel runs api/*.js as plain Node, which cannot import .ts files, so the
// memory modules are bundled to .mjs and committed next to the functions.
// Run after editing any of those .ts files (no install needed):
//   node scripts/build-api-lib.mjs
import { execFileSync } from "node:child_process";
const targets = [
  ["src/lib/memory-api.ts", "api/_lib/memory-api.mjs"],
  ["src/lib/private-store.ts", "api/_lib/private-store.mjs"],
  ["src/lib/public-surface.ts", "api/_lib/public-surface.mjs"],
  ["src/lib/engines/wp-memory.ts", "api/_lib/wp-memory.mjs"],
];
for (const [entry, outfile] of targets) {
  execFileSync(
    "npx",
    ["--yes", "esbuild@0.24", entry, "--bundle", "--format=esm", "--platform=node", "--target=node20", "--external:@vercel/blob", `--outfile=${outfile}`, "--log-level=error"],
    { stdio: "inherit" },
  );
  console.log("built", outfile);
}
