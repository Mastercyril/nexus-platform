export type StudioTab =
  | 'images'
  | 'videos'
  | 'games'
  | 'analyzer'
  | 'connector';

export type AspectRatioOption = '16:9' | '1:1' | '4:3' | '9:16';

export interface GeneratedImageItem {
  id: string;
  title: string;
  prompt: string;
  style: string;
  aspectRatio: AspectRatioOption;
  createdAt: string;
  kind: 'svg' | 'raster';
  svgCode?: string;
  imageUrl?: string;
  palette: string[];
  compositionNotes: string;
}

export interface MotionVideoScene {
  id: string;
  title: string;
  caption: string;
  durationSec: number;
  skyTop: string;
  skyBottom: string;
  accentColor: string;
  secondaryColor: string;
  cameraMove: 'pan-right' | 'zoom-in' | 'orbit' | 'dolly-up' | 'pull-back';
  motif: 'architecture' | 'orbital' | 'terrain' | 'kinetic-grid' | 'monolith' | 'pulse-rings';
  particleDensity: number;
  energyLevel: number;
}

export interface MotionVideoProject {
  id: string;
  title: string;
  prompt: string;
  style: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  totalDurationSec: number;
  bpm: number;
  mood: string;
  createdAt: string;
  scenes: MotionVideoScene[];
  directorNotes: string;
  videoUrl?: string;
  previewLabel?: string;
}

export interface SparkWorldConfig {
  biome: 'basalt-citadel' | 'solar-canyon' | 'cryo-outpost' | 'obsidian-rift' | 'verdant-spire';
  skyTopHex: string;
  skyHorizonHex: string;
  fogHex: string;
  fogDensity: number;
  sunHex: string;
  groundHex: string;
  accentHex: string;
  hazardHex: string;
  arenaRadius: number;
  terrainRelief: number;
  playerCraftType: 'hover-striker' | 'aegis-mech' | 'orbital-skiff';
  playerSpeed: number;
  dashSpeed: number;
  fireCooldown: number;
  playerMaxHealth: number;
  enemyArchetype: 'sentinel-drone' | 'basalt-stalker' | 'vortex-turret';
  enemyBaseSpeed: number;
  enemyFireRate: number;
  wavesToWin: number;
  coresPerWave: number;
  gravityScale: number;
  ambientScale: 'pentatonic-minor' | 'dorian' | 'lydian';
}

export interface UnityScriptFile {
  path: string;
  language: 'csharp' | 'hlsl' | 'json';
  summary: string;
  code: string;
}

export interface UnitySparkGameProject {
  id: string;
  title: string;
  tagline: string;
  genre: string;
  prompt: string;
  unityVersion: string;
  renderPipeline: string;
  createdAt: string;
  overview: string;
  coreLoop: string[];
  sceneHierarchy: string[];
  worldConfig: SparkWorldConfig;
  scripts: UnityScriptFile[];
}

export interface FileAnalysisFinding {
  category: string;
  severity: 'info' | 'highlight' | 'warning';
  detail: string;
}

export interface FileAnalysisMetric {
  label: string;
  value: string;
}

export interface FileAnalysisReport {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  inspectionMode: 'multimodal' | 'text' | 'binary-forensic';
  createdAt: string;
  detectedType: string;
  executiveSummary: string;
  findings: FileAnalysisFinding[];
  metrics: FileAnalysisMetric[];
  recommendations: string[];
  detailedAnalysis: string;
}

export interface McpActivityLog {
  id: string;
  timestamp: string;
  method: string;
  toolName?: string;
  sessionId?: string;
  transport: 'sse-stream' | 'json';
  status: 'ok' | 'error';
  durationMs: number;
  summary: string;
}

export interface StudioArtifactSummary {
  id: string;
  kind: 'image' | 'video' | 'unity-spark-game' | 'file-analysis';
  title: string;
  createdAt: string;
  uri: string;
}

export type SparkLinkScope =
  | 'assets:read'
  | 'assets:download'
  | 'analyze:write'
  | 'ai:stream';

export interface SparkLinkCredentialPublic {
  id: string;
  label: string;
  code: string;
  tokenPrefix: string;
  scopes: SparkLinkScope[];
  createdAt: string;
  expiresAt: string | null;
  revoked: boolean;
  usageCount: number;
  lastUsedAt: string | null;
}

export interface SparkLinkMintResponse {
  credential: SparkLinkCredentialPublic;
  apiToken: string;
}

export interface SparkLinkAuditLog {
  id: string;
  timestamp: string;
  code: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  summary: string;
}

