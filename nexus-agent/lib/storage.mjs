/**
 * Storage adapter. Production uses Vercel Blob (BLOB_READ_WRITE_TOKEN).
 * Local dev and tests use an in-memory map. Keys are opaque strings;
 * callers must already have scoped them to a user id.
 */

/** @typedef {{ get(key: string): Promise<string | null>, put(key: string, value: string): Promise<void>, del(key: string): Promise<void>, list(prefix: string): Promise<string[]> }} Storage */

/** @param {Map<string, string>=} seed */
export function memoryStorage(seed) {
  const rows = seed || new Map();
  return {
    async get(key) {
      return rows.has(key) ? /** @type {string} */ (rows.get(key)) : null;
    },
    async put(key, value) {
      rows.set(key, String(value));
    },
    async del(key) {
      rows.delete(key);
    },
    async list(prefix) {
      return [...rows.keys()].filter((key) => key.startsWith(prefix)).sort();
    },
  };
}

let devMemory;

/**
 * @param {Record<string, string | undefined>} env
 * @param {typeof fetch=} fetchImpl
 * @returns {Storage | null}
 */
export function createStorage(env, fetchImpl = fetch) {
  if (env.NEXUS_AGENT_STORAGE === "memory") {
    if (!devMemory) devMemory = memoryStorage();
    return devMemory;
  }
  const token = String(env.BLOB_READ_WRITE_TOKEN || "").trim();
  if (token) return blobStorage(token, fetchImpl);
  if (env.VERCEL) return null;
  if (!devMemory) devMemory = memoryStorage();
  return devMemory;
}

/**
 * @param {string} token
 * @param {typeof fetch=} fetchImpl
 * @returns {Storage}
 */
export function blobStorage(token, fetchImpl = fetch) {
  const headers = {
    Authorization: `Bearer ${token}`,
    "x-api-version": "13",
    "x-vercel-blob-access": "private",
  };

  function endpoint(query) {
    return `https://vercel.com/api/blob/?${query}`;
  }

  async function listExact(pathname) {
    const listed = await fetchImpl(endpoint(`prefix=${encodeURIComponent(pathname)}&limit=20`), {
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!listed.ok) return [];
    const data = await listed.json().catch(() => ({}));
    return (data.blobs || []).filter((blob) => blob.pathname === pathname || blob.pathname === `/${pathname}`);
  }

  return {
    async get(key) {
      const blobs = await listExact(key);
      if (!blobs.length) return null;
      blobs.sort((a, b) => String(b.uploadedAt || "").localeCompare(String(a.uploadedAt || "")));
      const res = await fetchImpl(blobs[0].url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return null;
      return res.text();
    },
    async put(key, value) {
      const res = await fetchImpl(endpoint(`pathname=${encodeURIComponent(key)}`), {
        method: "PUT",
        headers: {
          ...headers,
          "x-content-type": "application/json",
          "x-add-random-suffix": "0",
          "x-allow-overwrite": "1",
        },
        body: value,
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error("Blob storage rejected the write");
    },
    async del(key) {
      const existing = await listExact(key);
      for (const blob of existing) {
        await fetchImpl(blob.url, { method: "DELETE", headers, signal: AbortSignal.timeout(12000) }).catch(() => {});
      }
    },
    async list(prefix) {
      /** @type {string[]} */
      const keys = [];
      let cursor = "";
      for (let page = 0; page < 20; page += 1) {
        const query = new URLSearchParams({ prefix, limit: "1000" });
        if (cursor) query.set("cursor", cursor);
        const res = await fetchImpl(endpoint(query.toString()), {
          headers,
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new Error("Blob storage rejected the list");
        const data = await res.json().catch(() => ({}));
        for (const blob of data.blobs || []) {
          if (typeof blob.pathname === "string") keys.push(blob.pathname.replace(/^\//, ""));
        }
        if (!data.hasMore || !data.cursor) break;
        cursor = data.cursor;
      }
      return keys;
    },
  };
}
