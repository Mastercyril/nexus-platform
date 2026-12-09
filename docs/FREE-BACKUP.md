# Free backup lane (browser side, $0 to the developer)

QAI2 is always tried first. If QAI2 fails (timeout, 401, 402, or "failed to fetch"),
Nexus can answer from a free backup that runs in the visitor's own browser.

## Why it is free
A server holding a developer token bills the developer's account. That is what
causes the 402 once the balance is empty. The backup does not use a server or any
key. The visitor signs in once, and their own free monthly allowance pays for the
call (Puter.js "User-Pays" model). Nothing is charged to 13th Chamber.

## Where it lives
- `src/lib/astra-bridge.ts` loads the SDK in the browser only, signs the visitor in
  from a click, and tries light models first so the allowance lasts.
- `src/components/nexus-app.tsx` calls it only after the QAI2 path throws, and only
  when the menu toggle "Free backup if QAI2 is down" is on (default on).
- Reply labels read "NEXUS Supreme · Backup". No third-party names are shown.

## What it does not do
- It never touches `qai2-v21/` or the QAI2 request path.
- It is not called from a server, so no token is stored in the repo or in Vercel.
- If the visitor's allowance is used up, they see a short note and QAI2 stays primary.

## Server-side MCP caveat
The separate MCP worker on the Puter site bills the account that owns it. With that
balance at zero, every call through it fails, even on light models. It can only be
made free by calling it from a signed-in browser, not from a server.

## Link rule
Links to /quantum/ and /game-maker/ are relative, so they never depend on a
deployment domain again.
