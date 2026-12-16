type ConnectorDef = { id: string; name: string; keyLabel: string; hint: string; extraLabel?: string };
// The catalog is plain JS so the API and this page share one list.
// @ts-expect-error catalog.mjs has a sibling declaration the bundler resolves.
import { CONNECTORS as catalogRows } from "../catalog.mjs";
const CONNECTORS = catalogRows as ConnectorDef[];

const NEXUS_ORIGIN = "https://nexus-platform-nexus-1b3b.vercel.app";
const STORE = "nexus.connectors.v1";
const GOOGLE_SESSION = "nexus.google.session";
type Saved = Record<string, { key?: string; extra?: string }>;

const app = document.querySelector("#app");
if (!app) throw new Error("missing app");

const style = document.createElement("style");
style.textContent = `
  :root { color-scheme: dark; }
  body { margin: 0; font: 15px/1.45 system-ui, sans-serif; background: #07080c; color: #e8eef8; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 28px; margin: 0 0 8px; }
  p { color: #8b97ab; }
  button, input, a { font: inherit; }
  .grid { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }
  .chip { border: 1px solid #243040; background: #10141a; color: #e8eef8; border-radius: 999px; padding: 8px 12px; cursor: pointer; }
  .chip.on { border-color: #7ee0c6; color: #7ee0c6; }
  label { display: block; margin: 10px 0 4px; color: #8b97ab; font-size: 12px; }
  input { width: 100%; box-sizing: border-box; background: #0b0f14; color: #e8eef8; border: 1px solid #243040; border-radius: 8px; padding: 10px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
  .row button, .row a { border-radius: 8px; padding: 9px 12px; border: 1px solid #243040; background: #151b22; color: #e8eef8; text-decoration: none; cursor: pointer; }
  #note { min-height: 1.2em; color: #7ee0c6; }
`;
document.head.append(style);

let focus = CONNECTORS[0].id;
const saved = load();

function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "{}") as Saved;
  } catch {
    return {};
  }
}

function persist(next: Saved) {
  localStorage.setItem(STORE, JSON.stringify(next));
  Object.assign(saved, next);
  for (const key of Object.keys(saved)) if (!(key in next)) delete saved[key];
  announce();
  render();
}

function announce() {
  const summary = CONNECTORS.filter((item) => saved[item.id]?.key || saved[item.id]?.extra).map((item) => ({
    id: item.id,
    name: item.name,
    extra: saved[item.id]?.extra || "",
    connected: Boolean(saved[item.id]?.key),
  }));
  if (window.opener) {
    window.opener.postMessage({ type: "nexus-connectors", connectors: summary }, NEXUS_ORIGIN);
  }
}

const DEFAULT_GOOGLE_CLIENT_ID = "529808486254-hjm098rdl2f2ttsbrl8v8srclltbcntb.apps.googleusercontent.com";

function googleClientId() {
  const chosen = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();
  return chosen || DEFAULT_GOOGLE_CLIENT_ID;
}

function googleToken() {
  try {
    return sessionStorage.getItem(GOOGLE_SESSION) || "";
  } catch {
    return "";
  }
}

function render() {
  const item = CONNECTORS.find((row) => row.id === focus) || CONNECTORS[0];
  const bag = saved[item.id] || {};
  const workspace = item.id === "google-workspace";
  const clientId = googleClientId();
  const signedIn = Boolean(googleToken());
  const workspaceBody = !clientId
    ? `<p>Google Workspace is ready for a Google OAuth Client ID. Drive, Gmail, Calendar, Docs, and Sheets stay off until that ID is set. Nothing here is an error.</p>`
    : `<p>${signedIn ? "Signed in for this browser session. The token is not saved on a server." : "Connect Drive, Gmail, Calendar, Docs, and Sheets. Read-only. The token stays in this browser."}</p>
        <div class="row">
          ${signedIn ? `<button type="button" id="g-disconnect">Disconnect</button>` : `<button type="button" id="g-connect">Connect Google Workspace</button>`}
          <a href="${NEXUS_ORIGIN}">Nexus</a>
        </div>`;
  app!.innerHTML = `
    <main>
      <h1>Nexus Connectors</h1>
      <p>Each account is yours. Tokens stay in this browser and are not written to the server log.</p>
      <div class="grid" id="chips"></div>
      ${workspace ? `<section><h2>${item.name}</h2>${workspaceBody}<p id="note"></p></section>` : `<form id="form">
        <h2>${item.name}</h2>
        <p>${item.hint}</p>
        ${item.extraLabel ? `<label>${item.extraLabel}</label><input name="extra" value="${escapeAttr(bag.extra || "")}" />` : ""}
        <label>${item.keyLabel}</label>
        <input name="key" type="password" autocomplete="off" placeholder="Paste a token to replace the saved one" />
        <div class="row">
          <button type="submit">Save on this device</button>
          <button type="button" id="check">Check</button>
          <button type="button" id="forget">Forget</button>
          <a href="${NEXUS_ORIGIN}">Nexus</a>
        </div>
      </form>
      <p id="note">${bag.key ? "A token is saved on this device." : "Nothing saved for this account yet."}</p>`}
    </main>`;
  const chips = document.querySelector("#chips");
  for (const row of CONNECTORS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `chip${row.id === focus ? " on" : ""}`;
    button.textContent = `${row.name}${row.id === "google-workspace" ? (googleToken() ? " · on" : "") : saved[row.id]?.key ? " · on" : ""}`;
    button.onclick = () => {
      focus = row.id;
      render();
    };
    chips?.append(button);
  }
  document.querySelector("#form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const key = String(data.get("key") || bag.key || "");
    const extra = String(data.get("extra") || "");
    const next = { ...saved, [item.id]: { key, extra } };
    persist(next);
    const note = document.querySelector("#note");
    if (note) note.textContent = "Saved on this device.";
  });
  document.querySelector("#forget")?.addEventListener("click", () => {
    const next = { ...saved };
    delete next[item.id];
    persist(next);
  });
  document.querySelector("#check")?.addEventListener("click", () => {
    const note = document.querySelector("#note");
    if (note) note.textContent = saved[item.id]?.key ? `${item.name} is saved on this device.` : "Save a token first.";
  });
  document.querySelector("#g-connect")?.addEventListener("click", () => {
    void connectWorkspace();
  });
  document.querySelector("#g-disconnect")?.addEventListener("click", () => {
    disconnectWorkspace();
  });
}

const WORKSPACE_SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/documents.readonly",
  "https://www.googleapis.com/auth/spreadsheets.readonly",
].join(" ");

function loadGis() {
  const google = (window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google;
  if (google?.accounts?.oauth2) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google sign-in did not load."));
    document.head.appendChild(script);
  });
}

async function connectWorkspace() {
  const clientId = googleClientId();
  const note = document.querySelector("#note");
  if (!clientId) {
    if (note) note.textContent = "Google Workspace is ready for a Google OAuth Client ID.";
    return;
  }
  try {
    await loadGis();
    const google = (window as unknown as { google: { accounts: { oauth2: { initTokenClient: (config: unknown) => { requestAccessToken: () => void } } } } }).google;
    const token = await new Promise<string>((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: WORKSPACE_SCOPES,
        callback: (response: { access_token?: string; error?: string }) => {
          if (response.access_token) resolve(response.access_token);
          else reject(new Error("Google did not grant access."));
        },
      });
      client.requestAccessToken();
    });
    sessionStorage.setItem(GOOGLE_SESSION, token);
    if (window.opener) window.opener.postMessage({ type: "nexus-google", token }, NEXUS_ORIGIN);
    render();
  } catch {
    if (note) note.textContent = "Google sign-in did not finish. The account stays disconnected.";
  }
}

function disconnectWorkspace() {
  const token = googleToken();
  try {
    sessionStorage.removeItem(GOOGLE_SESSION);
  } catch {
    /* already clear */
  }
  const google = (window as unknown as { google?: { accounts?: { oauth2?: { revoke?: (token: string) => void } } } }).google;
  if (token && google?.accounts?.oauth2?.revoke) {
    try {
      google.accounts.oauth2.revoke(token);
    } catch {
      /* local copy is already gone */
    }
  }
  if (window.opener) window.opener.postMessage({ type: "nexus-google", disconnected: true }, NEXUS_ORIGIN);
  render();
}

function escapeAttr(value: string) {
  return value.replace(/[&"]/g, (ch) => (ch === "&" ? "&amp;" : "&quot;"));
}

render();
