import JSZip from 'jszip';
import {
  Check,
  Code2,
  Copy,
  Download,
  Gamepad2,
  Layers,
  Loader2,
  Play,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type { UnitySparkGameProject } from '../types';

interface GameStudioProps {
  games: UnitySparkGameProject[];
  selectedGameId: string;
  onSelectGame: (id: string) => void;
  onGameCreated: (game: UnitySparkGameProject) => void;
  onLaunchPlaytest: (game: UnitySparkGameProject) => void;
}

const GENRE_OPTIONS = [
  '3D Hover Arena',
  'Tactical Mech Defense',
  'Orbital Spire Assault',
  'Canyon Relic Extraction',
];

export function GameStudio({
  games,
  selectedGameId,
  onSelectGame,
  onGameCreated,
  onLaunchPlaytest,
}: GameStudioProps) {
  const [prompt, setPrompt] = useState('');
  const [genre, setGenre] = useState(GENRE_OPTIONS[0]);
  const [difficulty, setDifficulty] = useState<'standard' | 'tactical' | 'intense'>('standard');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeScriptIdx, setActiveScriptIdx] = useState(0);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [exportingZip, setExportingZip] = useState(false);

  const selectedGame = games.find((g) => g.id === selectedGameId) ?? games[0];
  const activeScript =
    selectedGame?.scripts[activeScriptIdx] ?? selectedGame?.scripts[0] ?? null;

  const handleGenerate = async () => {
    const clean = prompt.trim();
    if (!clean || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/studio?op=game', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: clean, genre, difficulty }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate Unity Spark game.');
      onGameCreated(data as UnitySparkGameProject);
      onSelectGame(data.id);
      setActiveScriptIdx(0);
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected game generation error.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (!activeScript) return;
    await navigator.clipboard.writeText(activeScript.code);
    setCopiedPath(activeScript.path);
    setTimeout(() => setCopiedPath(null), 1800);
  };

  const handleExportUnityZip = async () => {
    if (!selectedGame || exportingZip) return;
    setExportingZip(true);
    try {
      const zip = new JSZip();
      for (const sc of selectedGame.scripts) {
        zip.file(sc.path, sc.code);
      }
      zip.file(
        'ProjectSettings/SparkWorldConfig.json',
        JSON.stringify(selectedGame.worldConfig, null, 2),
      );
      zip.file(
        'README.md',
        `# ${selectedGame.title}\n\n${selectedGame.tagline}\n\n- Target Engine: ${selectedGame.unityVersion}\n- Pipeline: ${selectedGame.renderPipeline}\n\n## Overview\n${selectedGame.overview}\n\n## Scene Hierarchy\n${selectedGame.sceneHierarchy.map((h) => `- ${h}`).join('\n')}\n`,
      );
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = `${selectedGame.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-unity-spark.zip`;
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } finally {
      setExportingZip(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Architect Panel */}
      <div className="xl:col-span-4 bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Unity Spark Game Builder
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Generate playable 3D worlds paired with Unity 6 C# MonoBehaviours and URP HLSL shaders.
          </p>
        </div>

        <div>
          <label htmlFor="game-prompt" className="block text-xs font-medium text-slate-300 mb-2">
            Game Concept &amp; World Design
          </label>
          <textarea
            id="game-prompt"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the biome, player craft or mech, enemy behaviors, combat pacing, and lighting..."
            className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/80 resize-none"
          />
        </div>

        <div>
          <label htmlFor="game-genre" className="block text-xs font-medium text-slate-300 mb-2">
            Genre Architecture
          </label>
          <select
            id="game-genre"
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500/80"
          >
            {GENRE_OPTIONS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="text-xs font-medium text-slate-300 mb-2">Combat Intensity</div>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0E14] border border-[#253044] rounded-lg">
            {(['standard', 'tactical', 'intense'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setDifficulty(lvl)}
                className={`py-2 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                  difficulty === lvl
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading || !prompt.trim()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Compiling Unity Spark World...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Generate Unity Spark Game
            </>
          )}
        </button>

        {/* Project Switcher */}
        <div className="pt-3 border-t border-[#1E2636] space-y-2">
          <div className="text-xs font-medium text-slate-400">Generated Projects</div>
          {games.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                onSelectGame(g.id);
                setActiveScriptIdx(0);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                g.id === selectedGame?.id
                  ? 'bg-[#171E2C] border-amber-500/70 text-white'
                  : 'bg-[#0B0E14] border-[#1E2636] text-slate-300 hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium truncate">{g.title}</span>
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: g.worldConfig.accentHex }}
                />
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {g.genre} · {g.scripts.length} files
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right Project Blueprint, Live Playtest CTA & Unity Codebase */}
      {selectedGame && (
        <div className="xl:col-span-8 space-y-6">
          {/* Hero Blueprint Header */}
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-xl">
                <div className="text-xs font-mono text-slate-400">
                  {selectedGame.unityVersion} · {selectedGame.genre}
                </div>
                <h3 className="mt-1 font-display text-2xl font-bold text-white">
                  {selectedGame.title}
                </h3>
                <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                  {selectedGame.overview}
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleExportUnityZip}
                  disabled={exportingZip}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  {exportingZip ? 'Packaging...' : 'Export Unity ZIP'}
                </button>
                <button
                  type="button"
                  onClick={() => onLaunchPlaytest(selectedGame)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Launch 3D Playtest
                </button>
              </div>
            </div>

            {/* Key Runtime Parameters Strip */}
            <div className="mt-6 pt-5 border-t border-[#1E2636] grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-400">Craft Archetype</div>
                <div className="mt-1 text-sm font-mono font-medium text-slate-100">
                  {selectedGame.worldConfig.playerCraftType}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Enemy Class</div>
                <div className="mt-1 text-sm font-mono font-medium text-slate-100">
                  {selectedGame.worldConfig.enemyArchetype}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Arena Radius</div>
                <div className="mt-1 text-sm font-mono tabular-nums font-medium text-slate-100">
                  {selectedGame.worldConfig.arenaRadius}m
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Wave Structure</div>
                <div className="mt-1 text-sm font-mono tabular-nums font-medium text-slate-100">
                  {selectedGame.worldConfig.wavesToWin} Waves · {selectedGame.worldConfig.coresPerWave} Cores
                </div>
              </div>
            </div>
          </div>

          {/* Core Loop & Scene Hierarchy */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white mb-3">
                <Gamepad2 className="w-4 h-4 text-amber-400" />
                Core Gameplay Loop
              </div>
              <ol className="space-y-2.5 text-sm text-slate-300">
                {selectedGame.coreLoop.map((step, i) => (
                  <li key={step} className="flex gap-2.5 leading-relaxed">
                    <span className="font-mono tabular-nums text-xs text-amber-400 pt-0.5">
                      0{i + 1}.
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white mb-3">
                <Layers className="w-4 h-4 text-sky-400" />
                Unity Scene Hierarchy
              </div>
              <ul className="space-y-2 text-xs font-mono text-slate-300">
                {selectedGame.sceneHierarchy.map((node) => (
                  <li
                    key={node}
                    className="px-2.5 py-1.5 rounded bg-[#0B0E14] border border-[#1E2636] truncate"
                    title={node}
                  >
                    {node}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Unity C# & Shader Inspector */}
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2636] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Code2 className="w-4 h-4 text-amber-400" />
                Unity C# &amp; URP Shader Codebase
              </div>
              {activeScript && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {copiedPath === activeScript.path ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy File
                    </>
                  )}
                </button>
              )}
            </div>

            {/* File tabs */}
            <div className="flex overflow-x-auto border-b border-[#1E2636] bg-[#0D1119] px-3 pt-2 gap-1">
              {selectedGame.scripts.map((sc, idx) => {
                const fileName = sc.path.split('/').pop() || sc.path;
                const active = idx === activeScriptIdx;
                return (
                  <button
                    key={sc.path}
                    type="button"
                    onClick={() => setActiveScriptIdx(idx)}
                    className={`px-3.5 py-2 text-xs font-mono border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-amber-500 text-white bg-[#121722]'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {fileName}
                  </button>
                );
              })}
            </div>

            {activeScript && (
              <div>
                <div className="px-5 py-2.5 bg-[#0E131D] border-b border-[#1E2636] flex items-center justify-between text-xs text-slate-400">
                  <span className="font-mono">{activeScript.path}</span>
                  <span>{activeScript.summary}</span>
                </div>
                <pre className="p-5 overflow-x-auto max-h-[420px] text-xs leading-relaxed font-mono text-slate-200 bg-[#080A0F]">
                  <code>{activeScript.code}</code>
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
