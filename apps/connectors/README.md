# Nexus Connectors

Separate app. Deploy it as its own Vercel project:

1. Import `Mastercyril/nexus-platform`.
2. Set **Root Directory** to `apps/connectors`.
3. Project name: `nexus-connectors`.
4. Build command: `npm run build`. Output: `dist`.

Tokens stay in the visitor's browser. The API returns names and settings only.

On the main Nexus project set `VITE_CONNECTORS_URL` if the deployment origin is not `https://nexus-connectors.vercel.app`.
