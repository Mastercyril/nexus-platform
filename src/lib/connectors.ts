/** Connector skills. The person supplies their own key. Nexus does not ship one. */

export type Connector = {
  id: string;
  name: string;
  keyLabel: string;
  extraLabel?: string;
  signIn: string;
  signInLabel?: string;
  hint: string;
};

export const CONNECTORS: Connector[] = [
  {
    id: "gdrive",
    name: "Google Drive",
    keyLabel: "Access token",
    signIn: "https://console.cloud.google.com/apis/credentials",
    hint: "Paste an OAuth access token for Drive. It stays in this browser.",
  },
  {
    id: "github",
    name: "GitHub",
    keyLabel: "Personal access token",
    signIn: "https://github.com/settings/tokens",
    hint: "Used when Nexus reads your repos to build circuits and gates.",
  },
  {
    id: "vercel",
    name: "Vercel",
    keyLabel: "Access token",
    signIn: "https://vercel.com/account/tokens",
    hint: "Create a token, then paste it. Nexus uses it only when you ask.",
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
    hint: "Your own IBM key. Nexus does not include one.",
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
    hint: "A token with only the permissions you want Nexus to use.",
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
    hint: "Built-in Nexus MCP. Paste /api/mcp or any https MCP worker. Tools: chat, agent, memory, search, evolve.",
  },
  {
    id: "custom-mcp",
    name: "Custom MCP",
    keyLabel: "Optional bearer",
    extraLabel: "MCP URL",
    signIn: "https://modelcontextprotocol.io",
    hint: "Any JSON-RPC MCP endpoint, so you can add your own models. URL required in Extra.",
  },
  {
    id: "puter",
    name: "Chamber Cloud",
    keyLabel: "API token",
    signIn: "https://puter.com",
    signInLabel: "Open Chamber Cloud sign-in",
    hint: "Optional Chamber Cloud token for secondary deep and media workers. House chat stays on QAI2.",
  },
];


const ALIAS: Record<string, string> = {
  "google drive": "gdrive",
  drive: "gdrive",
  gdrive: "gdrive",
  github: "github",
  "git hub": "github",
  vercel: "vercel",
  notion: "notion",
  n8n: "n8n",
  ibm: "ibm",
  "ibm quantum": "ibm",
  "hugging face": "huggingface",
  huggingface: "huggingface",
  wordpress: "wordpress",
  linear: "linear",
  slack: "slack",
  dropbox: "dropbox",
  cloudflare: "cloudflare",
  figma: "figma",
  ollama: "ollama",
  "nexus mcp": "nexus-mcp",
  nexus: "nexus-mcp",
  puter: "puter",
  "custom mcp": "custom-mcp",
  mcp: "custom-mcp",
};

export function connectorById(id: string) {
  return CONNECTORS.find((c) => c.id === id) || null;
}

/** "connect to my google drive" -> that connector, else null. */
export function connectorFromPhrase(text: string) {
  const m = text.trim().match(/^(?:please\s+)?connect(?:\s+me)?(?:\s+to)?(?:\s+my)?\s+(.+)$/i);
  if (!m) return null;
  const name = m[1].replace(/[?.!]+$/g, "").trim().toLowerCase();
  const id = ALIAS[name];
  return id ? connectorById(id) : null;
}
