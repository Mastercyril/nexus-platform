import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { handleApi } from "./lib/handlers.mjs";

function apiPlugin(): Plugin {
  return {
    name: "nexus-agent-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url || "").split("?", 1)[0] || "";
        if (!path.startsWith("/api/")) {
          next();
          return;
        }
        try {
          const method = (req.method || "GET").toUpperCase();
          const chunks: Buffer[] = [];
          if (method !== "GET" && method !== "HEAD") {
            for await (const chunk of req) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
          }
          const body = Buffer.concat(chunks);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value == null) continue;
            if (Array.isArray(value)) for (const item of value) headers.append(key, item);
            else headers.set(key, String(value));
          }
          const host = req.headers.host || "127.0.0.1:4173";
          const request = new Request(`http://${host}${req.url}`, {
            method,
            headers,
            body: method === "GET" || method === "HEAD" || body.length === 0 ? undefined : body,
          });
          const response = await handleApi(request);
          res.statusCode = response.status;
          const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
          response.headers.forEach((value, key) => {
            if (key.toLowerCase() === "set-cookie") return;
            res.setHeader(key, value);
          });
          if (cookies.length) res.setHeader("set-cookie", cookies);
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          console.error(err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ ok: false, error: "Nexus Agent failed" }));
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), apiPlugin()],
  server: { host: "0.0.0.0", port: 4173, strictPort: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true },
});
