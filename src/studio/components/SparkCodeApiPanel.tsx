import {
  Check,
  Copy,
  Download,
  FolderUp,
  KeyRound,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  SparkLinkAuditLog,
  SparkLinkCredentialPublic,
  SparkLinkMintResponse,
  SparkLinkScope,
} from '../types';

interface SparkCodeApiPanelProps {
  baseUrl: string;
}

interface RemoteAssetItem {
  id: string;
  kind: string;
  title: string;
  createdAt: string;
  downloadFormat: string;
  streamUrl: string;
  downloadUrl: string;
}

const ALL_SCOPES: Array<{ id: SparkLinkScope; label: string }> = [
  { id: 'assets:read', label: 'assets:read' },
  { id: 'assets:download', label: 'assets:download' },
  { id: 'analyze:write', label: 'analyze:write' },
  { id: 'ai:stream', label: 'ai:stream' },
];

export function SparkCodeApiPanel({ baseUrl }: SparkCodeApiPanelProps) {
  // Key minting state
  const [label, setLabel] = useState('External AI Agent');
  const [selectedScopes, setSelectedScopes] = useState<SparkLinkScope[]>([
    'assets:read',
    'assets:download',
    'analyze:write',
    'ai:stream',
  ]);
  const [expiresInHours, setExpiresInHours] = useState<number>(168);
  const [minting, setMinting] = useState(false);
  const [freshMint, setFreshMint] = useState<SparkLinkMintResponse | null>(null);

  // Stored keys & logs
  const [keys, setKeys] = useState<SparkLinkCredentialPublic[]>([]);
  const [logs, setLogs] = useState<SparkLinkAuditLog[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Live Authenticated Test Console
  const [testCode, setTestCode] = useState('');
  const [testToken, setTestToken] = useState('');
  const [aiPrompt, setAiPrompt] = useState(
    'List my linked ForgeSpark studio assets and suggest a Unity 6 lighting optimization for my active game.',
  );
  const [remoteAssets, setRemoteAssets] = useState<RemoteAssetItem[]>([]);
  const [streamOutput, setStreamOutput] = useState<string[]>([]);
  const [aiStreamText, setAiStreamText] = useState('');
  const [consoleBusy, setConsoleBusy] = useState(false);
  const [consoleError, setConsoleError] = useState<string | null>(null);
  const [consoleStatus, setConsoleStatus] = useState<string | null>(null);
  const analyzeInputRef = useRef<HTMLInputElement | null>(null);

  const loadState = useCallback(async () => {
    try {
      const [kRes, lRes] = await Promise.all([
        fetch('/api/sparklink/keys'),
        fetch('/api/sparklink/logs'),
      ]);
      if (kRes.ok) {
        const d = (await kRes.json()) as { keys: SparkLinkCredentialPublic[] };
        setKeys(d.keys ?? []);
      }
      if (lRes.ok) {
        const d = (await lRes.json()) as { logs: SparkLinkAuditLog[] };
        setLogs(d.logs ?? []);
      }
    } catch {
      // ignore transient refresh failure
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const copyValue = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const toggleScope = (scope: SparkLinkScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const handleMintKey = async () => {
    if (minting || selectedScopes.length === 0) return;
    setMinting(true);
    setConsoleError(null);
    try {
      const res = await fetch('/api/sparklink/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: label.trim() || 'External AI Agent',
          scopes: selectedScopes,
          expiresInHours: expiresInHours || 0,
        }),
      });
      const data = (await res.json()) as SparkLinkMintResponse & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not mint SparkCode credential.');
      setFreshMint(data);
      setTestCode(data.credential.code);
      setTestToken(data.apiToken);
      await loadState();
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Minting failed.');
    } finally {
      setMinting(false);
    }
  };

  const handleRevoke = async (id: string) => {
    await fetch(`/api/sparklink/keys/${id}`, { method: 'DELETE' });
    await loadState();
  };

  const authHeaders = (): Record<string, string> => ({
    'X-Spark-Code': testCode.trim(),
    Authorization: `Bearer ${testToken.trim()}`,
  });

  const handleVerifyAndLoadAssets = async () => {
    if (consoleBusy) return;
    setConsoleBusy(true);
    setConsoleError(null);
    setConsoleStatus(null);
    try {
      const hs = await fetch('/api/sparklink/v1/handshake', { headers: authHeaders() });
      const hsData = await hs.json();
      if (!hs.ok) throw new Error(hsData.error || 'Handshake failed.');

      const aRes = await fetch('/api/sparklink/v1/assets', { headers: authHeaders() });
      const aData = await aRes.json();
      if (!aRes.ok) throw new Error(aData.error || 'Failed to list assets.');

      setRemoteAssets(aData.assets ?? []);
      setConsoleStatus(
        `Verified ${hsData.code} · Loaded ${aData.count} streamable/downloadable studio assets.`,
      );
      await loadState();
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setConsoleBusy(false);
    }
  };

  const handleStreamAsset = async (asset: RemoteAssetItem) => {
    if (consoleBusy) return;
    setConsoleBusy(true);
    setConsoleError(null);
    setStreamOutput([]);
    setAiStreamText('');

    try {
      const res = await fetch(asset.streamUrl, {
        headers: { ...authHeaders(), Accept: 'text/event-stream' },
      });
      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Asset stream failed (${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let chunkCount = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const frames = buf.split('\n\n');
        buf = frames.pop() ?? '';
        for (const frame of frames) {
          const trimmed = frame.trim();
          if (!trimmed) continue;
          if (trimmed.startsWith('event: chunk')) {
            chunkCount++;
            if (chunkCount <= 3) {
              setStreamOutput((prev) => [...prev, trimmed.slice(0, 260) + (trimmed.length > 260 ? '…' : '')]);
            }
          } else {
            setStreamOutput((prev) => [...prev, trimmed]);
          }
        }
      }
      if (chunkCount > 3) {
        setStreamOutput((prev) => [
          ...prev,
          `… (${chunkCount} total verified chunks streamed for ${asset.title})`,
        ]);
      }
      setConsoleStatus(`Streamed "${asset.title}" over SSE successfully.`);
      await loadState();
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Asset stream error.');
    } finally {
      setConsoleBusy(false);
    }
  };

  const handleDownloadAsset = async (asset: RemoteAssetItem) => {
    setConsoleError(null);
    try {
      const res = await fetch(asset.downloadUrl, { headers: authHeaders() });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Download failed (${res.status}).`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const nameMatch = cd.match(/filename="([^"]+)"/);
      const filename = nameMatch ? nameMatch[1] : `${asset.id}.bin`;
      const sha = res.headers.get('X-Content-SHA256') || '';

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = filename;
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setConsoleStatus(
        `Downloaded ${filename} (${blob.size.toLocaleString()} bytes${sha ? ` · SHA-256 ${sha.slice(0, 12)}…` : ''})`,
      );
      await loadState();
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Download error.');
    }
  };

  const handleStreamAi = async () => {
    if (consoleBusy || !aiPrompt.trim()) return;
    setConsoleBusy(true);
    setConsoleError(null);
    setAiStreamText('');
    setStreamOutput([]);

    try {
      const res = await fetch('/api/sparklink/v1/ai/stream', {
        method: 'POST',
        headers: {
          ...authHeaders(),
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({ prompt: aiPrompt.trim(), includeStudioContext: true }),
      });
      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `AI stream failed (${res.status}).`);
      }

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
          const eventLine = frame.split('\n').find((l) => l.startsWith('event: '));
          const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine.slice(6)) as { text?: string; message?: string };
          if (eventLine?.includes('delta') && payload.text) {
            setAiStreamText((prev) => prev + payload.text);
          } else if (eventLine?.includes('error') && payload.message) {
            throw new Error(payload.message);
          }
        }
      }
      setConsoleStatus('Completed authenticated AI stream.');
      await loadState();
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'AI stream error.');
    } finally {
      setConsoleBusy(false);
    }
  };

  const handleAnalyzeUploadStream = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || consoleBusy) return;
    setConsoleBusy(true);
    setConsoleError(null);
    setStreamOutput([]);
    setAiStreamText('');

    try {
      const formData = new FormData();
      const files = Array.from(fileList).slice(0, 30);
      formData.append('folderName', files.length > 1 ? 'api-uploaded-folder' : files[0].name);
      files.forEach((f) => {
        const withRel = f as File & { webkitRelativePath?: string };
        formData.append('files', f);
        formData.append('paths', withRel.webkitRelativePath || f.name);
      });

      const res = await fetch('/api/sparklink/v1/analyze/stream', {
        method: 'POST',
        headers: authHeaders(),
        body: formData,
      });
      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Analysis stream failed (${res.status}).`);
      }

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
          if (clean) setStreamOutput((prev) => [...prev, clean]);
        }
      }
      setConsoleStatus(`Streamed AI analysis for ${files.length} uploaded file(s).`);
      await loadState();
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Analysis stream failed.');
    } finally {
      setConsoleBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Mint Pairing Code + Active Keys */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Mint Randomized Pairing Code & API Token */}
        <div className="xl:col-span-5 bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
              <KeyRound className="w-3.5 h-3.5" />
              Dual-Factor Randomized Pairing System
            </div>
            <h3 className="mt-1 font-display text-lg font-semibold text-white">
              Mint SparkCode &amp; API Token
            </h3>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Binds a randomized pairing code (<code className="text-slate-200">SPK-XXXX-XXXX</code>) to a hashed high-entropy API token so external apps can securely stream AI, download assets, and send files or folders for analysis.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="spark-label" className="block text-xs font-medium text-slate-300 mb-1.5">
                Connector Label
              </label>
              <input
                id="spark-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500/80"
              />
            </div>
            <div>
              <label htmlFor="spark-expiry" className="block text-xs font-medium text-slate-300 mb-1.5">
                Expiration
              </label>
              <select
                id="spark-expiry"
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500/80"
              >
                <option value={24}>24 Hours</option>
                <option value={168}>7 Days</option>
                <option value={720}>30 Days</option>
                <option value={0}>No Expiration</option>
              </select>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">Permission Scopes</div>
            <div className="grid grid-cols-2 gap-2">
              {ALL_SCOPES.map((sc) => {
                const active = selectedScopes.includes(sc.id);
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => toggleScope(sc.id)}
                    className={`px-3 py-2 rounded-lg text-xs font-mono text-left border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#171E2C] border-amber-500/70 text-white'
                        : 'bg-[#0B0E14] border-[#253044] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {active ? '✓ ' : '+ '}
                    {sc.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleMintKey}
            disabled={minting || selectedScopes.length === 0}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {minting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Minting Secure Pair...
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                Generate Randomized Code &amp; Token
              </>
            )}
          </button>

          {/* One-time reveal box */}
          {freshMint && (
            <div className="rounded-xl bg-[#0B0E14] border border-amber-500/50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-400">
                  Credential Minted (Shown Once)
                </span>
                <button
                  type="button"
                  onClick={() => setFreshMint(null)}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 bg-[#121722] border border-[#1E2636] rounded-md px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">X-Spark-Code</div>
                    <div className="font-mono text-sm font-semibold text-white">
                      {freshMint.credential.code}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue('code', freshMint.credential.code)}
                    className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
                    aria-label="Copy Spark Code"
                  >
                    {copiedKey === 'code' ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 bg-[#121722] border border-[#1E2636] rounded-md px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">Authorization Bearer Token</div>
                    <div className="font-mono text-xs text-slate-200 truncate">
                      {freshMint.apiToken}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue('token', freshMint.apiToken)}
                    className="p-1.5 text-slate-300 hover:text-white cursor-pointer shrink-0"
                    aria-label="Copy API Token"
                  >
                    {copiedKey === 'token' ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Only the SHA-256 digest is stored on the server. Save this token now; it is pre-filled in the live tester on the right.
              </p>
            </div>
          )}
        </div>

        {/* Active & Revoked Credentials Table */}
        <div className="xl:col-span-7 bg-[#121722] border border-[#1E2636] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1E2636] flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Issued SparkCode Connectors
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Base URL: <code className="text-slate-200">{baseUrl}/api/sparklink/v1</code>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadState()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>

          {keys.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No pairing codes issued yet. Mint your first randomized SparkCode on the left to connect external apps.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0D1119] text-slate-400 border-b border-[#1E2636]">
                  <tr>
                    <th className="py-2.5 px-5 font-medium">Pairing Code</th>
                    <th className="py-2.5 px-4 font-medium">Label &amp; Token</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Calls</th>
                    <th className="py-2.5 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2636]">
                  {keys.map((k) => (
                    <tr key={k.id} className="hover:bg-[#171E2C]/60">
                      <td className="py-3 px-5 font-mono font-semibold text-white whitespace-nowrap">
                        {k.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-200 font-medium">{k.label}</div>
                        <div className="font-mono text-[11px] text-slate-500">{k.tokenPrefix}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {k.revoked ? (
                          <span className="inline-flex items-center gap-1 text-red-400 font-medium">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Revoked
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Active
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-300">
                        {k.usageCount}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {!k.revoked ? (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(k.id)}
                            className="text-xs font-medium text-red-400 hover:text-red-300 cursor-pointer"
                          >
                            Revoke
                          </button>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Live Authenticated Streaming & Asset Download Workbench */}
      <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-white">
              Authenticated Stream &amp; Download Workbench
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Test live authenticated calls using your randomized <code className="text-slate-200">X-Spark-Code</code> + <code className="text-slate-200">Bearer</code> token against asset downloads, AI streaming, and photo/file/folder analysis.
            </p>
          </div>
          <button
            type="button"
            onClick={handleVerifyAndLoadAssets}
            disabled={consoleBusy || !testCode.trim() || !testToken.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-100 text-slate-950 text-xs font-semibold hover:bg-white disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {consoleBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Radio className="w-3.5 h-3.5" />
            )}
            Verify &amp; List Streamable Assets
          </button>
        </div>

        {/* Credential Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="test-code" className="block text-xs text-slate-400 mb-1">
              X-Spark-Code
            </label>
            <input
              id="test-code"
              type="text"
              value={testCode}
              onChange={(e) => setTestCode(e.target.value)}
              placeholder="SPK-XXXX-XXXX"
              className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-amber-500/80"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="test-token" className="block text-xs text-slate-400 mb-1">
              Authorization Bearer Token
            </label>
            <input
              id="test-token"
              type="password"
              value={testToken}
              onChange={(e) => setTestToken(e.target.value)}
              placeholder="spk_live_..."
              className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-amber-500/80"
            />
          </div>
        </div>

        {consoleError && (
          <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3.5 py-2.5 text-xs text-red-200">
            {consoleError}
          </div>
        )}
        {consoleStatus && (
          <div className="rounded-lg bg-emerald-950/40 border border-emerald-800/60 px-3.5 py-2.5 text-xs text-emerald-200">
            {consoleStatus}
          </div>
        )}

        {/* Authenticated Asset Directory (Stream SSE or Direct Download incl. Unity ZIP) */}
        {remoteAssets.length > 0 && (
          <div className="border border-[#1E2636] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-[#0D1119] border-b border-[#1E2636] text-xs font-medium text-slate-300">
              Linked Studio Assets Available to External Systems ({remoteAssets.length})
            </div>
            <div className="divide-y divide-[#1E2636] max-h-60 overflow-y-auto">
              {remoteAssets.map((a) => (
                <div
                  key={a.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#171E2C]/50"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{a.title}</div>
                    <div className="text-xs font-mono text-slate-400">
                      {a.kind} · {a.downloadFormat} · {a.id}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleStreamAsset(a)}
                      disabled={consoleBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5 text-amber-400" />
                      Stream SSE
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadAsset(a)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Authenticated AI Stream + Folder/File Analysis Stream Trigger */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-[#1E2636]">
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-slate-300">
              Stream Linked AI (<code className="text-slate-400">POST /v1/ai/stream</code>)
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                className="flex-1 rounded-lg bg-[#0B0E14] border border-[#253044] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500/80"
              />
              <button
                type="button"
                onClick={handleStreamAi}
                disabled={consoleBusy || !testCode.trim() || !testToken.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Stream AI
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-medium text-slate-300">
              Stream Photo / File / Folder Analysis (<code className="text-slate-400">POST /v1/analyze/stream</code>)
            </div>
            <input
              ref={analyzeInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleAnalyzeUploadStream(e.target.files)}
            />
            <button
              type="button"
              onClick={() => analyzeInputRef.current?.click()}
              disabled={consoleBusy || !testCode.trim() || !testToken.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <FolderUp className="w-4 h-4 text-amber-400" />
              Select Photo, File(s), or Folder to Stream Analyze
            </button>
          </div>
        </div>

        {/* Live Output Box */}
        {(aiStreamText || streamOutput.length > 0) && (
          <div className="rounded-lg bg-[#080A0F] border border-[#1E2636] p-4 max-h-64 overflow-y-auto font-mono text-xs text-slate-200 whitespace-pre-wrap">
            {aiStreamText || streamOutput.join('\n\n')}
          </div>
        )}
      </div>

      {/* Row 3: SparkCode Audit Log */}
      <div className="bg-[#121722] border border-[#1E2636] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">SparkCode API Audit Trail</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Real-time log of authenticated and rejected requests across <code className="text-slate-300">/api/sparklink/v1/*</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await fetch('/api/sparklink/logs', { method: 'DELETE' });
              setLogs([]);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>

        {logs.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500">
            No SparkCode requests recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1119] text-slate-400 border-b border-[#1E2636]">
                <tr>
                  <th className="py-2.5 px-5 font-medium">Time</th>
                  <th className="py-2.5 px-4 font-medium">Code</th>
                  <th className="py-2.5 px-4 font-medium">Endpoint</th>
                  <th className="py-2.5 px-4 font-medium">HTTP</th>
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
                    <td className="py-2.5 px-4 font-mono text-amber-400 whitespace-nowrap">
                      {row.code}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-200 whitespace-nowrap">
                      {row.method} {row.path}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          row.status < 300
                            ? 'text-emerald-400'
                            : row.status < 500
                              ? 'text-amber-400'
                              : 'text-red-400'
                        }
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 max-w-md truncate">{row.summary}</td>
                    <td className="py-2.5 px-5 font-mono tabular-nums text-right text-slate-400 whitespace-nowrap">
                      {row.durationMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
