# Install Nexus Agent (browser extension)

Nexus Agent is free. No account, no API key, no build step.

## Desktop: Chrome, Edge, Brave, Opera, Vivaldi
1. Download **nexus-agent-extension.zip** from https://nexus-platform-nexus-1b3b.vercel.app/download and unzip it. You get a folder named **nexus-agent-extension**.
2. Open the extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
3. Turn on **Developer mode** (top right in Chrome and Brave, left side in Edge).
4. Click **Load unpacked** and pick the unzipped **nexus-agent-extension** folder (the one that contains `manifest.json`).
5. Pin Nexus Agent (puzzle-piece icon, then the pin). Click it or press **Alt+N** to open the side panel.

## Android: Kiwi, Mises, Lemur, Quetta, Yandex, or another browser that runs extensions
1. Download **nexus-agent-extension.zip** in that browser.
2. Open the browser menu, then **Extensions**. Turn on **Developer mode** if you see it.
3. Tap **+ (from .zip/.crx/.user.js)** and pick **nexus-agent-extension.zip**.
4. Open the menu again and tap **Nexus Agent**. Phone browsers have no side panel, so Nexus Agent opens as a full tab and works on the website you had open before it.

## iPhone and iPad
Safari does not load Chrome extensions. Use the Nexus app instead: open https://nexus-platform-nexus-1b3b.vercel.app/agent in Safari, tap **Share**, then **Add to Home Screen**.

## What you can do
| Tab | What it does |
|---|---|
| **Chat** | Talk to QAI2 V18. Tick **Use this page** to include the open page. Each reply has Speak, Copy, Write into page and Note on page. |
| **Write & Draw** | Opens the on-page toolbar: pen, highlighter, rectangle, circle, arrow, text, sticky notes, color, size, undo, clear, **AI Draw**, **AI Write** and **Save PNG**. Click a text box on any site and Nexus writes into it. |
| **Build** | Describe a website. Nexus writes a single-file HTML site with a live preview. Edit the code, then download the `.html` or copy it. |
| **Tasks** | Schedule prompts every 15 minutes, hourly, every 6 hours, daily, weekly, or a custom number of minutes. Optionally read a web page on each run. Run now, pause, resume, delete, and see run history. You get a badge and notification after each run. |
| **Settings** | Endpoint (defaults to Nexus), Fast or Deep mode, **Joseph voice** or **Fast voice**, and a connection test. |

Right-click menu: **Draw & write on this page**, **Explain selection**, **Rewrite selection**, **Write here...** (on text boxes). Shortcuts: **Alt+N** opens Nexus Agent, **Alt+Shift+D** toggles the draw tools.

## Privacy
- The extension has no keys built in. Settings, tasks, run history and your last site stay in this browser (`chrome.storage.local`).
- Page text goes to the Nexus endpoint only when you use a page feature, or tick **Use this page**.
- Password fields are never read or written.
- Browser pages such as the settings pages and the extension store do not allow extensions, so the page tools do not work there.

## Notes
- Scheduled tasks run while the browser is open. If a run is missed, it runs when the browser is next open.
- Joseph voice takes a few seconds per sentence. It switches to Fast voice by itself when the voice lane is busy.
