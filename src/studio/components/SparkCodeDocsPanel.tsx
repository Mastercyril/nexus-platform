import { BookOpen, Check, Copy, Lock, Radio } from 'lucide-react';
import { useState } from 'react';

interface SparkCodeDocsPanelProps {
  baseUrl: string;
}

export function SparkCodeDocsPanel({ baseUrl }: SparkCodeDocsPanelProps) {
  const [lang, setLang] = useState<'curl' | 'typescript' | 'python'>('curl');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const apiBase = `${baseUrl}/api/sparklink/v1`;

  const copySnippet = async (id: string, content: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const authExample =
    lang === 'curl'
      ? `curl -X GET "${apiBase}/handshake" \\
  -H "X-Spark-Code: SPK-7K9M-4P2Q" \\
  -H "Authorization: Bearer spk_live_your_token_here"`
      : lang === 'typescript'
        ? `const headers = {
  "X-Spark-Code": process.env.SPARK_CODE!,
  "Authorization": \`Bearer \${process.env.SPARK_API_TOKEN}\`,
};

const res = await fetch("${apiBase}/handshake", { headers });
if (!res.ok) throw new Error(\`Auth failed: \${res.status}\`);
const session = await res.json();
console.log("Connected scopes:", session.scopes);`
        : `import os, httpx

headers = {
    "X-Spark-Code": os.environ["SPARK_CODE"],
    "Authorization": f"Bearer {os.environ['SPARK_API_TOKEN']}",
}
resp = httpx.get("${apiBase}/handshake", headers=headers)
resp.raise_for_status()
print(resp.json())`;

  const assetStreamAndDownloadExample =
    lang === 'curl'
      ? `# 1. List user-created images, motion videos, Unity Spark games, and analyses
curl -X GET "${apiBase}/assets" \\
  -H "X-Spark-Code: SPK-7K9M-4P2Q" \\
  -H "Authorization: Bearer spk_live_your_token_here"

# 2. Stream an asset over SSE (includes chunk index + SHA-256 checksum)
curl -N -X GET "${apiBase}/assets/game_solaris_rift/stream" \\
  -H "X-Spark-Code: SPK-7K9M-4P2Q" \\
  -H "Authorization: Bearer spk_live_your_token_here" \\
  -H "Accept: text/event-stream"

# 3. Download full Unity Spark project as a .zip (or .svg/.jpg image, .json video)
curl -L -o solaris-rift-unity.zip "${apiBase}/assets/game_solaris_rift/download" \\
  -H "X-Spark-Code: SPK-7K9M-4P2Q" \\
  -H "Authorization: Bearer spk_live_your_token_here"`
      : lang === 'typescript'
        ? `// Stream chunked asset bytes over SSE and verify integrity
const res = await fetch("${apiBase}/assets/game_solaris_rift/stream", {
  headers: {
    "X-Spark-Code": process.env.SPARK_CODE!,
    "Authorization": \`Bearer \${process.env.SPARK_API_TOKEN}\`,
    "Accept": "text/event-stream",
  },
});

const reader = res.body!.getReader();
const decoder = new TextDecoder();
let buffer = "";
let payload = "";

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const frames = buffer.split("\\n\\n");
  buffer = frames.pop() ?? "";
  for (const frame of frames) {
    const event = frame.match(/^event: (.+)$/m)?.[1];
    const raw = frame.match(/^data: (.+)$/m)?.[1];
    if (!raw) continue;
    const msg = JSON.parse(raw);
    if (event === "chunk") payload += msg.data;
    if (event === "complete") console.log("Verified SHA-256:", msg.sha256);
  }
}`
        : `import httpx, json

headers = {
    "X-Spark-Code": "SPK-7K9M-4P2Q",
    "Authorization": "Bearer spk_live_your_token_here",
}

# Direct binary download of a Unity Spark .zip package
with httpx.stream("GET", "${apiBase}/assets/game_solaris_rift/download", headers=headers) as r:
    r.raise_for_status()
    with open("solaris-rift-unity.zip", "wb") as f:
        for chunk in r.iter_bytes():
            f.write(chunk)`;

  const aiAndFolderAnalyzeExample =
    lang === 'curl'
      ? `# Stream AI connected to your SparkCode + Studio context
curl -N -X POST "${apiBase}/ai/stream" \\
  -H "X-Spark-Code: SPK-7K9M-4P2Q" \\
  -H "Authorization: Bearer spk_live_your_token_here" \\
  -H "Content-Type: application/json" \\
  -H "Accept: text/event-stream" \\
  -d '{"prompt": "Review my latest Unity Spark C# scripts for GC allocations"}'

# Upload a photo, file, or entire folder for streamed AI analysis
curl -N -X POST "${apiBase}/analyze/stream" \\
  -H "X-Spark-Code: SPK-7K9M-4P2Q" \\
  -H "Authorization: Bearer spk_live_your_token_here" \\
  -F "folderName=unity-combat-scripts" \\
  -F "prompt=Audit architecture and summarize any reference photos" \\
  -F "files=@./Assets/PlayerRig.cs" \\
  -F "paths=Assets/PlayerRig.cs" \\
  -F "files=@./ConceptArt/citadel.jpg" \\
  -F "paths=ConceptArt/citadel.jpg"`
      : lang === 'typescript'
        ? `// Stream AI analysis for a JSON batch of folder files (or use FormData for binary photos)
const res = await fetch("${apiBase}/analyze/stream", {
  method: "POST",
  headers: {
    "X-Spark-Code": process.env.SPARK_CODE!,
    "Authorization": \`Bearer \${process.env.SPARK_API_TOKEN}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    folderName: "spark-combat-module",
    prompt: "Analyze scripts and flag performance bottlenecks.",
    files: [
      { path: "Scripts/Manager.cs", mimeType: "text/plain", contentText: "public class Manager {}" },
      { path: "Config/arena.json", mimeType: "application/json", contentText: '{"arenaRadius": 36}' },
    ],
  }),
});

const reader = res.body!.getReader();
const decoder = new TextDecoder();
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  console.log(decoder.decode(value, { stream: true }));
}`
        : `import httpx

headers = {
    "X-Spark-Code": "SPK-7K9M-4P2Q",
    "Authorization": "Bearer spk_live_your_token_here",
}
files = [
    ("files", ("PlayerRig.cs", open("PlayerRig.cs", "rb"), "text/plain")),
    ("files", ("scene.png", open("scene.png", "rb"), "image/png")),
]
data = {
    "folderName": "unity-release-candidate",
    "paths": ["Scripts/PlayerRig.cs", "Art/scene.png"],
    "prompt": "Audit C# code and describe visual composition of scene.png",
}

with httpx.stream("POST", "${apiBase}/analyze/stream", headers=headers, files=files, data=data) as r:
    for line in r.iter_lines():
        if line:
            print(line)`;

  return (
    <div className="space-y-6">
      {/* Header & Language Switcher */}
      <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
            <BookOpen className="w-3.5 h-3.5" />
            SparkCode Streamable API v1 Reference
          </div>
          <h2 className="mt-1 font-display text-2xl font-bold text-white">
            Authentication &amp; Data Streaming Documentation
          </h2>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Complete integration guide for connecting external AI systems, build pipelines, and apps using randomized SparkCodes and scoped API tokens.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-[#253044] rounded-lg">
          {(
            [
              ['curl', 'cURL'],
              ['typescript', 'TypeScript'],
              ['python', 'Python'],
            ] as const
          ).map(([id, text]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLang(id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                lang === id
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {text}
            </button>
          ))}
        </div>
      </div>

      {/* Section 1: Authentication */}
      <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-base font-display font-semibold text-white">
          <Lock className="w-4 h-4 text-amber-400" />
          01. Dual-Factor Authentication Contract
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">
          Every request to <code className="font-mono text-slate-100">/api/sparklink/v1/*</code> requires{' '}
          <strong className="text-white">both</strong> your randomized pairing code and its bound API token in HTTP headers. Never pass tokens in URL query parameters. Tokens are stored server-side exclusively as SHA-256 digests and verified in constant time.
        </p>

        <div className="overflow-x-auto border border-[#1E2636] rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0D1119] text-slate-400 border-b border-[#1E2636]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Header</th>
                <th className="py-2.5 px-4 font-medium">Format</th>
                <th className="py-2.5 px-4 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2636] text-slate-300">
              <tr>
                <td className="py-2.5 px-4 font-mono text-amber-400">X-Spark-Code</td>
                <td className="py-2.5 px-4 font-mono">SPK-XXXX-XXXX</td>
                <td className="py-2.5 px-4">Randomized 8-character Crockford pairing identifier linked to your studio workspace.</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-mono text-amber-400">Authorization</td>
                <td className="py-2.5 px-4 font-mono">Bearer spk_live_...</td>
                <td className="py-2.5 px-4">192-bit cryptographic API token paired to the code above. Shown once on minting.</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-mono text-amber-400">Accept</td>
                <td className="py-2.5 px-4 font-mono">text/event-stream</td>
                <td className="py-2.5 px-4">Required on streaming endpoints to receive progressive Server-Sent Events frames.</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          {[
            ['assets:read', 'List studio assets and stream chunks via SSE.'],
            ['assets:download', 'Download raw images, video JSON, and Unity .zip bundles.'],
            ['analyze:write', 'Upload photos, files, and folders for AI analysis.'],
            ['ai:stream', 'Stream contextual Gemini AI responses tied to your SparkCode.'],
          ].map(([scope, desc]) => (
            <div key={scope} className="rounded-lg bg-[#0B0E14] border border-[#1E2636] p-3">
              <div className="font-mono font-semibold text-white">{scope}</div>
              <div className="mt-1 text-slate-400 leading-relaxed">{desc}</div>
            </div>
          ))}
        </div>

        <div className="rounded-lg overflow-hidden border border-[#1E2636]">
          <div className="px-4 py-2 bg-[#0D1119] border-b border-[#1E2636] flex items-center justify-between text-xs text-slate-400">
            <span>Handshake Verification Example</span>
            <button
              type="button"
              onClick={() => void copySnippet('auth', authExample)}
              className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
            >
              {copiedId === 'auth' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedId === 'auth' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="p-4 bg-[#080A0F] overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
            <code>{authExample}</code>
          </pre>
        </div>
      </div>

      {/* Section 2: Endpoint Catalog */}
      <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-base font-display font-semibold text-white">
          <Radio className="w-4 h-4 text-amber-400" />
          02. Streaming &amp; Download Endpoints
        </div>

        <div className="overflow-x-auto border border-[#1E2636] rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0D1119] text-slate-400 border-b border-[#1E2636]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Method &amp; Path</th>
                <th className="py-2.5 px-4 font-medium">Scope</th>
                <th className="py-2.5 px-4 font-medium">Response Type</th>
                <th className="py-2.5 px-4 font-medium">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2636] text-slate-300">
              <tr>
                <td className="py-2.5 px-4 font-mono text-white whitespace-nowrap">GET /v1/handshake</td>
                <td className="py-2.5 px-4 font-mono text-slate-400">Any valid pair</td>
                <td className="py-2.5 px-4 font-mono">application/json</td>
                <td className="py-2.5 px-4">Verifies pairing code + token and returns active scopes and endpoint URLs.</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-mono text-white whitespace-nowrap">GET /v1/assets</td>
                <td className="py-2.5 px-4 font-mono text-amber-400">assets:read</td>
                <td className="py-2.5 px-4 font-mono">application/json</td>
                <td className="py-2.5 px-4">Lists images, motion videos, Unity Spark games, and analyses. Optional <code>?kind=image|video|unity-spark-game|file-analysis</code>.</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-mono text-white whitespace-nowrap">GET /v1/assets/:id/stream</td>
                <td className="py-2.5 px-4 font-mono text-amber-400">assets:read</td>
                <td className="py-2.5 px-4 font-mono">text/event-stream</td>
                <td className="py-2.5 px-4">Streams asset in 8 KB SSE chunks (<code>meta</code> → <code>chunk</code> → <code>complete</code>) with SHA-256 checksum.</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-mono text-white whitespace-nowrap">GET /v1/assets/:id/download</td>
                <td className="py-2.5 px-4 font-mono text-amber-400">assets:download</td>
                <td className="py-2.5 px-4 font-mono">binary / zip / svg</td>
                <td className="py-2.5 px-4">Direct attachment download with <code>X-Content-SHA256</code>. Unity games are packaged as ready-to-import <code>.zip</code> archives.</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-mono text-white whitespace-nowrap">POST /v1/ai/stream</td>
                <td className="py-2.5 px-4 font-mono text-amber-400">ai:stream</td>
                <td className="py-2.5 px-4 font-mono">text/event-stream</td>
                <td className="py-2.5 px-4">Streams real-time Gemini responses (<code>meta</code> → <code>delta</code> → <code>complete</code>) aware of your linked studio artifacts.</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-mono text-white whitespace-nowrap">POST /v1/analyze/stream</td>
                <td className="py-2.5 px-4 font-mono text-amber-400">analyze:write</td>
                <td className="py-2.5 px-4 font-mono">text/event-stream</td>
                <td className="py-2.5 px-4">Accepts multipart or JSON photos, single files, or folders (up to 30 files) and streams <code>scanning</code> → <code>file_indexed</code> → <code>complete</code>.</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Asset Streaming & Downloading Code */}
        <div className="rounded-lg overflow-hidden border border-[#1E2636]">
          <div className="px-4 py-2 bg-[#0D1119] border-b border-[#1E2636] flex items-center justify-between text-xs text-slate-400">
            <span>Streaming &amp; Downloading Images, Videos, and Unity Spark ZIPs</span>
            <button
              type="button"
              onClick={() => void copySnippet('assets', assetStreamAndDownloadExample)}
              className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
            >
              {copiedId === 'assets' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedId === 'assets' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="p-4 bg-[#080A0F] overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
            <code>{assetStreamAndDownloadExample}</code>
          </pre>
        </div>

        {/* AI Stream & Folder Analysis Code */}
        <div className="rounded-lg overflow-hidden border border-[#1E2636]">
          <div className="px-4 py-2 bg-[#0D1119] border-b border-[#1E2636] flex items-center justify-between text-xs text-slate-400">
            <span>AI Streaming &amp; Photo / File / Folder Analysis</span>
            <button
              type="button"
              onClick={() => void copySnippet('analyze', aiAndFolderAnalyzeExample)}
              className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
            >
              {copiedId === 'analyze' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedId === 'analyze' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="p-4 bg-[#080A0F] overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
            <code>{aiAndFolderAnalyzeExample}</code>
          </pre>
        </div>

        {/* SSE Wire Contract & HTTP Status Codes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="rounded-lg bg-[#0B0E14] border border-[#1E2636] p-4 space-y-2">
            <div className="text-xs font-semibold text-white">SSE Frame Event Types</div>
            <ul className="space-y-1.5 text-xs text-slate-400 font-mono">
              <li><span className="text-amber-400">event: meta</span> — Stream header, filename, MIME, SHA-256</li>
              <li><span className="text-amber-400">event: chunk</span> — Sequenced asset payload chunk (index/total)</li>
              <li><span className="text-amber-400">event: delta</span> — Incremental AI text token fragment</li>
              <li><span className="text-amber-400">event: scanning / file_indexed</span> — Folder upload progress</li>
              <li><span className="text-amber-400">event: complete</span> — Terminal verification &amp; report payload</li>
              <li><span className="text-red-400">event: error</span> — Structured upstream or validation error</li>
            </ul>
          </div>

          <div className="rounded-lg bg-[#0B0E14] border border-[#1E2636] p-4 space-y-2">
            <div className="text-xs font-semibold text-white">Error Handling &amp; Security Practices</div>
            <ul className="space-y-1.5 text-xs text-slate-400">
              <li><span className="font-mono text-slate-200">401 Unauthorized</span> — Missing, invalid, expired, or revoked code/token pair.</li>
              <li><span className="font-mono text-slate-200">403 Forbidden</span> — Valid credentials lacking the endpoint&rsquo;s required scope.</li>
              <li><span className="font-mono text-slate-200">413 Payload Too Large</span> — Single file exceeds 25 MB or folder exceeds 30 files.</li>
              <li>Rotate tokens regularly and revoke compromised SparkCodes immediately from the SparkCode API tab.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
