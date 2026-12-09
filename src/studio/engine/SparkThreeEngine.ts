import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { SparkWorldConfig } from '../types';
import { SparkAudioSynth } from './sparkAudio';

export type SparkGamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export interface SparkHudSnapshot {
  phase: SparkGamePhase;
  score: number;
  wave: number;
  totalWaves: number;
  coresCollected: number;
  coresTarget: number;
  health: number;
  maxHealth: number;
  enemiesRemaining: number;
  dashReady: number; // 0 to 1
  combo: number;
}

interface ActiveProjectile {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  fromPlayer: boolean;
  life: number;
}

interface ActiveEnemy {
  group: THREE.Group;
  visorMat: THREE.MeshStandardMaterial;
  telegraphRing: THREE.Mesh;
  hp: number;
  maxHp: number;
  state: 'approach' | 'windup' | 'recover';
  timer: number;
  strafeSign: number;
  flashTimer: number;
}

interface ActiveCore {
  group: THREE.Group;
  phase: number;
}

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

// Reusable math scratchpad to avoid GC inside animation loop
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createProceduralGroundTexture(baseHex: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural stone / alloy grain
  for (let i = 0; i < 4800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const alpha = 0.025 + Math.random() * 0.04;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.4})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Precision survey grid lines
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let p = 0; p <= 512; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  // Subtle accent intersection crosshairs
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.28;
  for (let x = 64; x < 512; x += 128) {
    for (let y = 64; y < 512; y += 128) {
      ctx.fillRect(x - 3, y - 0.5, 6, 1);
      ctx.fillRect(x - 0.5, y - 3, 1, 6);
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SparkThreeEngine {
  private container: HTMLElement;
  private config: SparkWorldConfig;
  private onHudChange: (snapshot: SparkHudSnapshot) => void;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private audio = new SparkAudioSynth();

  private phase: SparkGamePhase = 'title';
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsedTime = 0;
  private hitstopTimer = 0;
  private shakeIntensity = 0;

  // Player state
  private playerGroup!: THREE.Group;
  private playerTurret!: THREE.Group;
  private playerHullMat!: THREE.MeshStandardMaterial;
  private playerPos = new THREE.Vector3(0, 0, 8);
  private playerVel = new THREE.Vector3();
  private aimWorldPoint = new THREE.Vector3(0, 0, -4);
  private playerHealth = 100;
  private playerInvuln = 0;
  private dashTimer = 0;
  private dashCooldown = 0;
  private dashBufferTimer = 0;
  private dashDir = new THREE.Vector3(0, 0, -1);
  private fireTimer = 0;
  private recoilAmount = 0;

  // Game progression
  private score = 0;
  private wave = 1;
  private coresCollected = 0;
  private combo = 0;
  private comboTimer = 0;
  private hudSyncTimer = 0;

  // Entities & pools
  private enemies: ActiveEnemy[] = [];
  private projectiles: ActiveProjectile[] = [];
  private cores: ActiveCore[] = [];
  private particles: ParticleSlot[] = [];
  private particleMesh!: THREE.InstancedMesh;
  private shadowTex!: THREE.CanvasTexture;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerActive = false;

  // Input state (separated held vs edge-triggered)
  private heldKeys = new Set<string>();
  private mouseDown = false;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    config: SparkWorldConfig,
    onHudChange: (snapshot: SparkHudSnapshot) => void,
  ) {
    this.container = container;
    this.config = config;
    this.onHudChange = onHudChange;
    this.audio.setScale(config.ambientScale);
    this.isSoftwareGl = detectSoftwareWebGL();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(config.skyHorizonHex);
    this.scene.fog = new THREE.FogExp2(config.fogHex, config.fogDensity);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.2, 260);
    this.camera.position.set(0, 22, 28);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Studio PMREM reflection environment on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.shadowTex = createContactShadowTexture();

    this.buildLighting();
    this.buildSkyAndTerrain();
    this.buildPlayerRig();
    this.buildParticlePool();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.emitHud(true);
    this.scheduleNextTick();
  }

  public groundHeightAt(x: number, z: number): number {
    const r = Math.hypot(x, z);
    const relief = this.config.terrainRelief;
    // Flat tactical central plaza with gently rolling mid-arena and rising natural outer ridge
    const gentleWave =
      Math.sin(x * 0.11) * Math.cos(z * 0.11) * 0.35 * relief +
      Math.sin(x * 0.045 + z * 0.05) * 0.25 * relief;
    const outerRise = Math.max(0, r - this.config.arenaRadius * 0.92) * 0.42;
    return gentleWave * Math.min(1, r / 12) + outerRise;
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(
      new THREE.Color(this.config.skyTopHex).lerp(new THREE.Color('#8BA9D6'), 0.45),
      new THREE.Color(this.config.groundHex),
      0.85,
    );
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(this.config.sunHex, 1.85);
    sun.position.set(28, 44, 20);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.set(1024, 1024);
    const d = this.config.arenaRadius * 1.15;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 120;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(this.config.accentHex, 0.55);
    rim.position.set(-26, 18, -28);
    this.scene.add(rim);
  }

  private buildSkyAndTerrain(): void {
    // Atmospheric sky dome with vertical gradient
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 32;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const grad = sctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, this.config.skyTopHex);
    grad.addColorStop(0.55, this.config.skyHorizonHex);
    grad.addColorStop(1, this.config.fogHex);
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 32, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(195, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
    );
    this.scene.add(skyDome);

    // Sprawling natural terrain extending well past the playable radius
    const terrainSize = this.config.arenaRadius * 5.6;
    const segs = 72;
    const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, this.groundHeightAt(x, z));
    }
    terrainGeo.computeVertexNormals();

    const groundTex = createProceduralGroundTexture(
      this.config.groundHex,
      this.config.accentHex,
    );
    groundTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const terrainMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.84,
      metalness: 0.16,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);

    // Subtle playable arena boundary beacon ring seated slightly above terrain
    const ringGeo = new THREE.RingGeometry(
      this.config.arenaRadius - 0.35,
      this.config.arenaRadius + 0.15,
      72,
    );
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: this.config.accentHex,
      transparent: true,
      opacity: 0.32,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.06;
    this.scene.add(ring);

    // Natural outdoor perimeter: instanced basalt cliffs & architectural monolith spires
    const rockCount = 56;
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    rockGeo.scale(1.15, 2.3, 1.0);
    rockGeo.translate(0, 1.15, 0); // bottom-center pivot
    const rockMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.config.groundHex).multiplyScalar(0.85),
      roughness: 0.9,
      metalness: 0.12,
    });
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockInst.castShadow = !this.isSoftwareGl;
    rockInst.receiveShadow = true;

    const baseTint = new THREE.Color(this.config.groundHex);
    for (let i = 0; i < rockCount; i++) {
      const angle = (i / rockCount) * Math.PI * 2 + (Math.sin(i * 17.3) * 0.08);
      const radius = this.config.arenaRadius + 3.2 + (i % 3) * 4.2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = this.groundHeightAt(x, z) - 0.5;
      const sx = 2.2 + ((i * 7) % 5) * 0.55;
      const sy = 2.6 + ((i * 11) % 6) * 0.95;
      const sz = 2.0 + ((i * 5) % 4) * 0.5;

      _quat.setFromEuler(new THREE.Euler(0, angle + i * 0.4, (i % 2 === 0 ? 1 : -1) * 0.08));
      _mat4.compose(_vecA.set(x, y, z), _quat, _scale.set(sx, sy, sz));
      rockInst.setMatrixAt(i, _mat4);

      const shade = 0.78 + ((i * 13) % 10) * 0.04;
      _color.copy(baseTint).multiplyScalar(shade);
      rockInst.setColorAt(i, _color);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    rockInst.computeBoundingSphere();
    this.scene.add(rockInst);

    // 4 architectural solar relay pylons positioned symmetrically outside the tactical ring
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const r = this.config.arenaRadius + 1.5;
      const px = Math.cos(angle) * r;
      const pz = Math.sin(angle) * r;
      const pylon = this.buildRelayPylon();
      pylon.position.set(px, this.groundHeightAt(px, pz) - 0.15, pz);
      pylon.lookAt(0, pylon.position.y, 0);
      this.scene.add(pylon);
    }
  }

  private buildRelayPylon(): THREE.Group {
    const group = new THREE.Group();
    const darkMetal = new THREE.MeshStandardMaterial({
      color: '#19202C',
      roughness: 0.42,
      metalness: 0.82,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: this.config.accentHex,
      emissive: this.config.accentHex,
      emissiveIntensity: 0.7,
      roughness: 0.22,
      metalness: 0.5,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.7, 1.8, 6), darkMetal);
    base.position.y = 0.9;
    base.castShadow = !this.isSoftwareGl;
    group.add(base);

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.95, 7.8, 0.95), darkMetal);
    shaft.position.y = 5.4;
    shaft.castShadow = !this.isSoftwareGl;
    group.add(shaft);

    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), trimMat);
    beacon.position.y = 10.1;
    group.add(beacon);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.12, 8, 24), trimMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 8.9;
    group.add(collar);

    return group;
  }

  private buildPlayerRig(): void {
    const group = new THREE.Group();
    const accent = new THREE.Color(this.config.accentHex);

    this.playerHullMat = new THREE.MeshStandardMaterial({
      color: '#D4DBE6',
      roughness: 0.34,
      metalness: 0.72,
    });
    const chassisDarkMat = new THREE.MeshStandardMaterial({
      color: '#1A2230',
      roughness: 0.68,
      metalness: 0.35,
    });
    const canopyMat = new THREE.MeshPhysicalMaterial({
      color: '#102438',
      roughness: 0.1,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.3,
    });

    // Grounded soft contact shadow
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 3.6),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.05;
    group.add(shadowPlane);

    // Primary chamfered chassis using ExtrudeGeometry
    const hullShape = new THREE.Shape();
    if (this.config.playerCraftType === 'aegis-mech') {
      hullShape.moveTo(-0.95, -0.85);
      hullShape.lineTo(0.95, -0.85);
      hullShape.lineTo(1.2, 0.2);
      hullShape.lineTo(0.7, 1.05);
      hullShape.lineTo(-0.7, 1.05);
      hullShape.lineTo(-1.2, 0.2);
      hullShape.closePath();
    } else {
      hullShape.moveTo(0, 1.45);
      hullShape.lineTo(1.15, -0.35);
      hullShape.lineTo(0.75, -1.15);
      hullShape.lineTo(-0.75, -1.15);
      hullShape.lineTo(-1.15, -0.35);
      hullShape.closePath();
    }

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.48,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.12,
      bevelSegments: 2,
    });
    hullGeo.rotateX(Math.PI / 2);
    const hullMesh = new THREE.Mesh(hullGeo, this.playerHullMat);
    hullMesh.position.y = 1.05;
    hullMesh.castShadow = !this.isSoftwareGl;
    group.add(hullMesh);

    // Underbody armored core
    const underCore = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.92, 0.42, 8), chassisDarkMat);
    underCore.position.y = 0.62;
    group.add(underCore);

    // Twin side thruster nacelles
    [-1.18, 1.18].forEach((xOff) => {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 1.5, 10), chassisDarkMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(xOff, 0.88, -0.2);
      pod.castShadow = !this.isSoftwareGl;
      group.add(pod);

      const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 8), glowMat);
      nozzle.rotation.x = -Math.PI / 2;
      nozzle.position.set(xOff, 0.88, -1.15);
      group.add(nozzle);
    });

    // Armored cockpit canopy
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 12), canopyMat);
    canopy.scale.set(0.95, 0.58, 1.35);
    canopy.position.set(0, 1.28, 0.12);
    group.add(canopy);

    // Gimballed pulse railgun turret
    const turret = new THREE.Group();
    turret.position.set(0, 1.48, 0.05);
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.24, 12), chassisDarkMat);
    turret.add(turretBase);

    const barrelLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.55), this.playerHullMat);
    barrelLeft.position.set(-0.22, 0.06, 0.72);
    turret.add(barrelLeft);

    const barrelRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.55), this.playerHullMat);
    barrelRight.position.set(0.22, 0.06, 0.72);
    turret.add(barrelRight);

    const railStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.3), glowMat);
    railStrip.position.set(0, 0.08, 0.75);
    turret.add(railStrip);

    group.add(turret);
    this.playerTurret = turret;
    this.playerGroup = group;

    const y0 = this.groundHeightAt(this.playerPos.x, this.playerPos.z);
    this.playerGroup.position.set(this.playerPos.x, y0, this.playerPos.z);
    this.scene.add(group);
  }

  private buildEnemyRig(): {
    group: THREE.Group;
    visorMat: THREE.MeshStandardMaterial;
    telegraphRing: THREE.Mesh;
  } {
    const group = new THREE.Group();
    const darkArmor = new THREE.MeshStandardMaterial({
      color: '#202633',
      roughness: 0.45,
      metalness: 0.78,
    });
    const trimArmor = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.72,
      metalness: 0.28,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: this.config.hazardHex,
      emissive: this.config.hazardHex,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.4,
    });

    // Contact shadow
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 2.8),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
    group.add(shadow);

    // Primary chassis
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), darkArmor);
    core.position.y = 1.45;
    core.castShadow = !this.isSoftwareGl;
    group.add(core);

    // Armored gyro ring
    const gyro = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.14, 8, 18), trimArmor);
    gyro.rotation.x = Math.PI / 2;
    gyro.position.y = 1.45;
    group.add(gyro);

    // Twin stabilizer blades
    [-1.1, 1.1].forEach((side) => {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 0.55), darkArmor);
      blade.position.set(side, 1.45, -0.1);
      group.add(blade);
    });

    // Forward targeting visor
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), visorMat);
    visor.position.set(0, 1.45, 0.68);
    group.add(visor);

    // Ground telegraph ring (scales up brightly during windup before attack)
    const telegraphRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.45, 24),
      new THREE.MeshBasicMaterial({
        color: this.config.hazardHex,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      }),
    );
    telegraphRing.rotation.x = -Math.PI / 2;
    telegraphRing.position.y = 0.12;
    group.add(telegraphRing);

    return { group, visorMat, telegraphRing };
  }

  private buildCoreRig(): THREE.Group {
    const group = new THREE.Group();
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: this.config.accentHex,
      emissive: this.config.accentHex,
      emissiveIntensity: 1.15,
      roughness: 0.15,
      metalness: 0.25,
      clearcoat: 1.0,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#D4A048',
      roughness: 0.28,
      metalness: 0.9,
    });

    const crystal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), crystalMat);
    crystal.position.y = 1.35;
    group.add(crystal);

    const gimbal = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.07, 8, 24), brassMat);
    gimbal.position.y = 1.35;
    group.add(gimbal);

    const baseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 0.92, 24),
      new THREE.MeshBasicMaterial({
        color: this.config.accentHex,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      }),
    );
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = 0.08;
    group.add(baseRing);

    return group;
  }

  private buildParticlePool(): void {
    const capacity = 160;
    const geo = new THREE.OctahedronGeometry(0.18, 0);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.particleMesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.particleMesh.frustumCulled = false;

    for (let i = 0; i < capacity; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        scale: 0,
        color: new THREE.Color('#ffffff'),
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color.set('#ffffff'));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleMesh);
  }

  private spawnBurst(origin: THREE.Vector3, hexColor: string, count: number, speed: number): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.pos.copy(origin);
        const theta = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.15) * 1.1;
        const spd = speed * (0.5 + Math.random() * 0.75);
        p.vel.set(Math.cos(theta) * spd, Math.abs(elev) * spd * 0.7 + 2.2, Math.sin(theta) * spd);
        p.maxLife = 0.32 + Math.random() * 0.28;
        p.life = p.maxLife;
        p.scale = 0.8 + Math.random() * 0.8;
        p.color.set(hexColor);
        spawned++;
      }
    }
  }

  public startNewGame(): void {
    this.clearDynamicEntities();
    this.score = 0;
    this.wave = 1;
    this.coresCollected = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.playerHealth = this.config.playerMaxHealth;
    this.playerInvuln = 0;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.fireTimer = 0;
    this.playerPos.set(0, 0, 6);
    this.playerVel.set(0, 0, 0);
    this.phase = 'playing';
    this.spawnWave(1);
    this.audio.playWaveClear();
    this.emitHud(true);
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.heldKeys.clear();
      this.mouseDown = false;
      this.emitHud(true);
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.lastTime = performance.now();
      this.emitHud(true);
    }
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  private clearDynamicEntities(): void {
    for (const e of this.enemies) this.scene.remove(e.group);
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const c of this.cores) this.scene.remove(c.group);
    this.enemies = [];
    this.projectiles = [];
    this.cores = [];
  }

  private spawnWave(waveNum: number): void {
    const enemyCount = 3 + waveNum * 2;
    const radius = this.config.arenaRadius * 0.78;
    for (let i = 0; i < enemyCount; i++) {
      const angle = (i / enemyCount) * Math.PI * 2 + waveNum * 0.5;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const rig = this.buildEnemyRig();
      rig.group.position.set(x, this.groundHeightAt(x, z), z);
      this.scene.add(rig.group);
      const hp = 2 + Math.floor(waveNum * 0.75);
      this.enemies.push({
        group: rig.group,
        visorMat: rig.visorMat,
        telegraphRing: rig.telegraphRing,
        hp,
        maxHp: hp,
        state: 'approach',
        timer: 1.0 + Math.random() * 1.6,
        strafeSign: i % 2 === 0 ? 1 : -1,
        flashTimer: 0,
      });
    }

    // Spawn collectible energy cores around the arena
    for (let i = 0; i < this.config.coresPerWave; i++) {
      const angle = (i / this.config.coresPerWave) * Math.PI * 2 + 0.4 + waveNum;
      const r = this.config.arenaRadius * (0.38 + (i % 2) * 0.24);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const coreGroup = this.buildCoreRig();
      coreGroup.position.set(x, this.groundHeightAt(x, z), z);
      this.scene.add(coreGroup);
      this.cores.push({ group: coreGroup, phase: i * 1.4 });
    }
  }

  private fireProjectile(origin: THREE.Vector3, dir: THREE.Vector3, fromPlayer: boolean): void {
    const color = fromPlayer ? this.config.accentHex : this.config.hazardHex;
    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(fromPlayer ? 0.14 : 0.18, fromPlayer ? 0.65 : 0.45, 4, 8),
      new THREE.MeshBasicMaterial({ color }),
    );
    mesh.position.copy(origin);
    mesh.quaternion.setFromUnitVectors(_vecC.set(0, 1, 0), dir);
    this.scene.add(mesh);

    const speed = fromPlayer ? 46 : 21;
    this.projectiles.push({
      mesh,
      vel: dir.clone().multiplyScalar(speed),
      fromPlayer,
      life: fromPlayer ? 1.45 : 2.5,
    });
  }

  private updateSimulation(dt: number): void {
    this.elapsedTime += dt;

    if (this.phase === 'title') {
      // Live atmospheric orbiting camera around the arena and hero craft
      const orbitAngle = this.elapsedTime * 0.24;
      const camR = 23;
      this.camera.position.set(
        Math.cos(orbitAngle) * camR,
        11.5 + Math.sin(this.elapsedTime * 0.45) * 1.4,
        Math.sin(orbitAngle) * camR,
      );
      this.camera.lookAt(0, 1.8, 0);
      this.playerGroup.position.y =
        this.groundHeightAt(this.playerPos.x, this.playerPos.z) + Math.sin(this.elapsedTime * 2.2) * 0.18;
      this.playerTurret.rotation.y = Math.sin(this.elapsedTime * 0.7) * 0.8;
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    // Cooldowns & timers
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.dashBufferTimer = Math.max(0, this.dashBufferTimer - dt);
    this.fireTimer = Math.max(0, this.fireTimer - dt);
    this.playerInvuln = Math.max(0, this.playerInvuln - dt);
    this.recoilAmount = THREE.MathUtils.damp(this.recoilAmount, 0, 14, dt);
    this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 12, dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Gather movement input
    let ix = 0;
    let iz = 0;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) iz -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) iz += 1;
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) ix -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) ix += 1;
    _vecA.set(ix, 0, iz);
    if (_vecA.lengthSq() > 0) _vecA.normalize();

    // Buffered dash execution
    if (this.dashBufferTimer > 0 && this.dashCooldown <= 0) {
      this.dashBufferTimer = 0;
      this.dashCooldown = 1.25;
      this.dashTimer = 0.18;
      this.playerInvuln = Math.max(this.playerInvuln, 0.24);
      if (_vecA.lengthSq() > 0.01) {
        this.dashDir.copy(_vecA);
      } else {
        this.dashDir
          .copy(this.aimWorldPoint)
          .sub(this.playerPos)
          .setY(0)
          .normalize();
      }
      this.audio.playDash();
      this.spawnBurst(this.playerGroup.position, this.config.accentHex, 14, 10);
    }

    // Velocity & movement
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.playerVel.copy(this.dashDir).multiplyScalar(this.config.dashSpeed);
    } else {
      const targetVx = _vecA.x * this.config.playerSpeed;
      const targetVz = _vecA.z * this.config.playerSpeed;
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, targetVx, 11, dt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, targetVz, 11, dt);
    }

    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;

    // Soft circular natural perimeter clamp
    const distFromCenter = Math.hypot(this.playerPos.x, this.playerPos.z);
    const maxR = this.config.arenaRadius - 1.5;
    if (distFromCenter > maxR) {
      const scale = maxR / distFromCenter;
      this.playerPos.x *= scale;
      this.playerPos.z *= scale;
    }

    const groundY = this.groundHeightAt(this.playerPos.x, this.playerPos.z);
    this.playerGroup.position.set(
      this.playerPos.x,
      groundY + Math.sin(this.elapsedTime * 5.2) * 0.08,
      this.playerPos.z,
    );

    // Subtle chassis banking & dash stretch
    const speedMag = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (speedMag > 0.8) {
      const targetBodyYaw = Math.atan2(this.playerVel.x, this.playerVel.z);
      const currentYaw = this.playerGroup.rotation.y;
      let deltaYaw = targetBodyYaw - currentYaw;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      this.playerGroup.rotation.y += deltaYaw * (1 - Math.exp(-9 * dt));
    }
    const dashStretch = this.dashTimer > 0 ? 1.2 : 1.0;
    this.playerGroup.scale.set(
      1 / Math.sqrt(dashStretch),
      1,
      dashStretch - this.recoilAmount * 0.12,
    );

    // Raycast mouse aim onto ground plane
    if (this.pointerActive) {
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      this.raycaster.ray.intersectPlane(this.groundPlane, this.aimWorldPoint);
    }
    const aimDx = this.aimWorldPoint.x - this.playerPos.x;
    const aimDz = this.aimWorldPoint.z - this.playerPos.z;
    const worldAimYaw = Math.atan2(aimDx, aimDz);
    this.playerTurret.rotation.y = worldAimYaw - this.playerGroup.rotation.y;

    // Player firing
    if ((this.mouseDown || this.heldKeys.has('KeyF')) && this.fireTimer <= 0) {
      this.fireTimer = this.config.fireCooldown;
      this.recoilAmount = 1.0;
      _vecB.set(aimDx, 0, aimDz);
      if (_vecB.lengthSq() < 0.01) _vecB.set(0, 0, -1);
      _vecB.normalize();
      const muzzle = _vecC
        .copy(this.playerGroup.position)
        .addScaledVector(_vecB, 1.45);
      muzzle.y += 1.45;
      this.fireProjectile(muzzle, _vecB, true);
      this.audio.playPulseShot();
    }

    // Update enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      if (enemy.flashTimer > 0) {
        enemy.flashTimer -= dt;
      }

      _vecA.copy(this.playerGroup.position).sub(enemy.group.position).setY(0);
      const dist = _vecA.length();
      const dir = dist > 0.01 ? _vecA.divideScalar(dist) : _vecA.set(0, 0, 1);
      enemy.group.rotation.y = Math.atan2(dir.x, dir.z);

      enemy.timer -= dt;
      const ringMat = enemy.telegraphRing.material as THREE.MeshBasicMaterial;

      if (enemy.state === 'approach') {
        ringMat.opacity = 0;
        const radial = dist > 11.5 ? 1 : dist < 6.5 ? -0.45 : 0.1;
        const speed = this.config.enemyBaseSpeed * (1 + (this.wave - 1) * 0.12);
        const tx = -dir.z * enemy.strafeSign;
        const tz = dir.x * enemy.strafeSign;
        enemy.group.position.x += (dir.x * radial + tx * 0.65) * speed * dt;
        enemy.group.position.z += (dir.z * radial + tz * 0.65) * speed * dt;

        const er = Math.hypot(enemy.group.position.x, enemy.group.position.z);
        if (er > maxR) {
          enemy.group.position.x *= maxR / er;
          enemy.group.position.z *= maxR / er;
        }
        enemy.group.position.y =
          this.groundHeightAt(enemy.group.position.x, enemy.group.position.z) +
          Math.sin(this.elapsedTime * 3.8 + i) * 0.16;

        if (enemy.timer <= 0) {
          enemy.state = 'windup';
          enemy.timer = 0.62;
          enemy.visorMat.emissiveIntensity = 3.2;
        }
      } else if (enemy.state === 'windup') {
        const progress = 1 - Math.max(0, enemy.timer) / 0.62;
        ringMat.opacity = 0.25 + progress * 0.6;
        const ringScale = 0.75 + progress * 0.7;
        enemy.telegraphRing.scale.set(ringScale, ringScale, 1);

        if (enemy.timer <= 0) {
          const origin = enemy.group.position.clone();
          origin.y += 1.4;
          this.fireProjectile(origin, dir, false);
          enemy.visorMat.emissiveIntensity = 0.9;
          ringMat.opacity = 0;
          enemy.state = 'recover';
          enemy.timer = 0.48;
        }
      } else {
        if (enemy.timer <= 0) {
          enemy.state = 'approach';
          enemy.timer = Math.max(1.1, this.config.enemyFireRate - this.wave * 0.15);
        }
      }
    }

    // Update projectiles & collisions
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.life -= dt;
      proj.mesh.position.addScaledVector(proj.vel, dt);

      let remove = proj.life <= 0;
      if (!remove && proj.fromPlayer) {
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const enemy = this.enemies[j];
          const dx = proj.mesh.position.x - enemy.group.position.x;
          const dz = proj.mesh.position.z - enemy.group.position.z;
          if (dx * dx + dz * dz < 2.25) {
            remove = true;
            enemy.hp -= 1;
            enemy.flashTimer = 0.12;
            this.spawnBurst(proj.mesh.position, this.config.accentHex, 10, 9);

            if (enemy.hp <= 0) {
              this.scene.remove(enemy.group);
              this.enemies.splice(j, 1);
              this.combo += 1;
              this.comboTimer = 4.5;
              this.score += 180 + this.combo * 25;
              this.hitstopTimer = 0.045;
              this.shakeIntensity = 0.55;
              this.spawnBurst(enemy.group.position, this.config.hazardHex, 24, 14);
              this.audio.playEnemyHit(true);
            } else {
              this.audio.playEnemyHit(false);
            }
            break;
          }
        }
      } else if (!remove && !proj.fromPlayer) {
        const dx = proj.mesh.position.x - this.playerPos.x;
        const dz = proj.mesh.position.z - this.playerPos.z;
        if (dx * dx + dz * dz < 1.9 && this.playerInvuln <= 0) {
          remove = true;
          this.playerHealth = Math.max(0, this.playerHealth - 16);
          this.playerInvuln = 0.55;
          this.shakeIntensity = 0.85;
          this.hitstopTimer = 0.055;
          this.combo = 0;
          this.spawnBurst(this.playerGroup.position, this.config.hazardHex, 18, 11);
          this.audio.playPlayerDamage();

          if (this.playerHealth <= 0) {
            this.phase = 'gameover';
            this.emitHud(true);
          }
        }
      }

      if (remove) {
        this.scene.remove(proj.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Update collectible energy cores
    for (let i = this.cores.length - 1; i >= 0; i--) {
      const core = this.cores[i];
      core.group.rotation.y += dt * 1.9;
      core.group.children[0].position.y = 1.35 + Math.sin(this.elapsedTime * 3.4 + core.phase) * 0.22;

      const dx = core.group.position.x - this.playerPos.x;
      const dz = core.group.position.z - this.playerPos.z;
      if (dx * dx + dz * dz < 4.4) {
        this.scene.remove(core.group);
        this.cores.splice(i, 1);
        this.coresCollected += 1;
        this.score += 150;
        this.playerHealth = Math.min(this.config.playerMaxHealth, this.playerHealth + 8);
        this.spawnBurst(core.group.position, this.config.accentHex, 16, 10);
        this.audio.playCorePickup(this.coresCollected);
      }
    }

    // Wave completion check (collect all cores OR clear all enemies + collect cores)
    if (this.cores.length === 0 && this.enemies.length === 0) {
      if (this.wave >= this.config.wavesToWin) {
        this.score += 500;
        this.phase = 'victory';
        this.audio.playWaveClear();
        this.emitHud(true);
      } else {
        this.wave += 1;
        this.coresCollected = 0;
        this.score += 300;
        this.spawnWave(this.wave);
        this.audio.playWaveClear();
        this.emitHud(true);
      }
    }

    // Update pooled particles
    let particleDirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      particleDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.vel.y -= 16 * this.config.gravityScale * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      const s = p.scale * t;
      _mat4.compose(p.pos, _quat.identity(), _scale.set(s, s, s));
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (particleDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Smooth third-person chase camera with subtle screen shake
    const desiredCamX = this.playerPos.x * 0.88 + (Math.random() - 0.5) * this.shakeIntensity;
    const desiredCamY = 19.5 + (Math.random() - 0.5) * this.shakeIntensity * 0.5;
    const desiredCamZ = this.playerPos.z + 18.5 + (Math.random() - 0.5) * this.shakeIntensity;

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, desiredCamX, 6.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, desiredCamY, 6.5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, desiredCamZ, 6.5, dt);
    this.camera.lookAt(this.playerPos.x * 0.92, groundY + 1.2, this.playerPos.z - 1.4);

    // Throttled HUD sync
    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.08) {
      this.hudSyncTimer = 0;
      this.emitHud(false);
    }
  }

  private emitHud(force: boolean): void {
    if (!force && this.disposed) return;
    this.onHudChange({
      phase: this.phase,
      score: Math.round(this.score),
      wave: this.wave,
      totalWaves: this.config.wavesToWin,
      coresCollected: this.coresCollected,
      coresTarget: this.config.coresPerWave,
      health: Math.round(this.playerHealth),
      maxHealth: this.config.playerMaxHealth,
      enemiesRemaining: this.enemies.length,
      dashReady: Math.max(0, Math.min(1, 1 - this.dashCooldown / 1.25)),
      combo: this.combo,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      this.updateSimulation(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private handleResize = (): void => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'Escape' && (this.phase === 'playing' || this.phase === 'paused')) {
      this.togglePause();
      return;
    }
    if ((e.code === 'Enter' || e.code === 'Space') && this.phase === 'title') {
      this.startNewGame();
      return;
    }
    if (e.code === 'Space' && this.phase === 'playing' && !this.heldKeys.has('Space')) {
      this.dashBufferTimer = 0.16;
    }
    this.heldKeys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.heldKeys.clear();
    this.mouseDown = false;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerActive = true;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button === 0 && this.phase === 'playing') {
      this.mouseDown = true;
    }
  };

  private handlePointerUp = (): void => {
    this.mouseDown = false;
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.audio.dispose();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
