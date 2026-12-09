import {
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Play,
  Plug,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { McpActivityLog, StudioArtifactSummary } from '../types';
import { SparkCodeApiPanel } from './SparkCodeApiPanel';
import { SparkCodeDocsPanel } from './SparkCodeDocsPanel';

interface ConnectorToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface ConnectorInfo {
  endpointUrl: string;
  streamEndpointUrl: string;
  protocolVersion: string;
  transport: string;
  authRequired: boolean;
  activeSessions: number;
  tools: ConnectorToolDef[];
  artifactCount: number;
}

const DEFAULT_TEST_PAYLOADS: Record<string, string> = {
  initialize: JSON.stringify(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'external-ai-client', version: '1.0.0' },
      },
    },
    null,
    2,
  ),
  'tools/list': JSON.stringify(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    },
    null,
    2,
  ),
  'resources/list': JSON.stringify(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/list',
      params: {},
    },
    null,
    2,
  ),
  'tools/call:ask_studio_ai': JSON.stringify(
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'ask_studio_ai',
        arguments: {
          prompt:
            'Outline a 3-point URP lighting setup for a basalt canyon arena in Unity 6.',
        },
        _meta: { progressToken: 'stream-demo-1' },
      },
    },
    null,
    2,
  ),
  'tools/call:analyze_file': JSON.stringify(
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'analyze_file',
        arguments: {
          filename: 'PlayerThruster.cs',
          mimeType: 'text/plain',
          contentText:
            'using UnityEngine;\npublic class PlayerThruster : MonoBehaviour {\n  void Update() { var v = new Vector3(1,0,0); transform.position += v * Time.deltaTime; }\n}',
          prompt: 'Identify performance or physics issues in this Unity C# snippet.',
        },
      },
    },
    null,
    2,
  ),
};

export function ConnectorStudio() {
  const [connectorTab, setConnectorTab] = useState<'sparkcode' | 'docs' | 'mcp'>('sparkcode');
  const [info, setInfo] = useState<ConnectorInfo | null>(null);
  const [logs, setLogs] = useState<McpActivityLog[]>([]);
  const [artifacts, setArtifacts] = useState<StudioArtifactSummary[]>([]);
  const [snippetTab, setSnippetTab] = useState<'mcp' | 'curl' | 'typescript'>('mcp');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Live tester state
  const [selectedPreset, setSelectedPreset] = useState<string>('tools/call:ask_studio_ai');
  const [payloadText, setPayloadText] = useState<string>(
    DEFAULT_TEST_PAYLOADS['tools/call:ask_studio_ai'],
  );
  const [useSseStream, setUseSseStream] = useState<boolean>(true);
  const [testing, setTesting] = useState<boolean>(false);
  const [streamEvents, setStreamEvents] = useState<string[]>([]);
  const [sessionIdHeader, setSessionIdHeader] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const loadConnectorState = useCallback(async () => {
    try {
      const [infoRes, logsRes] = await Promise.all([
        fetch('/api/connector/info'),
        fetch('/api/connector/logs'),
      ]);
      if (infoRes.ok) {
        setInfo((await infoRes.json()) as ConnectorInfo);
      }
      if (logsRes.ok) {
        const data = (await logsRes.json()) as {
          logs: McpActivityLog[];
          artifacts: StudioArtifactSummary[];
        };
        setLogs(data.logs ?? []);
        setArtifacts(data.artifacts ?? []);
      }
    } catch {
      // Non-fatal background refresh
    }
  }, []);

  useEffect(() => {
    void loadConnectorState();
  }, [loadConnectorState]);

  const endpointUrl =
    info?.endpointUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp');
  const baseUrl = endpointUrl.replace(/\/mcp$/, '');

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        forgesparkStudio: {
          type: 'streamable-http',
          url: endpointUrl,
          headers: info?.authRequired
            ? { Authorization: 'Bearer <YOUR_CONNECTOR_API_TOKEN>' }
            : {},
        },
      },
    },
    null,
    2,
  );

  const curlSnippet = `curl -N -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\${
    info?.authRequired ? '\n  -H "Authorization: Bearer $CONNECTOR_API_TOKEN" \\' : ''
  }
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "create_unity_spark_game",
      "arguments": {
        "prompt": "Zero-gravity orbital hover arena with crystalline asteroids",
        "genre": "3D Hover Arena",
        "difficulty": "tactical"
      }
    }
  }'`;

  const tsSnippet = `const response = await fetch("${endpointUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
  },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  }),
});

const sessionId = response.headers.get("Mcp-Session-Id");
const reader = response.body!.getReader();
const decoder = new TextDecoder();
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  console.log(decoder.decode(value, { stream: true }));
}`;

  const activeSnippet =
    snippetTab === 'mcp'
      ? mcpConfigSnippet
      : snippetTab === 'curl'
        ? curlSnippet
        : tsSnippet;

  const handleRunTest = async () => {
    if (testing) return;
    setTesting(true);
    setTestError(null);
    setStreamEvents([]);

    try {
      const parsed = JSON.parse(payloadText);
      const res = await fetch('/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: useSseStream ? 'application/json, text/event-stream' : 'application/json',
          ...(sessionIdHeader ? { 'Mcp-Session-Id': sessionIdHeader } : {}),
        },
        body: JSON.stringify(parsed),
      });

      const returnedSession = res.headers.get('Mcp-Session-Id');
      if (returnedSession) setSessionIdHeader(returnedSession);

      const contentType = res.headers.get('Content-Type') || '';
      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const frames = buf.split('\n\n');
          buf = frames.pop() ?? '';
          for (const frame of frames) {
            const clean = frame.trim();
            if (clean) {
              setStreamEvents((prev) => [...prev, clean]);
            }
          }
        }
        if (buf.trim()) {
          setStreamEvents((prev) => [...prev, buf.trim()]);
        }
      } else {
        const text = await res.text();
        setStreamEvents([text]);
      }

      await loadConnectorState();
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleClearLogs = async () => {
    await fetch('/api/connector/logs', { method: 'DELETE' });
    setLogs([]);
  };

  return (
    <div className="space-y-6">
      {/* Connector Protocol & Docs Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E2636] pb-4">
        <div className="inline-flex items-center gap-1 p-1 bg-[#121722] border border-[#1E2636] rounded-lg">
          <button
            type="button"
            onClick={() => setConnectorTab('sparkcode')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              connectorTab === 'sparkcode'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            SparkCode API &amp; Keys
          </button>
          <button
            type="button"
            onClick={() => setConnectorTab('docs')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              connectorTab === 'docs'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            API &amp; Streaming Docs
          </button>
          <button
            type="button"
            onClick={() => setConnectorTab('mcp')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              connectorTab === 'mcp'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Plug className="w-3.5 h-3.5" />
            MCP Streamable HTTP
          </button>
        </div>

        <div className="text-xs font-mono text-slate-400">
          Dual-Factor SparkCode API · MCP 2025-03-26
        </div>
      </div>

      {connectorTab === 'sparkcode' && <SparkCodeApiPanel baseUrl={baseUrl} />}

      {connectorTab === 'docs' && <SparkCodeDocsPanel baseUrl={baseUrl} />}

      {connectorTab === 'mcp' && (
        <>
          {/* Top Endpoint Strip */}
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
              <Plug className="w-3.5 h-3.5" />
              MCP Streamable HTTP · Protocol {info?.protocolVersion || '2025-03-26'}
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold text-white">
              External AI System Connector
            </h2>
            <p className="mt-1 text-sm text-slate-400 max-w-2xl">
              Connect Claude Desktop, Cursor, Windsurf, LangChain, or custom agents over Streamable HTTP (JSON-RPC 2.0 + Server-Sent Events) to invoke image, video, Unity Spark game, and file analysis tools.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void copyText('url', endpointUrl)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copiedKey === 'url' ? (
              <>
                <Check className="w-4 h-4" />
                Endpoint Copied
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                Copy Endpoint URL
              </>
            )}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-4 gap-4 pt-5 border-t border-[#1E2636]">
          <div className="lg:col-span-2">
            <div className="text-xs text-slate-400">Streamable HTTP Endpoint</div>
            <div className="mt-1 font-mono text-xs text-slate-100 bg-[#0B0E14] border border-[#253044] rounded-md px-3 py-2 truncate">
              {endpointUrl}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Exposed Tools &amp; Resources</div>
            <div className="mt-1.5 font-mono tabular-nums text-sm font-semibold text-white">
              {info?.tools.length ?? 5} Tools · {artifacts.length} Shared Artifacts
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Access Policy</div>
            <div className="mt-1.5 text-sm font-medium text-slate-100">
              {info?.authRequired
                ? 'Bearer Token Protected'
                : 'Open Preview (Set CONNECTOR_API_TOKEN to lock)'}
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Interactive Tester + Integration Snippets */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive Streamable HTTP Live Tester */}
        <div className="xl:col-span-7 bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                Live Streamable HTTP Tester
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Send real JSON-RPC 2.0 requests to <code className="text-slate-200">POST /mcp</code> and inspect live SSE chunks.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-[#253044] rounded-lg">
              <button
                type="button"
                onClick={() => setUseSseStream(true)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  useSseStream
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                SSE Stream
              </button>
              <button
                type="button"
                onClick={() => setUseSseStream(false)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !useSseStream
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                JSON
              </button>
            </div>
          </div>

          {/* Preset Selector */}
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(DEFAULT_TEST_PAYLOADS).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSelectedPreset(key);
                  setPayloadText(DEFAULT_TEST_PAYLOADS[key]);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-mono border transition-colors cursor-pointer ${
                  selectedPreset === key
                    ? 'bg-[#171E2C] border-amber-500/70 text-white'
                    : 'bg-[#0B0E14] border-[#253044] text-slate-400 hover:text-slate-200'
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <textarea
            rows={10}
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            aria-label="JSON-RPC request payload"
            className="w-full rounded-lg bg-[#080A0F] border border-[#253044] p-3.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500/80"
          />

          {testError && (
            <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3.5 py-2.5 text-xs text-red-200">
              {testError}
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="text-xs font-mono text-slate-400 truncate">
              {sessionIdHeader
                ? `Mcp-Session-Id: ${sessionIdHeader}`
                : 'Session ID assigned automatically on first call'}
            </div>
            <button
              type="button"
              onClick={handleRunTest}
              disabled={testing}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {testing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Streaming Response...
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Send Request
                </>
              )}
            </button>
          </div>

          {/* Live Stream Output */}
          <div className="pt-2">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span className="font-medium text-slate-300">Response Stream Output</span>
              <span className="font-mono tabular-nums">{streamEvents.length} frame(s)</span>
            </div>
            <div className="rounded-lg bg-[#080A0F] border border-[#1E2636] p-4 max-h-72 overflow-y-auto space-y-2.5 font-mono text-xs text-slate-200">
              {streamEvents.length === 0 ? (
                <div className="text-slate-500">
                  Click &ldquo;Send Request&rdquo; to inspect live Streamable HTTP frames from /mcp.
                </div>
              ) : (
                streamEvents.map((frame, i) => (
                  <pre
                    key={i}
                    className="whitespace-pre-wrap break-all pb-2.5 border-b border-[#1E2636] last:border-b-0 last:pb-0"
                  >
                    {frame}
                  </pre>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Client Configuration Snippets & Tool Catalog */}
        <div className="xl:col-span-5 space-y-6">
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2636] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Terminal className="w-4 h-4 text-amber-400" />
                Client Integration Config
              </div>
              <button
                type="button"
                onClick={() => void copyText('snippet', activeSnippet)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {copiedKey === 'snippet' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="flex border-b border-[#1E2636] bg-[#0D1119] px-3 pt-2 gap-1">
              {(
                [
                  ['mcp', 'MCP JSON'],
                  ['curl', 'cURL SSE'],
                  ['typescript', 'TypeScript'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSnippetTab(key)}
                  className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    snippetTab === key
                      ? 'border-amber-500 text-white bg-[#121722]'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <pre className="p-4 overflow-x-auto text-xs font-mono text-slate-200 bg-[#080A0F] leading-relaxed">
              <code>{activeSnippet}</code>
            </pre>
          </div>

          {/* Registered MCP Tools */}
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-5">
            <h4 className="text-sm font-semibold text-white mb-3">Exposed MCP Tools</h4>
            <div className="divide-y divide-[#1E2636]">
              {(info?.tools ?? []).map((t) => (
                <div key={t.name} className="py-3 first:pt-0 last:pb-0">
                  <div className="font-mono text-xs font-semibold text-amber-400">{t.name}</div>
                  <p className="mt-1 text-xs text-slate-400 leading-relaxed">{t.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Live Connector Traffic Log Table */}
      <div className="bg-[#121722] border border-[#1E2636] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E2636] flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Recent Connector Requests</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Live audit log of real JSON-RPC 2.0 calls received on <code className="text-slate-300">/mcp</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadConnectorState()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleClearLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>
        </div>

        {logs.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            No connector calls recorded yet. Send a test request above or connect an external AI agent to <code className="text-slate-300">{endpointUrl}</code>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1119] text-slate-400 border-b border-[#1E2636]">
                <tr>
                  <th className="py-2.5 px-5 font-medium">Time</th>
                  <th className="py-2.5 px-4 font-medium">Method / Tool</th>
                  <th className="py-2.5 px-4 font-medium">Transport</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Summary</th>
                  <th className="py-2.5 px-5 font-medium text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2636]">
                {logs.map((row) => (
                  <tr key={row.id} className="hover:bg-[#171E2C]/60">
                    <td className="py-2.5 px-5 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {new Date(row.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-100 whitespace-nowrap">
                      {row.method}
                      {row.toolName ? ` · ${row.toolName}` : ''}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {row.transport}
                    </td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                      <span
                        className={
                          row.status === 'ok' ? 'text-emerald-400' : 'text-red-400'
                        }
                      >
                        {row.status === 'ok' ? 'OK' : 'Error'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 max-w-md truncate">
                      {row.summary}
                    </td>
                    <td className="py-2.5 px-5 font-mono tabular-nums text-right text-slate-300 whitespace-nowrap">
                      {row.durationMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
