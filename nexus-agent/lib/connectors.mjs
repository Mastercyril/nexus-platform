/**
 * Connector catalog copied from src/lib/connectors.ts.
 * This app does not import the main app. Puter is omitted so the desk
 * does not brand or call that service. Keys stay in this user's blob
 * and are never sent to the model.
 */

export const CONNECTORS = [
  {
    id: "gdrive",
    name: "Google Drive",
    keyLabel: "Access token",
    signIn: "https://console.cloud.google.com/apis/credentials",
    hint: "Paste an OAuth access token for Drive. It stays in this session.",
  },
  {
    id: "github",
    name: "GitHub",
    keyLabel: "Personal access token",
    signIn: "https://github.com/settings/tokens",
    hint: "Used when an agent is told to read your repos.",
  },
  {
    id: "vercel",
    name: "Vercel",
    keyLabel: "Access token",
    signIn: "https://vercel.com/account/tokens",
    hint: "Create a token, then paste it. The agent uses it only when you ask.",
  },
  {
    id: "notion",
    name: "Notion",
    keyLabel: "Integration token",
    signIn: "https://www.notion.so/my-integrations",
    hint: "Share a page with the integration, then paste the token.",
  },
  {
    id: "n8n",
    name: "n8n",
    keyLabel: "API key",
    extraLabel: "Instance URL",
    signIn: "https://docs.n8n.io/api/authentication/",
    hint: "Public https address of your n8n, plus your API key.",
  },
  {
    id: "ibm",
    name: "IBM Quantum",
    keyLabel: "API token",
    signIn: "https://quantum.ibm.com/",
    hint: "Your own IBM key. Nexus Agent does not include one.",
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    keyLabel: "Access token",
    signIn: "https://huggingface.co/settings/tokens",
    hint: "Read token for your model bucket.",
  },
  {
    id: "wordpress",
    name: "WordPress",
    keyLabel: "Application password",
    extraLabel: "Site URL",
    signIn: "https://wordpress.com/me/security",
    hint: "Site URL, then username:application-password.",
  },
  {
    id: "linear",
    name: "Linear",
    keyLabel: "API key",
    signIn: "https://linear.app/settings/account/security",
    hint: "Personal API key from Linear security settings.",
  },
  {
    id: "slack",
    name: "Slack",
    keyLabel: "Bot token",
    signIn: "https://api.slack.com/apps",
    hint: "Bot token that starts with xoxb.",
  },
  {
    id: "dropbox",
    name: "Dropbox",
    keyLabel: "Access token",
    signIn: "https://www.dropbox.com/developers/apps",
    hint: "Scoped access token from your Dropbox app.",
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    keyLabel: "API token",
    signIn: "https://dash.cloudflare.com/profile/api-tokens",
    hint: "A token with only the permissions you want the agent to use.",
  },
  {
    id: "figma",
    name: "Figma",
    keyLabel: "Personal access token",
    signIn: "https://www.figma.com/developers/api#access-tokens",
    hint: "Personal access token from Figma settings.",
  },
  {
    id: "ollama",
    name: "Ollama",
    keyLabel: "Optional key",
    extraLabel: "Host URL",
    signIn: "https://ollama.com/settings",
    hint: "Local or hosted Ollama address. Leave the key blank if the host does not need one.",
  },
  {
    id: "nexus-mcp",
    name: "Nexus MCP",
    keyLabel: "Optional bearer",
    extraLabel: "MCP URL",
    signIn: "https://nexus-platform-nexus-1b3b.vercel.app/api/mcp",
    hint: "Built-in Nexus MCP. Paste /api/mcp or any https MCP worker.",
  },
  {
    id: "custom-mcp",
    name: "Custom MCP",
    keyLabel: "Optional bearer",
    extraLabel: "MCP URL",
    signIn: "https://modelcontextprotocol.io",
    hint: "Any JSON-RPC MCP endpoint. URL required in Extra.",
  },
];

/** @param {string} id */
export function connectorById(id) {
  return CONNECTORS.find((item) => item.id === id) || null;
}

/** Fields the browser is allowed to see. */
export function publicCatalog() {
  return CONNECTORS.map((item) => ({
    id: item.id,
    name: item.name,
    keyLabel: item.keyLabel,
    extraLabel: item.extraLabel || "",
    signIn: item.signIn,
    hint: item.hint,
  }));
}
