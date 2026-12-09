import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  FolderUp,
  Info,
  Loader2,
  Send,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { FileAnalysisReport } from '../types';

interface FileAnalyzerStudioProps {
  reports: FileAnalysisReport[];
  onReportCreated: (report: FileAnalysisReport) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileAnalyzerStudio({
  reports,
  onReportCreated,
}: FileAnalyzerStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadMode, setUploadMode] = useState<'single' | 'folder'>('single');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFolderFiles, setSelectedFolderFiles] = useState<File[]>([]);
  const [goalPrompt, setGoalPrompt] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReportId, setActiveReportId] = useState<string>(reports[0]?.id ?? '');

  // Live streaming follow-up Q&A on active report
  const [followUpQuestion, setFollowUpQuestion] = useState('');
  const [followUpAnswer, setFollowUpAnswer] = useState('');
  const [streamingAnswer, setStreamingAnswer] = useState(false);

  const activeReport =
    reports.find((r) => r.id === activeReportId) ?? reports[0] ?? null;

  const folderTotalBytes = selectedFolderFiles.reduce((acc, f) => acc + f.size, 0);
  const detectedFolderName = (() => {
    const first = selectedFolderFiles[0] as (File & { webkitRelativePath?: string }) | undefined;
    if (!first) return 'folder';
    if (first.webkitRelativePath && first.webkitRelativePath.includes('/')) {
      return first.webkitRelativePath.split('/')[0];
    }
    return 'selected-files';
  })();

  const handleAnalyze = async () => {
    if (loading) return;
    if (uploadMode === 'single' && !selectedFile) return;
    if (uploadMode === 'folder' && selectedFolderFiles.length === 0) return;

    setLoading(true);
    setError(null);
    setFollowUpAnswer('');

    try {
      const readFile = async (file: File) => {
        const textLike = /text|json|javascript|xml|csv|svg|html/i.test(file.type) || /\.(txt|md|json|js|ts|tsx|py|cs|csv|html|svg|css)$/i.test(file.name);
        const text = textLike && file.size < 1_500_000 ? (await file.text()).slice(0, 80000) : '';
        const withRel = file as File & { webkitRelativePath?: string };
        return {
          name: withRel.webkitRelativePath || file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          text,
        };
      };
      const payload = uploadMode === 'single' && selectedFile
        ? { op: 'analyze', prompt: goalPrompt.trim(), file: await readFile(selectedFile) }
        : {
            op: 'analyze-folder',
            prompt: goalPrompt.trim(),
            folderName: detectedFolderName,
            files: await Promise.all(selectedFolderFiles.slice(0, 12).map(readFile)),
          };
      const res = await fetch('/api/studio?op=' + payload.op, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      onReportCreated(data as FileAnalysisReport);
      setActiveReportId(data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected analysis error.');
    } finally {
      setLoading(false);
    }
  };

  const handleFollowUp = async () => {
    const q = followUpQuestion.trim();
    if (!q || !activeReport || streamingAnswer) return;
    setStreamingAnswer(true);
    setFollowUpAnswer('');
    setError(null);

    try {
      const res = await fetch('/api/studio?op=stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          op: 'stream',
          prompt: q,
          context: `You previously analyzed "${activeReport.filename}" (${activeReport.detectedType}, ${formatFileSize(activeReport.sizeBytes)}). Summary: ${activeReport.executiveSummary}\nDetailed Analysis:\n${activeReport.detailedAnalysis}`,
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not answer the follow-up.');
      setFollowUpAnswer(data.reply || '');
      setFollowUpQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Streaming follow-up failed.');
    } finally {
      setStreamingAnswer(false);
    }
  };

  const canAnalyze =
    uploadMode === 'single' ? Boolean(selectedFile) : selectedFolderFiles.length > 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Upload Panel */}
      <div className="xl:col-span-4 bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Photo, File &amp; Folder Analyzer
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Analyze photos, PDFs, audio, video, source code, Unity projects, binaries, or entire folders up to 30 files.
          </p>
        </div>

        {/* Mode Segmented Toggle */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0B0E14] border border-[#253044] rounded-lg">
          <button
            type="button"
            onClick={() => setUploadMode('single')}
            className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              uploadMode === 'single'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Photo / Single File
          </button>
          <button
            type="button"
            onClick={() => setUploadMode('folder')}
            className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              uploadMode === 'folder'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Entire Folder
          </button>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setSelectedFile(f);
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          className="hidden"
          {...({ webkitdirectory: "" } as Record<string, string>)}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            if (list.length > 0) setSelectedFolderFiles(list.slice(0, 30));
          }}
        />

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = Array.from(e.dataTransfer.files ?? []);
            if (dropped.length > 1 || uploadMode === 'folder') {
              setUploadMode('folder');
              setSelectedFolderFiles(dropped.slice(0, 30));
            } else if (dropped[0]) {
              setSelectedFile(dropped[0]);
            }
          }}
          onClick={() =>
            uploadMode === 'single'
              ? fileInputRef.current?.click()
              : folderInputRef.current?.click()
          }
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (uploadMode === 'single') fileInputRef.current?.click();
              else folderInputRef.current?.click();
            }
          }}
          className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
            dragOver
              ? 'border-amber-500 bg-amber-500/5'
              : 'border-[#253044] bg-[#0B0E14] hover:border-slate-500'
          }`}
        >
          {uploadMode === 'single' ? (
            <>
              <Upload className="w-7 h-7 mx-auto text-amber-400 mb-3" />
              {selectedFile ? (
                <div>
                  <div className="text-sm font-medium text-white truncate">{selectedFile.name}</div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-400">
                    {formatFileSize(selectedFile.size)} · {selectedFile.type || 'application/octet-stream'}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-sm font-medium text-slate-200">
                    Drop a photo or file here, or click to browse
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Multimodal vision/audio/PDF, UTF-8 code, or binary forensics
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <FolderUp className="w-7 h-7 mx-auto text-amber-400 mb-3" />
              {selectedFolderFiles.length > 0 ? (
                <div>
                  <div className="text-sm font-medium text-white truncate">
                    {detectedFolderName}/ ({selectedFolderFiles.length} files)
                  </div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-400">
                    {formatFileSize(folderTotalBytes)} total · up to 30 files indexed
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-sm font-medium text-slate-200">
                    Click to select a folder or drop multiple files
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Unity script folders, photo batches, or project directories
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div>
          <label htmlFor="analyze-goal" className="block text-xs font-medium text-slate-300 mb-2">
            Analysis Focus (Optional)
          </label>
          <textarea
            id="analyze-goal"
            rows={3}
            value={goalPrompt}
            onChange={(e) => setGoalPrompt(e.target.value)}
            placeholder="e.g. Audit Unity C# scripts across this folder, summarize photos, inspect binary headers..."
            className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/80 resize-none"
          />
        </div>

        {error && (
          <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleAnalyze}
          disabled={!canAnalyze || loading}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {uploadMode === 'folder' ? 'Analyzing Folder...' : 'Analyzing File...'}
            </>
          ) : (
            <>
              <FileSearch className="w-4 h-4" />
              {uploadMode === 'folder' ? 'Run Folder AI Analysis' : 'Run Deep AI Analysis'}
            </>
          )}
        </button>

        {reports.length > 0 && (
          <div className="pt-3 border-t border-[#1E2636] space-y-2">
            <div className="text-xs font-medium text-slate-400">Analyzed Files</div>
            {reports.map((rep) => (
              <button
                key={rep.id}
                type="button"
                onClick={() => {
                  setActiveReportId(rep.id);
                  setFollowUpAnswer('');
                }}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  rep.id === activeReport?.id
                    ? 'bg-[#171E2C] border-amber-500/70 text-white'
                    : 'bg-[#0B0E14] border-[#1E2636] text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="text-sm font-medium truncate">{rep.filename}</div>
                <div className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                  {formatFileSize(rep.sizeBytes)} · {rep.inspectionMode}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Right Analysis Report Viewport */}
      <div className="xl:col-span-8 space-y-6">
        {activeReport ? (
          <>
            <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E2636] pb-4">
                <div>
                  <h3 className="font-display text-xl font-bold text-white">
                    {activeReport.filename}
                  </h3>
                  <div className="mt-1 text-xs text-slate-400 flex flex-wrap items-center gap-2 font-mono">
                    <span>{activeReport.detectedType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatFileSize(activeReport.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Mode: {activeReport.inspectionMode}</span>
                  </div>
                </div>
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">
                {activeReport.executiveSummary}
              </p>

              {/* Metrics Strip */}
              {activeReport.metrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[#1E2636]">
                  {activeReport.metrics.slice(0, 8).map((m) => (
                    <div key={`${m.label}-${m.value}`}>
                      <div className="text-xs text-slate-400">{m.label}</div>
                      <div className="mt-1 text-sm font-mono tabular-nums font-semibold text-white">
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Key Findings */}
            <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-4">
              <h4 className="text-sm font-semibold text-white">Structured Findings</h4>
              <div className="divide-y divide-[#1E2636]">
                {activeReport.findings.map((f, idx) => (
                  <div key={`${f.category}-${idx}`} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                    {f.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                    ) : f.severity === 'highlight' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                    ) : (
                      <Info className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <div className="text-xs font-medium text-slate-200">
                        {f.category}
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="font-mono text-[11px] uppercase text-slate-400">
                          {f.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-300 leading-relaxed">{f.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Detailed Analysis & Recommendations */}
            <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
              <div>
                <h4 className="text-sm font-semibold text-white mb-2">Detailed Technical Breakdown</h4>
                <div className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed bg-[#0B0E14] border border-[#1E2636] rounded-lg p-4">
                  {activeReport.detailedAnalysis}
                </div>
              </div>

              {activeReport.recommendations.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-white mb-2">Recommended Actions</h4>
                  <ul className="space-y-1.5 text-sm text-slate-300 list-disc pl-5">
                    {activeReport.recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Live Streaming Follow-Up Q&A */}
              <div className="pt-4 border-t border-[#1E2636] space-y-3">
                <div className="text-xs font-medium text-slate-300">
                  Ask a Follow-Up Question (Streamed via SSE)
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={followUpQuestion}
                    onChange={(e) => setFollowUpQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleFollowUp();
                    }}
                    placeholder="Ask anything deeper about this uploaded file..."
                    className="flex-1 rounded-lg bg-[#0B0E14] border border-[#253044] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/80"
                  />
                  <button
                    type="button"
                    onClick={handleFollowUp}
                    disabled={streamingAnswer || !followUpQuestion.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 text-slate-950 text-xs font-semibold hover:bg-white disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {streamingAnswer ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Ask
                  </button>
                </div>
                {followUpAnswer && (
                  <div className="rounded-lg bg-[#0B0E14] border border-[#253044] p-4 text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {followUpAnswer}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-14 text-center">
            <FileSearch className="w-9 h-9 mx-auto text-amber-400/80 mb-3" />
            <h3 className="font-display text-lg font-semibold text-white">
              Ready to Inspect Any File
            </h3>
            <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
              Drop a Unity C# script, PDF spec, audio recording, video clip, image, dataset, or compiled binary on the left. ForgeSpark automatically selects multimodal inspection, source decoding, or binary header forensics.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
