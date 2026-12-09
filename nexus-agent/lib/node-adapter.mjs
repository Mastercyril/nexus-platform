/** Adapt a Node request (Vercel) to the Web handler and write the response back. */

/** @param {import("node:http").IncomingMessage} req */
export async function nodeToRequest(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(key, item);
    else headers.set(key, String(value));
  }
  /** @type {Buffer | string | undefined} */
  let body;
  if (req.method !== "GET" && req.method !== "HEAD") {
    if (req.body == null) {
      const chunks = [];
      for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const joined = Buffer.concat(chunks);
      body = joined.length ? joined : undefined;
    } else if (typeof req.body === "string" || Buffer.isBuffer(req.body)) {
      body = req.body.length ? req.body : undefined;
    } else {
      body = JSON.stringify(req.body);
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
    }
  }
  return new Request(`${proto}://${host}${req.url}`, { method: req.method, headers, body });
}

/** @param {import("node:http").ServerResponse} res @param {Response} response */
export async function sendNode(res, response) {
  res.statusCode = response.status;
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    res.setHeader(key, value);
  });
  if (cookies.length) res.setHeader("set-cookie", cookies);
  res.end(Buffer.from(await response.arrayBuffer()));
}

/** @param {import("node:http").IncomingMessage} req @param {import("node:http").ServerResponse} res @param {(req: Request) => Promise<Response>} handle */
export async function delegate(req, res, handle) {
  try {
    const request = await nodeToRequest(req);
    const response = await handle(request);
    await sendNode(res, response);
  } catch {
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "Nexus Agent failed" }));
  }
}
