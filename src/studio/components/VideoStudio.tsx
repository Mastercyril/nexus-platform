import { Download, Film, Loader2, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { generateChamberVideo } from '../chamber-media';
import type { MotionVideoProject, MotionVideoScene } from '../types';

interface VideoStudioProps {
  videos: MotionVideoProject[];
  onVideoCreated: (project: MotionVideoProject) => void;
}

const VIDEO_STYLES = [
  'Cinematic Reel',
  'Architectural Reveal',
  'Kinetic Telemetry',
  'Sci-Fi Title Sequence',
  'Product Showcase',
];

function drawSceneFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: MotionVideoScene,
  localProgress: number,
  globalTime: number,
) {
  // Sky gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, scene.skyTop);
  bg.addColorStop(1, scene.skyBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Camera transform
  ctx.save();
  const cx = w * 0.5;
  const cy = h * 0.5;
  let scale = 1;
  let tx = 0;
  let ty = 0;
  if (scene.cameraMove === 'zoom-in') {
    scale = 1 + localProgress * 0.16;
  } else if (scene.cameraMove === 'pull-back') {
    scale = 1.16 - localProgress * 0.16;
  } else if (scene.cameraMove === 'pan-right') {
    tx = (localProgress - 0.5) * -w * 0.1;
  } else if (scene.cameraMove === 'dolly-up') {
    ty = (localProgress - 0.5) * h * 0.09;
  } else if (scene.cameraMove === 'orbit') {
    tx = Math.sin(localProgress * Math.PI * 2) * w * 0.04;
    scale = 1.04 + Math.cos(localProgress * Math.PI * 2) * 0.03;
  }

  ctx.translate(cx + tx, cy + ty);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);

  // Atmospheric sun/glow disc
  const glow = ctx.createRadialGradient(
    cx,
    h * 0.44,
    w * 0.02,
    cx,
    h * 0.44,
    w * 0.42,
  );
  glow.addColorStop(0, `${scene.accentColor}44`);
  glow.addColorStop(0.5, `${scene.secondaryColor}18`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Procedural Motif Geometry
  if (scene.motif === 'terrain' || scene.motif === 'architecture') {
    // Layered mountain / architectural horizon
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      const baseY = h * (0.58 + layer * 0.1);
      ctx.moveTo(0, h);
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const px = (i / steps) * w;
        const n =
          Math.sin(i * 0.55 + layer * 2.1 + globalTime * (0.25 + layer * 0.1)) *
            (28 - layer * 6) +
          Math.cos(i * 1.15 - layer * 1.4) * (16 - layer * 3);
        const ridge =
          scene.motif === 'architecture'
            ? Math.round(n / 14) * 14
            : n;
        ctx.lineTo(px, baseY + ridge);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle =
        layer === 0
          ? 'rgba(12, 16, 26, 0.55)'
          : layer === 1
            ? 'rgba(9, 13, 20, 0.78)'
            : '#07090E';
      ctx.fill();
    }
  } else if (scene.motif === 'orbital' || scene.motif === 'pulse-rings') {
    const ringCount = 6;
    for (let r = 0; r < ringCount; r++) {
      const radius = w * (0.08 + r * 0.055) * (0.95 + Math.sin(globalTime * 1.4 + r) * 0.05);
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy * 0.96,
        radius,
        scene.motif === 'orbital' ? radius * 0.36 : radius,
        scene.motif === 'orbital' ? Math.sin(globalTime * 0.4 + r * 0.3) * 0.3 : 0,
        0,
        Math.PI * 2,
      );
      ctx.strokeStyle = r % 2 === 0 ? `${scene.accentColor}99` : `${scene.secondaryColor}66`;
      ctx.lineWidth = r === 2 ? 2.4 : 1.2;
      ctx.stroke();

      // Orbiting satellite node
      const a = globalTime * (0.7 + r * 0.18) + r * 1.7;
      const nx = cx + Math.cos(a) * radius;
      const ny = cy * 0.96 + Math.sin(a) * (scene.motif === 'orbital' ? radius * 0.36 : radius);
      ctx.beginPath();
      ctx.arc(nx, ny, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = scene.accentColor;
      ctx.fill();
    }
  } else if (scene.motif === 'kinetic-grid') {
    // Perspective ground grid
    ctx.strokeStyle = `${scene.secondaryColor}44`;
    ctx.lineWidth = 1;
    const horizon = h * 0.52;
    for (let i = -10; i <= 10; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * (w * 0.04), horizon);
      ctx.lineTo(cx + i * (w * 0.17), h);
      ctx.stroke();
    }
    const offset = (globalTime * 48) % 36;
    for (let y = horizon + offset; y < h; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  } else {
    // Monolith columns with vertical rim highlight
    const colCount = 7;
    for (let i = 0; i < colCount; i++) {
      const spread = (i - (colCount - 1) / 2) * (w * 0.09);
      const colH = h * (0.28 + (1 - Math.abs(i - 3) / 4) * 0.34);
      const colW = w * 0.048;
      const x = cx + spread - colW / 2;
      const y = h * 0.8 - colH - Math.sin(globalTime * 1.4 + i * 0.6) * 10;

      ctx.fillStyle = '#0D121D';
      ctx.fillRect(x, y, colW, colH);
      ctx.strokeStyle = i === 3 ? scene.accentColor : `${scene.secondaryColor}66`;
      ctx.lineWidth = i === 3 ? 2 : 1;
      ctx.strokeRect(x, y, colW, colH);
    }
  }

  // Deterministic floating luminous particles
  const pCount = Math.round(scene.particleDensity * 48);
  for (let i = 0; i < pCount; i++) {
    const seed = i * 79.13;
    const px = ((Math.sin(seed) * 0.5 + 0.5) * w + globalTime * (12 + (i % 5) * 6)) % w;
    const py =
      ((Math.cos(seed * 1.3) * 0.5 + 0.5) * h - globalTime * (8 + (i % 4) * 5) + h * 10) % h;
    const rad = 1.2 + (i % 3) * 0.9;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fillStyle = i % 3 === 0 ? `${scene.accentColor}AA` : `${scene.secondaryColor}77`;
    ctx.fill();
  }

  ctx.restore();

  // Bottom cinematic scrim + kinetic caption
  const scrim = ctx.createLinearGradient(0, h * 0.68, 0, h);
  scrim.addColorStop(0, 'rgba(0,0,0,0)');
  scrim.addColorStop(1, 'rgba(5,7,11,0.88)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, h * 0.68, w, h * 0.32);

  // Subtle fade-in / fade-out caption opacity
  const alpha = Math.min(1, localProgress * 4.5, (1 - localProgress) * 4.5);
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.fillStyle = scene.accentColor;
  ctx.font = `600 ${Math.round(h * 0.022)}px "JetBrains Mono", monospace`;
  ctx.fillText(scene.title.toUpperCase(), w * 0.06, h * 0.84);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = `600 ${Math.round(h * 0.044)}px "Bricolage Grotesque", sans-serif`;
  ctx.fillText(scene.caption, w * 0.06, h * 0.91);
  ctx.restore();
}

export function VideoStudio({ videos, onVideoCreated }: VideoStudioProps) {
  const [selectedId, setSelectedId] = useState(videos[0]?.id ?? '');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(VIDEO_STYLES[0]);
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [durationSec, setDurationSec] = useState(12);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [recording, setRecording] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef(0);
  const playingRef = useRef(true);

  const project = videos.find((v) => v.id === selectedId) ?? videos[0];

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    timeRef.current = 0;
    setCurrentTime(0);
  }, [project?.id]);

  // Continuous 60fps canvas animation loop for live preview
  useEffect(() => {
    if (!project) return;
    let rafId = 0;
    let lastTs = performance.now();
    let uiSync = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      if (playingRef.current) {
        timeRef.current = (timeRef.current + dt) % Math.max(1, project.totalDurationSec);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          // Determine active scene
          let acc = 0;
          let activeScene = project.scenes[0];
          let localProgress = 0;
          for (const sc of project.scenes) {
            if (timeRef.current >= acc && timeRef.current <= acc + sc.durationSec) {
              activeScene = sc;
              localProgress = (timeRef.current - acc) / Math.max(0.1, sc.durationSec);
              break;
            }
            acc += sc.durationSec;
          }
          drawSceneFrame(ctx, canvas.width, canvas.height, activeScene, localProgress, timeRef.current);
        }
      }

      uiSync += dt;
      if (uiSync >= 0.08) {
        uiSync = 0;
        setCurrentTime(timeRef.current);
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [project]);

  const handleGenerate = async () => {
    const clean = prompt.trim();
    if (!clean || loading) return;
    setLoading(true);
    setError(null);
    try {
      const data = await generateChamberVideo(clean, style, aspectRatio, durationSec);
      onVideoCreated(data);
      setSelectedId(data.id);
      setPrompt('');
      setPlaying(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected video generation error.');
    } finally {
      setLoading(false);
    }
  };

  // Real MediaRecorder .webm export directly from the live motion canvas
  const handleRecordWebm = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !project || recording) return;
    if (typeof MediaRecorder === 'undefined') {
      setError('WebM video recording is not supported in this browser.');
      return;
    }

    setRecording(true);
    setError(null);
    timeRef.current = 0;
    setPlaying(true);
    playingRef.current = true;

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_500_000 });
      const chunks: Blob[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<void>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webm`;
          a.href = url;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          resolve();
        };
      });

      recorder.start();
      const recordMs = Math.min(project.totalDurationSec * 1000, 15000);
      await new Promise((r) => setTimeout(r, recordMs));
      recorder.stop();
      await done;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export WebM recording.');
    } finally {
      setRecording(false);
    }
  };

  const canvasDims =
    project?.aspectRatio === '9:16'
      ? { w: 540, h: 960 }
      : project?.aspectRatio === '1:1'
        ? { w: 720, h: 720 }
        : { w: 1280, h: 720 };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Brief Panel */}
      <div className="xl:col-span-4 bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Direct Motion Video</h2>
          <p className="mt-1 text-sm text-slate-400">
            Chamber makes the clip. If the free allowance is empty, you get a labelled animated preview.
          </p>
        </div>

        <div>
          <label htmlFor="video-prompt" className="block text-xs font-medium text-slate-300 mb-2">
            Sequence Brief
          </label>
          <textarea
            id="video-prompt"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the narrative arc, visual motifs, mood, and scene transitions..."
            className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/80 resize-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="video-style" className="block text-xs font-medium text-slate-300 mb-2">
              Motion Style
            </label>
            <select
              id="video-style"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500/80"
            >
              {VIDEO_STYLES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="video-dur" className="block text-xs font-medium text-slate-300 mb-2">
              Duration ({durationSec}s)
            </label>
            <input
              id="video-dur"
              type="range"
              min={6}
              max={20}
              step={2}
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              className="w-full accent-amber-500 mt-2"
            />
          </div>
        </div>

        <div>
          <div className="text-xs font-medium text-slate-300 mb-2">Frame Format</div>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0E14] border border-[#253044] rounded-lg">
            {(['16:9', '9:16', '1:1'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setAspectRatio(r)}
                className={`py-2 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                  aspectRatio === r
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {r}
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
              Directing Scenes...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Generate Motion Video
            </>
          )}
        </button>

        {/* Saved reels list */}
        <div className="pt-3 border-t border-[#1E2636] space-y-2">
          <div className="text-xs font-medium text-slate-400">Directed Reels</div>
          {videos.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setSelectedId(v.id)}
              className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                v.id === project?.id
                  ? 'bg-[#171E2C] border-amber-500/70 text-white'
                  : 'bg-[#0B0E14] border-[#1E2636] text-slate-300 hover:border-slate-600'
              }`}
            >
              <div className="text-sm font-medium truncate">{v.title}</div>
              <div className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                {v.aspectRatio} · {v.totalDurationSec}s · {v.scenes.length} scenes
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right Cinema Canvas & Timeline */}
      <div className="xl:col-span-8 space-y-5">
        {project && (
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1E2636] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">{project.title}</h3>
                <div className="mt-0.5 text-xs text-slate-400 flex items-center gap-2">
                  <span>{project.style}</span>
                  <span aria-hidden="true">·</span>
                  <span>{project.mood}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{project.bpm} BPM</span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRecordWebm}
                disabled={recording}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-100 text-slate-950 text-xs font-semibold hover:bg-white disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {recording ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Recording WebM...
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    Export WebM Video
                  </>
                )}
              </button>
            </div>

            {/* Live Canvas Viewport */}
            <div className="bg-[#080A0F] p-5 flex flex-col items-center justify-center gap-3">
              {project.previewLabel ? (
                <p className="text-sm font-semibold text-amber-300">{project.previewLabel}</p>
              ) : null}
              {project.videoUrl ? (
                <video
                  src={project.videoUrl}
                  controls
                  playsInline
                  className="max-h-[440px] w-auto max-w-full rounded-lg border border-[#1E2636]"
                />
              ) : (
                <canvas
                  ref={canvasRef}
                  width={canvasDims.w}
                  height={canvasDims.h}
                  className="max-h-[440px] w-auto max-w-full rounded-lg border border-[#1E2636]"
                />
              )}
            </div>

            {/* Scrubber & Transport Controls */}
            <div className="px-6 py-4 border-t border-[#1E2636] space-y-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? 'Pause playback' : 'Play sequence'}
                  className="p-2 rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    timeRef.current = 0;
                    setCurrentTime(0);
                  }}
                  aria-label="Restart video"
                  className="p-2 rounded-lg bg-[#0B0E14] border border-[#253044] text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={project.totalDurationSec}
                  step={0.05}
                  value={currentTime}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    timeRef.current = t;
                    setCurrentTime(t);
                  }}
                  aria-label="Timeline position"
                  className="flex-1 accent-amber-500"
                />
                <span className="font-mono tabular-nums text-xs text-slate-300 min-w-[78px] text-right">
                  {currentTime.toFixed(1)}s / {project.totalDurationSec}s
                </span>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">{project.directorNotes}</p>
            </div>
          </div>
        )}

        {/* Scene Storyboard Strip */}
        {project && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {project.scenes.map((sc, idx) => {
              const startOffset = project.scenes
                .slice(0, idx)
                .reduce((a, b) => a + b.durationSec, 0);
              const isCurrent =
                currentTime >= startOffset && currentTime < startOffset + sc.durationSec;

              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    timeRef.current = startOffset + 0.05;
                    setCurrentTime(startOffset + 0.05);
                  }}
                  className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#171E2C] border-amber-500/70'
                      : 'bg-[#121722] border-[#1E2636] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
                    <span>Scene 0{idx + 1}</span>
                    <span>{sc.durationSec}s</span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-white">{sc.title}</div>
                  <div className="mt-1 text-xs text-slate-400 line-clamp-2">{sc.caption}</div>
                  <div className="mt-3 flex items-center justify-between text-[11px] font-mono text-slate-400">
                    <span>{sc.cameraMove}</span>
                    <span>{sc.motif}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!project && (
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl p-12 text-center text-slate-400">
            <Film className="w-8 h-8 mx-auto mb-3 text-slate-500" />
            Direct your first motion video using the brief panel.
          </div>
        )}
      </div>
    </div>
  );
}
