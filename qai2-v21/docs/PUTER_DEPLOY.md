# Puter deploy — QAI2 XO Alpha standalone (analog)

Live site checked 2026-10-02: https://13thchamber.puter.site/#chat and #quantum both load **QAI Playground — AI Command Center**. Hash routes do not yet mount this standalone surface. Sign-in is optional on the playground. This overlay is classical analog code. It does not submit IBM jobs and is not a 100B pretrain.

## Files to copy

From this package:

- `puter/index.html` → site root `index.html` (or a subpath you do not want to overwrite the playground with)
- `js/qtoken.js` → site root `qtoken.js` (the HTML loads `qtoken.js` beside itself, not `js/qtoken.js`)

`puter/qtoken.js` is the same codec as `js/qtoken.js`. Either copy is fine. Keep them beside `index.html`.

## Puter.com steps (signed-in owner)

1. Open https://puter.com and sign in as the 13th Chamber site owner.
2. Open the hosted site `13thchamber.puter.site`.
3. If you must keep the current Playground, do **not** replace its root `index.html`. Upload this pair to a subfolder, for example `/xo/`:
   - `/xo/index.html`
   - `/xo/qtoken.js`
   Then open `https://13thchamber.puter.site/xo/#chat` and `.../xo/#quantum`.
4. If you intend this surface to own the hash routes, back up the current playground `index.html`, then upload `puter/index.html` as root `index.html` and `qtoken.js` next to it. Reload `#chat` and `#quantum`.
5. Confirm the page title becomes **QAI2 XO Alpha — Puter Surface** and the footer states analog / not a live IBM job.
6. In `#chat`, send a short prompt. Expect a local Q-Token / QAS / R line, then Puter.js generation if the cloud SDK is signed in. Offline fallback is the analog echo, not Ollama, unless the playground worker is wired separately.
7. In `#quantum`, encode a short string. Confirm OpenQASM contains `NOT A LIVE IBM JOB` and bit roundtrip matches.

## What this does not do

- Does not bake `ollama create` tags (needs local Ollama + `llama3.2`).
- Does not call IBM Quantum.
- Does not claim SCORE/ESCORT hardware speedups from this page; those remain named published analogs.
