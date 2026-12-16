type ConnectorDef = { id: string; name: string; keyLabel: string; hint: string; extraLabel?: string };
// The catalog is plain JS so the API and this page share one list.
// @ts-expect-error catalog.mjs has a sibling declaration the bundler resolves.
import { CONNECTORS as catalogRows } from "../catalog.mjs";
const CONNECTORS = catalogRows as ConnectorDef[];

const STORE = "nexus.connectors.v1";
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
    window.opener.postMessage({ type: "nexus-connectors", connectors: summary }, "*");
  }
}

function render() {
  const item = CONNECTORS.find((row) => row.id === focus) || CONNECTORS[0];
  const bag = saved[item.id] || {};
  app!.innerHTML = `
    <main>
      <h1>Nexus Connectors</h1>
      <p>Each account is yours. Tokens stay in this browser and are not written to the server log.</p>
      <div class="grid" id="chips"></div>
      <form id="form">
        <h2>${item.name}</h2>
        <p>${item.hint}</p>
        ${item.extraLabel ? `<label>${item.extraLabel}</label><input name="extra" value="${escapeAttr(bag.extra || "")}" />` : ""}
        <label>${item.keyLabel}</label>
        <input name="key" type="password" autocomplete="off" placeholder="Paste a token to replace the saved one" />
        <div class="row">
          <button type="submit">Save on this device</button>
          <button type="button" id="check">Check</button>
          <button type="button" id="forget">Forget</button>
          <a href="/">Nexus</a>
        </div>
      </form>
      <p id="note">${bag.key ? "A token is saved on this device." : "Nothing saved for this account yet."}</p>
    </main>`;
  const chips = document.querySelector("#chips");
  for (const row of CONNECTORS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `chip${row.id === focus ? " on" : ""}`;
    button.textContent = `${row.name}${saved[row.id]?.key ? " · on" : ""}`;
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
}

function escapeAttr(value: string) {
  return value.replace(/[&"]/g, (ch) => (ch === "&" ? "&amp;" : "&quot;"));
}

render();
