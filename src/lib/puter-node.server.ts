import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createContext, runInContext } from "node:vm";
import type { Puter } from "@heyputer/puter.js";

const require = createRequire(import.meta.url);
let bundle: string | undefined;

/**
 * Puter.js 2.6.5's official Node initializer loads the browser-neutral SDK bundle
 * into a VM. Its unrelated browser-login helper eagerly requires ESM-only `open`,
 * which fails with ERR_REQUIRE_ESM in the deployed runtime. Load the same shipped
 * SDK bundle without that CLI helper; no SDK implementation or API is replaced.
 */
export function initPuterMedia(token: string): Puter {
  bundle ??= readFileSync(require.resolve("@heyputer/puter.js/dist/puter.cjs"), "utf8");
  const globals: Record<string, unknown> = {};
  for (const name of Object.getOwnPropertyNames(globalThis)) {
    try { globals[name] = (globalThis as unknown as Record<string, unknown>)[name]; } catch { /* inaccessible host getter */ }
  }
  // Opt out before construction: no identity probes or filesystem sockets.
  globals.puter_socket_enabled = false;
  globals.globalThis = globals;
  const context = createContext(globals);
  runInContext(bundle, context);
  const puter = globals.puter as Puter;
  puter.setAuthToken(token);
  return puter;
}
