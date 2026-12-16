# Nexus Agent v2.0.0 (13th Chamber LLC)

Manifest V3 browser extension for Nexus Agent, the QAI2 V18 assistant for desktop and phone. Plain JavaScript, no build step.

## Files
| File | Purpose |
|---|---|
| `manifest.json` | MV3 manifest: side panel, service worker, alarms, notifications, context menus, sandboxed preview page. |
| `background.js` | Service worker: opens the side panel (or a tab on browsers without one), injects page tools on demand, context menus, keyboard command, screenshot capture, and the scheduled task runner (`chrome.alarms` + `chrome.storage.local`). |
| `lib/brain.js` | Calls `POST {endpoint}/api/chat` with `{messages:[{role,content}], mode?}` and reads `{reply, engine, model, fallback_used}`. The server tries QAI2 first and then the free cloud backup. Also reads other common reply shapes, so a custom endpoint works. |
| `lib/voice.js` | Joseph voice: a free public voice-clone lane that uses the reference clip at `{endpoint}/face/voice/q-ref.wav`, the same lane the Nexus site uses. Fast voice uses the browser's `speechSynthesis`, which is also the fallback. |
| `content.js` | Page tools in a shadow-DOM toolbar: drawing canvas over the whole page, AI Draw (JSON shapes from the model, with a fallback layout), AI Write into input, textarea or contenteditable, sticky notes, read and summarize, and Save PNG through `captureVisibleTab`. |
| `sidepanel.html/.css/.js` | UI with the Chat, Write & Draw, Build, Tasks and Settings tabs. It also runs as a full tab (`sidepanel.html?view=tab`) on Android. |
| `preview.html/.js` | Sandboxed page that renders generated websites. Scripts are allowed; extension APIs are not. |

## /api/chat contract (checked live on 2026-12-16)
- `OPTIONS` returns 204 with `access-control-allow-origin: *`. Allowed headers: `Content-Type, Authorization, X-Nexus-Code, X-Nexus-Secret`.
- `POST` with JSON `{"messages":[{"role":"user","content":"..."}]}` returns 200 `{"reply":"...","engine":"qai2-v21" or the cloud-backup id,"model":"...","fallback_used":bool,"version":"21.0.0","errors":[]}`.
- System messages are dropped by the server, so the extension puts the QAI2 V18 persona and the task rules in the user turn. `mode:"deep"` selects the deep QAI2 model.
- Free lanes cap reply length, so the website builder asks for the rest of the document until `</html>` arrives.

## Test
Run `node --check` on every `.js` file, and check `manifest.json` with a JSON parser. A headless Chromium end-to-end run against the live endpoint passed: chat, write, draw, build, tasks and voice.
