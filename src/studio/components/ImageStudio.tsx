import { Download, Image as ImageIcon, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { generateChamberImage } from '../chamber-media';
import type { AspectRatioOption, GeneratedImageItem } from '../types';

interface ImageStudioProps {
  images: GeneratedImageItem[];
  onImageCreated: (item: GeneratedImageItem) => void;
}

const IMAGE_STYLES = [
  'Architectural Concept',
  'Industrial Editorial',
  'Technical Isometric',
  'Atmospheric Matte Painting',
  'Minimalist Geometric Poster',
];

const ASPECT_RATIOS: AspectRatioOption[] = ['16:9', '1:1', '4:3', '9:16'];

export function ImageStudio({ images, onImageCreated }: ImageStudioProps) {
  const [selectedId, setSelectedId] = useState<string>(images[0]?.id ?? '');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(IMAGE_STYLES[0]);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('16:9');
  const [refineSelected, setRefineSelected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedRasterIds, setFailedRasterIds] = useState<Record<string, boolean>>({});

  const selected = useMemo(
    () => images.find((img) => img.id === selectedId) ?? images[0] ?? null,
    [images, selectedId],
  );

  // Safely render sanitized SVG via Object URL inside <img> (zero inline DOM injection)
  const [svgBlobUrl, setSvgBlobUrl] = useState<string | null>(null);
  useEffect(() => {
    if (selected?.kind === 'svg' && selected.svgCode) {
      const blob = new Blob([selected.svgCode], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      setSvgBlobUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setSvgBlobUrl(null);
    return undefined;
  }, [selected]);

  const handleGenerate = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || loading) return;
    setLoading(true);
    setError(null);

    try {
      const data = await generateChamberImage(
        refineSelected && selected ? `${cleanPrompt}. Refine: ${selected.prompt}` : cleanPrompt,
        style,
        aspectRatio,
      );
      onImageCreated(data);
      setSelectedId(data.id);
      setPrompt('');
      setRefineSelected(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected generation error.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportPng = () => {
    if (!selected) return;
    const src = selected.kind === 'svg' ? svgBlobUrl : selected.imageUrl;
    if (!src) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 1280;
      canvas.height = img.naturalHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const a = document.createElement('a');
      a.download = `${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
    };
    img.src = src;
  };

  const handleExportSvg = () => {
    if (!selected?.svgCode) return;
    const blob = new Blob([selected.svgCode], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = `${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Prompt & Controls Column */}
      <div className="xl:col-span-4 bg-[#121722] border border-[#1E2636] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Create Artwork</h2>
          <p className="mt-1 text-sm text-slate-400">
            Chamber makes the picture. If the free allowance is empty, you get a labelled animated preview.
          </p>
        </div>

        <div>
          <label htmlFor="image-prompt" className="block text-xs font-medium text-slate-300 mb-2">
            Visual Prompt
          </label>
          <textarea
            id="image-prompt"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe subject, architecture, lighting, mood, and focal framing..."
            className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/80 resize-none"
          />
        </div>

        <div>
          <label htmlFor="image-style" className="block text-xs font-medium text-slate-300 mb-2">
            Art Direction
          </label>
          <select
            id="image-style"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            className="w-full rounded-lg bg-[#0B0E14] border border-[#253044] px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500/80"
          >
            {IMAGE_STYLES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="text-xs font-medium text-slate-300 mb-2">Aspect Ratio</div>
          <div className="grid grid-cols-4 gap-1.5 p-1 bg-[#0B0E14] border border-[#253044] rounded-lg">
            {ASPECT_RATIOS.map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => setAspectRatio(ratio)}
                className={`py-2 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  aspectRatio === ratio
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {ratio}
              </button>
            ))}
          </div>
        </div>

        {selected?.kind === 'svg' && (
          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={refineSelected}
              onChange={(e) => setRefineSelected(e.target.checked)}
              className="rounded border-slate-600 bg-[#0B0E14] text-amber-500 focus:ring-amber-500"
            />
            Iterate on currently selected SVG composition
          </label>
        )}

        {error && (
          <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading || !prompt.trim()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Generating Artwork...
            </>
          ) : (
            <>
              {refineSelected ? <RefreshCw className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
              {refineSelected ? 'Refine Selected Image' : 'Generate Image'}
            </>
          )}
        </button>

        {/* Quick Prompt Inspiration */}
        <div className="pt-3 border-t border-[#1E2636] space-y-2">
          <div className="text-xs font-medium text-slate-400">Starter Briefs</div>
          <div className="space-y-1.5">
            {[
              'Brutalist geothermal observatory suspended over a misty volcanic fjord at sunrise',
              'Isometric cross-section of a deep-sea titanium research vessel with warm cabin lights',
              'Minimalist editorial poster of an orbital solar eclipse with brass meridian lines',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setPrompt(sample)}
                className="w-full text-left text-xs text-slate-400 hover:text-slate-100 py-1.5 px-2.5 rounded-md hover:bg-slate-800/60 transition-colors cursor-pointer line-clamp-2"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Stage & Gallery Column */}
      <div className="xl:col-span-8 space-y-6">
        {selected && (
          <div className="bg-[#121722] border border-[#1E2636] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1E2636] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">{selected.title}</h3>
                <div className="mt-0.5 text-xs text-slate-400 flex flex-wrap items-center gap-2">
                  <span>{selected.style}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{selected.aspectRatio}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selected.kind === 'svg' ? 'Layered Vector Master' : 'Studio Raster'}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {selected.kind === 'svg' && (
                  <button
                    type="button"
                    onClick={handleExportSvg}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B0E14] border border-[#253044] text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    SVG
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportPng}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 text-slate-950 text-xs font-semibold hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PNG
                </button>
              </div>
            </div>

            {/* Viewport */}
            <div className="bg-[#080A0F] p-5 flex items-center justify-center min-h-[380px]">
              {selected.kind === 'svg' && svgBlobUrl ? (
                <img
                  src={svgBlobUrl}
                  alt={selected.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[480px] w-auto max-w-full rounded-lg border border-[#1E2636]"
                />
              ) : selected.imageUrl && !failedRasterIds[selected.id] ? (
                <img
                  src={selected.imageUrl}
                  alt={selected.title}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedRasterIds((prev) => ({ ...prev, [selected.id]: true }))
                  }
                  className="max-h-[480px] w-auto max-w-full rounded-lg object-contain border border-[#1E2636]"
                />
              ) : (
                <div className="w-full h-80 rounded-lg bg-gradient-to-br from-slate-900 to-slate-800 border border-[#1E2636] flex flex-col items-center justify-center text-slate-400 gap-2">
                  <ImageIcon className="w-8 h-8 text-amber-500/70" />
                  <span className="text-sm font-medium text-slate-200">{selected.title}</span>
                </div>
              )}
            </div>

            {/* Composition Notes & Palette */}
            <div className="px-6 py-4 border-t border-[#1E2636] flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                {selected.compositionNotes}
              </p>
              <div className="flex items-center gap-2">
                {selected.palette.map((hex) => (
                  <div key={hex} className="flex items-center gap-1.5" title={hex}>
                    <span
                      className="w-4 h-4 rounded-sm border border-white/15"
                      style={{ backgroundColor: hex }}
                    />
                    <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
                      {hex}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Studio Library Strip */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold text-slate-200">Studio Library</h4>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {images.length} {images.length === 1 ? 'asset' : 'assets'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {images.map((item) => {
              const active = selected?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#171E2C] border-amber-500/70'
                      : 'bg-[#121722] border-[#1E2636] hover:border-slate-600'
                  }`}
                >
                  <div className="text-sm font-medium text-slate-100 truncate">{item.title}</div>
                  <div className="mt-1 text-xs text-slate-400 flex items-center gap-1.5">
                    <span className="font-mono tabular-nums">{item.aspectRatio}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{item.style}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-1">
                    {item.palette.slice(0, 5).map((hex) => (
                      <span
                        key={hex}
                        className="h-2 flex-1 rounded-[2px]"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
