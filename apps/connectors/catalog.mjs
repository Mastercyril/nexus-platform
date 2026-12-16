export const CONNECTORS = [
  { id: "google-workspace", name: "Google Workspace", keyLabel: "Browser sign-in", hint: "Drive, Gmail, Calendar, Docs, and Sheets. The sign-in stays in this browser and is not saved on a server." },
  { id: "github", name: "GitHub", keyLabel: "Personal access token", hint: "Stays in this browser." },
  { id: "gdrive", name: "Google Drive", keyLabel: "Access token", hint: "Stays in this browser." },
  { id: "gmail", name: "Gmail", keyLabel: "Access token", hint: "Stays in this browser." },
  { id: "notion", name: "Notion", keyLabel: "Integration token", hint: "Stays in this browser." },
  { id: "vercel", name: "Vercel", keyLabel: "Access token", hint: "Stays in this browser." },
  { id: "wordpress", name: "WordPress", keyLabel: "Application password", extraLabel: "Site URL", hint: "Stays in this browser." },
  { id: "slack", name: "Slack", keyLabel: "Bot token", hint: "Stays in this browser." },
  { id: "x", name: "X", keyLabel: "Access token", hint: "Stays in this browser." },
  { id: "mcp", name: "Custom MCP", keyLabel: "Optional bearer", extraLabel: "MCP URL", hint: "Any JSON-RPC endpoint. The token stays in this browser." },
];
