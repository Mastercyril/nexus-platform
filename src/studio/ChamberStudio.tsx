import {
  FileSearch,
  Film,
  Gamepad2,
  Image as ImageIcon,
  Menu,
  Play,
  Plug,
  X,
} from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { ConnectorStudio } from './components/ConnectorStudio';
import { FileAnalyzerStudio } from './components/FileAnalyzerStudio';
import { GameStudio } from './components/GameStudio';
import { ImageStudio } from './components/ImageStudio';
import { VideoStudio } from './components/VideoStudio';

const SparkGameViewport = lazy(() =>
  import('./components/SparkGameViewport').then((mod) => ({ default: mod.SparkGameViewport })),
);
import { STARTER_GAMES, STARTER_IMAGES, STARTER_VIDEO } from './data/presets';
import type {
  FileAnalysisReport,
  GeneratedImageItem,
  MotionVideoProject,
  StudioTab,
  UnitySparkGameProject,
} from './types';

const NAV_ITEMS: Array<{ id: StudioTab; label: string; icon: typeof Gamepad2 }> = [
  { id: 'images', label: 'Image', icon: ImageIcon },
  { id: 'videos', label: 'Video', icon: Film },
  { id: 'games', label: 'Game', icon: Gamepad2 },
  { id: 'analyzer', label: 'File/Folder Analyzer', icon: FileSearch },
  { id: 'connector', label: 'Connectors', icon: Plug },
];

export default function ChamberStudio() {
  const [activeTab, setActiveTab] = useState<StudioTab>('images');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Studio collections seeded with high-craft starter items
  const [images, setImages] = useState<GeneratedImageItem[]>(STARTER_IMAGES);
  const [videos, setVideos] = useState<MotionVideoProject[]>([STARTER_VIDEO]);
  const [games, setGames] = useState<UnitySparkGameProject[]>(STARTER_GAMES);
  const [selectedGameId, setSelectedGameId] = useState<string>(STARTER_GAMES[0].id);
  const [reports, setReports] = useState<FileAnalysisReport[]>([]);

  // Full-viewport 3D Unity Spark Playtest Mode
  const [playtestGame, setPlaytestGame] = useState<UnitySparkGameProject | null>(null);

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const selectedGame = games.find((g) => g.id === selectedGameId) ?? games[0];

  // When playtesting a 3D Unity Spark game, switch to pure 100vw x 100vh Game Shell
  if (playtestGame) {
    return (
      <Suspense fallback={<div className="grid min-h-screen place-items-center bg-[#0B0E14] text-slate-300">Loading the arena…</div>}>
        <SparkGameViewport game={playtestGame} onExit={() => setPlaytestGame(null)} />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0E14] text-[#F1F5F9] flex">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0E121B] border-r border-[#1E2636]">
        <div className="h-16 px-6 flex items-center border-b border-[#1E2636]">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            Chamber Studio
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Studio workspaces">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#171E2C] text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#141925]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : 'text-slate-500'}`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1E2636] text-xs text-slate-400 space-y-1.5">
          <div className="flex items-center justify-between">
            <span>Studio Assets</span>
            <span className="font-mono tabular-nums text-slate-200">
              {images.length + videos.length + games.length + reports.length}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Chamber</span>
            <span className="font-mono text-slate-300">/studio</span>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-50 w-64 max-w-[80vw] bg-[#0E121B] border-r border-[#1E2636] flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#1E2636]">
              <span className="font-display text-lg font-bold text-white whitespace-nowrap">
                Chamber Studio
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#171E2C] text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : 'text-slate-500'}`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean Contextual Top Bar */}
        <header className="h-16 sticky top-0 z-20 bg-[#0B0E14]/95 border-b border-[#1E2636] px-6 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 text-slate-400 hover:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline">Workspace</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-white truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setPlaytestGame(selectedGame)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Play 3D Spark Game
            </button>
          </div>
        </header>

        {/* Active Studio Viewport */}
        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'games' && (
            <GameStudio
              games={games}
              selectedGameId={selectedGameId}
              onSelectGame={setSelectedGameId}
              onGameCreated={(game) => setGames((prev) => [game, ...prev])}
              onLaunchPlaytest={(game) => setPlaytestGame(game)}
            />
          )}

          {activeTab === 'images' && (
            <ImageStudio
              images={images}
              onImageCreated={(item) => setImages((prev) => [item, ...prev])}
            />
          )}

          {activeTab === 'videos' && (
            <VideoStudio
              videos={videos}
              onVideoCreated={(project) => setVideos((prev) => [project, ...prev])}
            />
          )}

          {activeTab === 'analyzer' && (
            <FileAnalyzerStudio
              reports={reports}
              onReportCreated={(report) => setReports((prev) => [report, ...prev])}
            />
          )}

          {activeTab === 'connector' && <ConnectorStudio />}
        </main>
      </div>
    </div>
  );
}
