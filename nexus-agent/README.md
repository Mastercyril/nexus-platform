# Nexus Agent

Joseph’s scheduled desk for QAI2 agents. It is a separate Vite app so it deploys as its own Vercel project and does not ship inside the main Nexus app.

People create agents (name, instructions, optional connectors) and tasks (prompt, schedule). Schedules are once, hourly, daily, weekly, or a 5-field cron in UTC. Run a task immediately, or wait for the checker. Each browser session gets its own id and a private secret. Every API that reads or writes agents, tasks, or runs requires that secret. One session never reads another session’s agents, tasks, runs, or connector keys.

QAI2 (`josephdougherty483/qai2`) is the model. `OLLAMA_HOST` is tried first, then `QAI2_BASE` or `QAI2_API_URL`. Gemini `gemini-3.5-flash-lite` answers only if QAI2 does not. The Gemini request never sends a temperature.

Storage is private Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set (`x-vercel-blob-access: private`). The desk secret lives in that private record and is sent back only as an HttpOnly cookie. Local dev without the token keeps the desk in memory until the process stops. `/api/run-due` is not a user route: it requires `CRON_SECRET` and returns counts only.

## Create the Vercel project

1. Vercel → Add New → Project → import `Mastercyril/nexus-platform`.
2. Set **Root Directory** to `nexus-agent`.
3. Framework preset: **Vite**.
4. Install command: `npm install`.
5. Build command: `npm run build`.
6. Output directory: `dist`.
7. Add the environment variables below, then deploy.

Do not point this project at the repository root. The root project is the main Nexus app.

## Environment variables

Set these on the **Nexus Agent** project:

| Name | Required | Purpose |
| --- | --- | --- |
| `OLLAMA_HOST` | One of the hosts | QAI2 Ollama base URL. Tried first. |
| `QAI2_BASE` | One of the hosts | Same model host if `OLLAMA_HOST` is unset, or the second host if both are set. |
| `QAI2_API_URL` | No | Alias of `QAI2_BASE` when that one is unset. |
| `QAI2_MODEL` | No | Defaults to `josephdougherty483/qai2`. |
| `OLLAMA_MODEL` | No | Alias of `QAI2_MODEL`. |
| `QAI2_TIMEOUT_MS` | No | Per-request wait for QAI2. Defaults to 150000 so a cold Modal host can wake. |
| `QAI2_BUDGET_MS` | No | Total time spent on QAI2 before trying Gemini. Defaults to 240000. |
| `NEXUS_API_KEY` | No | Bearer sent to the Ollama host when the host requires one. |
| `GEMINI_API_KEY` | For backup | Used only after QAI2 fails. `GOOGLE_API_KEY` is accepted as an alias. |
| `GEMINI_MODEL` | No | Defaults to `gemini-3.5-flash-lite`. Retired ids are ignored. Temperature is never sent. |
| `BLOB_READ_WRITE_TOKEN` | Yes in production | Vercel Blob read/write token. Data is private and keyed by session id. |
| `CRON_SECRET` | Yes | Bearer secret for `GET` or `POST /api/run-due`. |

On the **main Nexus** project, set `VITE_NEXUS_AGENT_URL` to this deployment’s origin, for example `https://nexus-agent.vercel.app`, and redeploy. Settings → Nexus Agent opens that URL.

## Scheduling

Vercel Hobby cron can run once a day. This project keeps that backup in `vercel.json`:

- Path: `/api/run-due`
- Schedule: `0 14 * * *` (14:00 UTC daily)
- Auth: Vercel sends `Authorization: Bearer $CRON_SECRET` when `CRON_SECRET` is set

Hourly coverage is GitHub Actions, `.github/workflows/nexus-agent-cron.yml`. Add these **repository secrets**:

- `NEXUS_AGENT_URL` — the agent origin, no path
- `CRON_SECRET` — the same value as the Vercel env var

The workflow `POST`s `/api/run-due` every hour. You can also run it with workflow dispatch.

## Local

```bash
cd nexus-agent
npm install
npm test
npm run dev
```

`npm run dev` serves the desk and the API together. Without `BLOB_READ_WRITE_TOKEN`, storage is memory. Set `NEXUS_AGENT_FAKE_MODEL=1` only on a machine that is not Vercel if you want a stub reply instead of calling QAI2.
