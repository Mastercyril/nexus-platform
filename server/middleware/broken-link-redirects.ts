/**
 * Repair WordPress links that still point at old Nexus paths.
 * /qai2 → /   |  /game-studio → /game-maker/
 */
const MAP: Record<string, string> = {
  "/qai2": "/",
  "/qai2/": "/",
  "/game-studio": "/game-maker/",
  "/game-studio/": "/game-maker/",
  "/games": "/game-maker/",
  "/games/": "/game-maker/",
  "/nexus-ai": "/",
  "/nexus-ai/": "/",
};

interface RedirectEvent {
  url: URL;
  req: { method: string; headers: Headers };
}

export default async function brokenLinkRedirects(
  event: RedirectEvent,
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  const method = (event.req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return next();

  const path = event.url.pathname;
  const dest = MAP[path];
  if (!dest) return next();

  return new Response(null, {
    status: 302,
    headers: {
      location: dest,
      "cache-control": "no-store",
    },
  });
}
