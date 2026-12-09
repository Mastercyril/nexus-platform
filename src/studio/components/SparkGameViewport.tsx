import { ArrowLeft, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SparkThreeEngine, type SparkHudSnapshot } from '../engine/SparkThreeEngine';
import type { UnitySparkGameProject } from '../types';

interface SparkGameViewportProps {
  game: UnitySparkGameProject;
  onExit: () => void;
}

export function SparkGameViewport({ game, onExit }: SparkGameViewportProps) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SparkThreeEngine | null>(null);
  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState<SparkHudSnapshot>({
    phase: 'title',
    score: 0,
    wave: 1,
    totalWaves: game.worldConfig.wavesToWin,
    coresCollected: 0,
    coresTarget: game.worldConfig.coresPerWave,
    health: game.worldConfig.playerMaxHealth,
    maxHealth: game.worldConfig.playerMaxHealth,
    enemiesRemaining: 0,
    dashReady: 1,
    combo: 0,
  });

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const engine = new SparkThreeEngine(mountEl, game.worldConfig, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [game]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.setMuted(next);
  };

  const healthPct = Math.max(0, Math.min(100, Math.round((hud.health / Math.max(1, hud.maxHealth)) * 100)));
  const accent = game.worldConfig.accentHex;

  return (
    <div className="fixed inset-0 z-50 w-screen h-screen overflow-hidden bg-[#0B0E14] select-none">
      {/* Isolated WebGL Canvas Container — never re-rendered by HUD updates */}
      <div ref={canvasMountRef} className="w-full h-full" />

      {/* TITLE SCREEN OVERLAY */}
      {hud.phase === 'title' && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between p-8 md:p-12 pointer-events-none">
          <div className="flex items-center justify-between pointer-events-auto">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-200 bg-[#0B0E14]/90 border border-slate-700/80 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Studio
            </button>
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-200 bg-[#0B0E14]/90 border border-slate-700/80 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              {muted ? 'Muted' : 'Audio On'}
            </button>
          </div>

          <div className="max-w-xl my-auto pointer-events-auto">
            {/* Bespoke SVG Title Lockup */}
            <svg
              viewBox="0 0 420 52"
              className="w-56 h-8 mb-4"
              aria-hidden="true"
            >
              <polygon points="8,26 24,8 40,26 24,44" fill="none" stroke={accent} strokeWidth="2.5" />
              <polygon points="24,15 33,26 24,37 15,26" fill={accent} />
              <line x1="54" y1="26" x2="176" y2="26" stroke={accent} strokeWidth="1.5" strokeOpacity="0.6" />
              <text
                x="188"
                y="31"
                fill="#E2E8F0"
                fontSize="14"
                fontWeight="600"
                letterSpacing="2.4"
                fontFamily="JetBrains Mono, monospace"
              >
                UNITY SPARK 3D
              </text>
            </svg>

            <h1 className="font-display text-4xl md:text-6xl font-bold tracking-tight text-white drop-shadow-md">
              {game.title}
            </h1>
            <p className="mt-3 text-base md:text-lg text-slate-200 max-w-lg leading-relaxed">
              {game.tagline}
            </p>

            <div className="mt-8 flex items-center gap-4">
              <button
                type="button"
                onClick={() => engineRef.current?.startNewGame()}
                style={{ backgroundColor: accent }}
                className="inline-flex items-center gap-2.5 px-7 py-3.5 text-sm font-semibold text-slate-950 rounded-lg hover:brightness-110 transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                Play Mission
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs md:text-sm text-slate-300 font-mono">
            <span>WASD Move · Mouse Aim · Click / F Fire · Space Dash · Esc Pause</span>
            <span className="hidden sm:inline text-slate-400">
              {game.genre} · {game.worldConfig.wavesToWin} Waves
            </span>
          </div>
        </div>
      )}

      {/* ACTIVE GAMEPLAY PERIMETER HUD (pointer-events: none, zero backdrop-blur) */}
      {hud.phase === 'playing' && (
        <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between p-5">
          <div className="flex items-start justify-between gap-4">
            {/* Top-left: Shield & Dash */}
            <div className="bg-[#0B0E14]/88 border border-slate-700/70 rounded-lg px-4 py-3 min-w-[210px]">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Hull Integrity</span>
                <span className="font-mono tabular-nums text-slate-100 font-semibold">
                  {hud.health} / {hud.maxHealth}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className="h-full transition-transform duration-150 origin-left"
                  style={{
                    transform: `scaleX(${healthPct / 100})`,
                    backgroundColor: healthPct < 35 ? '#EF4444' : accent,
                  }}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between text-xs text-slate-400">
                <span>Thruster Dash</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {Math.round(hud.dashReady * 100)}%
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-sky-400 origin-left"
                  style={{ transform: `scaleX(${hud.dashReady})` }}
                />
              </div>
            </div>

            {/* Top-center: Wave, Cores, Score */}
            <div className="bg-[#0B0E14]/88 border border-slate-700/70 rounded-lg px-5 py-2.5 flex items-center gap-6">
              <div>
                <div className="text-[11px] text-slate-400">Wave</div>
                <div className="font-mono tabular-nums text-lg font-semibold text-white">
                  {hud.wave}/{hud.totalWaves}
                </div>
              </div>
              <div className="h-7 w-px bg-slate-700/70" />
              <div>
                <div className="text-[11px] text-slate-400">Cores</div>
                <div className="font-mono tabular-nums text-lg font-semibold" style={{ color: accent }}>
                  {hud.coresCollected}/{hud.coresTarget}
                </div>
              </div>
              <div className="h-7 w-px bg-slate-700/70" />
              <div>
                <div className="text-[11px] text-slate-400">Hostiles</div>
                <div className="font-mono tabular-nums text-lg font-semibold text-slate-100">
                  {hud.enemiesRemaining}
                </div>
              </div>
              <div className="h-7 w-px bg-slate-700/70" />
              <div>
                <div className="text-[11px] text-slate-400">Score</div>
                <div className="font-mono tabular-nums text-lg font-semibold text-white">
                  {hud.score.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Top-right: Audio & Pause controls */}
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="p-2.5 bg-[#0B0E14]/88 border border-slate-700/70 rounded-lg text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                aria-label="Pause game"
                className="p-2.5 bg-[#0B0E14]/88 border border-slate-700/70 rounded-lg text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
            <span>WASD Move · Mouse Aim · Click Fire · Space Dash</span>
            {hud.combo > 1 && (
              <span className="font-semibold tabular-nums" style={{ color: accent }}>
                {hud.combo}x Chain
              </span>
            )}
          </div>
        </div>
      )}

      {/* PAUSE / VICTORY / GAME OVER MODAL */}
      {(hud.phase === 'paused' || hud.phase === 'victory' || hud.phase === 'gameover') && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B0E14]/80 p-6">
          <div className="w-full max-w-md bg-[#121722] border border-slate-700/80 rounded-xl p-8">
            <div className="text-xs font-mono text-slate-400">
              {game.title} · Wave {hud.wave} of {hud.totalWaves}
            </div>
            <h2 className="mt-2 font-display text-3xl font-bold text-white">
              {hud.phase === 'paused'
                ? 'Simulation Paused'
                : hud.phase === 'victory'
                  ? 'Sector Stabilized'
                  : 'Hull Breached'}
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              {hud.phase === 'paused'
                ? 'Resume your 3D Unity Spark playtest or return to inspect the C# codebase.'
                : hud.phase === 'victory'
                  ? 'All hostile waves neutralized and every energy core secured.'
                  : 'Your craft took critical damage. Adjust your dash timing and retry the wave.'}
            </p>

            <div className="mt-6 grid grid-cols-2 gap-4 py-4 border-y border-slate-800">
              <div>
                <div className="text-xs text-slate-400">Final Score</div>
                <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-white">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Wave Reached</div>
                <div className="mt-1 font-mono tabular-nums text-2xl font-semibold" style={{ color: accent }}>
                  {hud.wave} / {hud.totalWaves}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {hud.phase === 'paused' ? (
                <button
                  type="button"
                  onClick={() => engineRef.current?.togglePause()}
                  style={{ backgroundColor: accent }}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-950 rounded-lg hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => engineRef.current?.startNewGame()}
                  style={{ backgroundColor: accent }}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-950 rounded-lg hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  Play Again
                </button>
              )}

              <button
                type="button"
                onClick={onExit}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-200 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" />
                Return to Studio
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
