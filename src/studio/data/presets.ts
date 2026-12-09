import type {
  GeneratedImageItem,
  MotionVideoProject,
  UnitySparkGameProject,
} from '../types';

export const STARTER_IMAGES: GeneratedImageItem[] = [
  {
    id: 'img_solaris_citadel',
    title: 'Solaris Observatory Citadel',
    prompt:
      'Architectural sci-fi concept art of an obsidian and brushed brass solar observatory citadel perched atop dark basalt cliffs overlooking misty golden valleys at dusk.',
    style: 'Architectural Concept',
    aspectRatio: '16:9',
    createdAt: '2026-12-05T18:00:00.000Z',
    kind: 'svg',
    svgCode: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0B0E14"/><stop offset="100%" stop-color="#3A2A14"/></linearGradient></defs><rect width="1280" height="720" fill="url(#a)"/><polygon points="0,520 220,360 420,470 680,280 980,430 1280,340 1280,720 0,720" fill="#141820"/><rect x="760" y="250" width="28" height="220" fill="#C88D32"/><circle cx="980" cy="180" r="54" fill="#F5C469"/></svg>',
    palette: ['#0B0E14', '#262C38', '#C88D32', '#F5C469', '#5A4A36'],
    compositionNotes:
      'High-contrast twilight silhouette with warm directional god-rays balancing cold basalt rock geometry.',
  },
  {
    id: 'img_kinetic_foundry',
    title: 'Kinetic Foundry Rover Bay',
    prompt:
      'Autonomous precision titanium rover prototype inside a dark concrete design bay with warm amber overhead softbox lighting and crisp mechanical detail.',
    style: 'Industrial Editorial',
    aspectRatio: '16:9',
    createdAt: '2026-12-05T17:30:00.000Z',
    kind: 'svg',
    svgCode: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#101318"/><rect x="180" y="220" width="920" height="340" fill="#2A2E34"/><rect x="420" y="300" width="440" height="180" rx="16" fill="#D99B4E"/><circle cx="520" cy="390" r="36" fill="#101318"/><circle cx="760" cy="390" r="36" fill="#101318"/></svg>',
    palette: ['#101318', '#3B3F46', '#D99B4E', '#7C654B', '#E5E7EB'],
    compositionNotes:
      'Documentary 35mm framing anchored by overhead softbox reflections across raw concrete and machined titanium.',
  },
];

export const STARTER_VIDEO: MotionVideoProject = {
  id: 'vid_solaris_launch',
  title: 'Solaris Horizon Launch Reel',
  prompt:
    'Cinematic architectural reveal of an orbital solar relay station awakening above a dusk basalt ridge, shifting into telemetry rings and precision monolith alignment.',
  style: 'Cinematic Reel',
  aspectRatio: '16:9',
  totalDurationSec: 12,
  bpm: 108,
  mood: 'Atmospheric Precision',
  createdAt: '2026-12-05T18:10:00.000Z',
  directorNotes:
    'Opens on low-angle dusk basalt silhouettes, builds rhythmic momentum through orbital rings, and resolves on a clean monolith lockup.',
  scenes: [
    {
      id: 'scene_1',
      title: 'Basalt Dawn Horizon',
      caption: 'Ignition across the high-altitude ridge',
      durationSec: 4,
      skyTop: '#0B101D',
      skyBottom: '#2B2118',
      accentColor: '#F59E0B',
      secondaryColor: '#38BDF8',
      cameraMove: 'pan-right',
      motif: 'terrain',
      particleDensity: 0.55,
      energyLevel: 0.45,
    },
    {
      id: 'scene_2',
      title: 'Orbital Telemetry Lock',
      caption: 'Synchronizing multi-axis relay arrays',
      durationSec: 4,
      skyTop: '#0A0F1A',
      skyBottom: '#16253A',
      accentColor: '#38BDF8',
      secondaryColor: '#F59E0B',
      cameraMove: 'orbit',
      motif: 'orbital',
      particleDensity: 0.78,
      energyLevel: 0.75,
    },
    {
      id: 'scene_3',
      title: 'Citadel Monolith Array',
      caption: 'ForgeSpark Runtime Online',
      durationSec: 4,
      skyTop: '#0E1117',
      skyBottom: '#271E14',
      accentColor: '#FBBF24',
      secondaryColor: '#E2E8F0',
      cameraMove: 'zoom-in',
      motif: 'monolith',
      particleDensity: 0.65,
      energyLevel: 0.85,
    },
  ],
};

export const STARTER_GAMES: UnitySparkGameProject[] = [
  {
    id: 'game_solaris_rift',
    title: 'Solaris Rift Vanguard',
    tagline: 'Hover-chassis tactical combat across a sunlit basalt caldera',
    genre: '3D Hover Arena',
    prompt:
      'A high-precision 3D Unity Spark hover-striker arena set inside an ancient basalt solar observatory ridge. Pilot a twin-nacelle vanguard craft, dash past telegraphed sentinel beams, shatter hostile drones, and harvest solar cores across escalating waves.',
    unityVersion: 'Unity 6000.0 LTS (URP 17)',
    renderPipeline: 'Universal Render Pipeline + Spark Runtime',
    createdAt: '2026-12-05T18:20:00.000Z',
    overview:
      'Solaris Rift Vanguard pairs inertial thruster movement with telegraphed sentinel encounters inside a natural basalt canyon basin. Built around decoupled Unity C# MonoBehaviours, object-pooled pulse projectiles, and a URP Spark surface shader.',
    coreLoop: [
      'Strafe and boost across undulating basalt terrain using damped thruster physics.',
      'Read enemy crimson windup telegraphs and trigger directional Space dashes with brief invulnerability.',
      'Neutralize sentinel waves and collect luminous solar cores to escalate and clear all sectors.',
    ],
    sceneHierarchy: [
      'SparkGameRoot (SparkGameManager, WaveDirector, AudioSynthBridge)',
      'EnvironmentRig (SunDirectionalKey, SkyHemisphere, BasaltCalderaTerrain, PerimeterCliffs)',
      'PlayerVanguard (PlayerRigController, GimbalPulseTurret, ThrusterVFX, ContactShadow)',
      'CombatPools (PulseProjectilePool, SentinelDronePool, SolarCorePool, ImpactBurstPool)',
      'CanvasHUD (PerimeterStatusGroup, PauseModal, VictoryOverlay)',
    ],
    worldConfig: {
      biome: 'basalt-citadel',
      skyTopHex: '#0C1220',
      skyHorizonHex: '#332920',
      fogHex: '#241F1C',
      fogDensity: 0.0115,
      sunHex: '#FFD59A',
      groundHex: '#252932',
      accentHex: '#F59E0B',
      hazardHex: '#EF4444',
      arenaRadius: 34,
      terrainRelief: 0.9,
      playerCraftType: 'hover-striker',
      playerSpeed: 15.5,
      dashSpeed: 36,
      fireCooldown: 0.19,
      playerMaxHealth: 100,
      enemyArchetype: 'sentinel-drone',
      enemyBaseSpeed: 6.4,
      enemyFireRate: 2.1,
      wavesToWin: 3,
      coresPerWave: 4,
      gravityScale: 1.0,
      ambientScale: 'pentatonic-minor',
    },
    scripts: [
      {
        path: 'Assets/Scripts/Core/SparkGameManager.cs',
        language: 'csharp',
        summary: 'Wave orchestration, hitstop time-scale control, core collection, and match state transitions.',
        code: `using System;
using System.Collections;
using UnityEngine;

namespace ForgeSpark.SolarisRift
{
    public enum MatchPhase { Title, Playing, Paused, Victory, GameOver }

    public sealed class SparkGameManager : MonoBehaviour
    {
        public static SparkGameManager Instance { get; private set; }

        [Header("Wave Progression")]
        [SerializeField] private int wavesToWin = 3;
        [SerializeField] private int coresPerWave = 4;
        [SerializeField] private float hitstopDuration = 0.045f;

        public MatchPhase Phase { get; private set; } = MatchPhase.Title;
        public int CurrentWave { get; private set; } = 1;
        public int Score { get; private set; }
        public int CoresCollected { get; private set; }

        public event Action<MatchPhase> OnPhaseChanged;
        public event Action<int, int, int> OnHudUpdated;

        private Coroutine _hitstopRoutine;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
        }

        public void StartMatch()
        {
            Score = 0;
            CurrentWave = 1;
            CoresCollected = 0;
            SetPhase(MatchPhase.Playing);
            NotifyHud();
        }

        public void RegisterCorePickup(int bonusPoints = 150)
        {
            if (Phase != MatchPhase.Playing) return;
            CoresCollected++;
            Score += bonusPoints;

            if (CoresCollected >= coresPerWave)
            {
                if (CurrentWave >= wavesToWin)
                {
                    SetPhase(MatchPhase.Victory);
                }
                else
                {
                    CurrentWave++;
                    CoresCollected = 0;
                    Score += 350;
                }
            }
            NotifyHud();
        }

        public void RegisterEnemyDefeated(int points = 200)
        {
            if (Phase != MatchPhase.Playing) return;
            Score += points;
            TriggerHitstop(hitstopDuration);
            NotifyHud();
        }

        public void TriggerHitstop(float duration)
        {
            if (_hitstopRoutine != null) StopCoroutine(_hitstopRoutine);
            _hitstopRoutine = StartCoroutine(HitstopCoroutine(duration));
        }

        private IEnumerator HitstopCoroutine(float duration)
        {
            Time.timeScale = 0.05f;
            yield return new WaitForSecondsRealtime(duration);
            if (Phase == MatchPhase.Playing) Time.timeScale = 1f;
        }

        public void SetPhase(MatchPhase nextPhase)
        {
            Phase = nextPhase;
            Time.timeScale = nextPhase == MatchPhase.Paused ? 0f : 1f;
            OnPhaseChanged?.Invoke(nextPhase);
        }

        private void NotifyHud() => OnHudUpdated?.Invoke(Score, CurrentWave, CoresCollected);
    }
}`,
      },
      {
        path: 'Assets/Scripts/Player/PlayerRigController.cs',
        language: 'csharp',
        summary: 'Damped hover-chassis locomotion, directional dash with input buffering, and mouse-aimed gimbal pulse cannon.',
        code: `using UnityEngine;

namespace ForgeSpark.SolarisRift
{
    [RequireComponent(typeof(Rigidbody))]
    public sealed class PlayerRigController : MonoBehaviour
    {
        [Header("Hover Propulsion")]
        [SerializeField] private float moveSpeed = 15.5f;
        [SerializeField] private float acceleration = 11f;
        [SerializeField] private float dashSpeed = 36f;
        [SerializeField] private float dashDuration = 0.18f;
        [SerializeField] private float dashCooldown = 1.35f;

        [Header("Combat & Aim")]
        [SerializeField] private Transform turretPivot;
        [SerializeField] private Transform muzzlePoint;
        [SerializeField] private float fireCooldown = 0.19f;
        [SerializeField] private LayerMask groundMask;

        private Rigidbody _rb;
        private Camera _mainCam;
        private Vector3 _moveInput;
        private Vector3 _dashDirection;
        private float _dashTimer;
        private float _dashCooldownTimer;
        private float _fireTimer;

        public bool IsDashing => _dashTimer > 0f;

        private void Awake()
        {
            _rb = GetComponent<Rigidbody>();
            _rb.useGravity = false;
            _rb.constraints = RigidbodyConstraints.FreezeRotation;
            _mainCam = Camera.main;
        }

        private void Update()
        {
            if (SparkGameManager.Instance.Phase != MatchPhase.Playing) return;

            _moveInput = new Vector3(Input.GetAxisRaw("Horizontal"), 0f, Input.GetAxisRaw("Vertical")).normalized;
            _dashCooldownTimer = Mathf.Max(0f, _dashCooldownTimer - Time.deltaTime);
            _fireTimer = Mathf.Max(0f, _fireTimer - Time.deltaTime);

            if (Input.GetKeyDown(KeyCode.Space) && _dashCooldownTimer <= 0f)
            {
                _dashDirection = _moveInput.sqrMagnitude > 0.01f ? _moveInput : turretPivot.forward;
                _dashTimer = dashDuration;
                _dashCooldownTimer = dashCooldown;
            }

            UpdateTurretAim();

            if ((Input.GetMouseButton(0) || Input.GetKey(KeyCode.F)) && _fireTimer <= 0f)
            {
                _fireTimer = fireCooldown;
                FirePulseBolt();
            }
        }

        private void FixedUpdate()
        {
            if (SparkGameManager.Instance.Phase != MatchPhase.Playing)
            {
                _rb.linearVelocity = Vector3.zero;
                return;
            }

            if (_dashTimer > 0f)
            {
                _dashTimer -= Time.fixedDeltaTime;
                _rb.linearVelocity = _dashDirection * dashSpeed;
                return;
            }

            Vector3 targetVel = _moveInput * moveSpeed;
            _rb.linearVelocity = Vector3.Lerp(_rb.linearVelocity, targetVel, 1f - Mathf.Exp(-acceleration * Time.fixedDeltaTime));
        }

        private void UpdateTurretAim()
        {
            if (_mainCam == null || turretPivot == null) return;
            Ray ray = _mainCam.ScreenPointToRay(Input.mousePosition);
            if (Physics.Raycast(ray, out RaycastHit hit, 180f, groundMask))
            {
                Vector3 dir = hit.point - turretPivot.position;
                dir.y = 0f;
                if (dir.sqrMagnitude > 0.001f)
                {
                    Quaternion targetRot = Quaternion.LookRotation(dir.normalized);
                    turretPivot.rotation = Quaternion.Slerp(turretPivot.rotation, targetRot, 1f - Mathf.Exp(-20f * Time.deltaTime));
                }
            }
        }

        private void FirePulseBolt()
        {
            // Spawns pooled projectile along muzzlePoint.forward with subtle recoil kick
            Debug.DrawRay(muzzlePoint.position, muzzlePoint.forward * 12f, Color.amber, 0.1f);
        }
    }
}`,
      },
      {
        path: 'Assets/Scripts/AI/EnemyTacticsController.cs',
        language: 'csharp',
        summary: 'Telegraphed sentinel drone state machine with orbit strafing, windup beam warning, and burst fire.',
        code: `using UnityEngine;

namespace ForgeSpark.SolarisRift
{
    public sealed class EnemyTacticsController : MonoBehaviour
    {
        private enum State { Approach, WindupTelegraph, Recover }

        [SerializeField] private float moveSpeed = 6.4f;
        [SerializeField] private float preferredRange = 12f;
        [SerializeField] private float windupDuration = 0.65f;
        [SerializeField] private float fireInterval = 2.1f;
        [SerializeField] private Renderer visorRenderer;

        private Transform _target;
        private State _state = State.Approach;
        private float _stateTimer;
        private float _strafeSign = 1f;

        public void Initialize(Transform playerTarget)
        {
            _target = playerTarget;
            _strafeSign = Random.value > 0.5f ? 1f : -1f;
            _stateTimer = fireInterval * Random.Range(0.6f, 1.1f);
        }

        private void Update()
        {
            if (_target == null || SparkGameManager.Instance.Phase != MatchPhase.Playing) return;

            Vector3 toPlayer = _target.position - transform.position;
            toPlayer.y = 0f;
            float dist = toPlayer.magnitude;
            Vector3 dir = dist > 0.001f ? toPlayer / dist : Vector3.forward;

            transform.rotation = Quaternion.Slerp(transform.rotation, Quaternion.LookRotation(dir), 1f - Mathf.Exp(-8f * Time.deltaTime));
            _stateTimer -= Time.deltaTime;

            switch (_state)
            {
                case State.Approach:
                    Vector3 tangent = new Vector3(-dir.z, 0f, dir.x) * _strafeSign;
                    float radialFactor = dist > preferredRange ? 1f : -0.35f;
                    transform.position += (dir * radialFactor + tangent * 0.65f).normalized * (moveSpeed * Time.deltaTime);
                    if (_stateTimer <= 0f)
                    {
                        _state = State.WindupTelegraph;
                        _stateTimer = windupDuration;
                        SetVisorEmission(Color.red * 3.5f);
                    }
                    break;

                case State.WindupTelegraph:
                    if (_stateTimer <= 0f)
                    {
                        ReleaseSentinelBolt(dir);
                        SetVisorEmission(new Color(0.96f, 0.62f, 0.04f));
                        _state = State.Recover;
                        _stateTimer = 0.55f;
                    }
                    break;

                case State.Recover:
                    if (_stateTimer <= 0f)
                    {
                        _state = State.Approach;
                        _stateTimer = fireInterval;
                    }
                    break;
            }
        }

        private void SetVisorEmission(Color hdrColor)
        {
            if (visorRenderer != null)
            {
                visorRenderer.material.SetColor("_EmissionColor", hdrColor);
            }
        }

        private void ReleaseSentinelBolt(Vector3 direction)
        {
            Debug.DrawRay(transform.position + Vector3.up * 1.2f, direction * 18f, Color.red, 0.25f);
        }
    }
}`,
      },
      {
        path: 'Assets/Shaders/SparkSurfaceURP.shader',
        language: 'hlsl',
        summary: 'Custom Unity URP HLSL metallic rim & energy conduit pulse shader for basalt armor and arena beacons.',
        code: `Shader "ForgeSpark/URP/SparkSurface"
{
    Properties
    {
        _BaseColor ("Base Albedo", Color) = (0.14, 0.16, 0.20, 1)
        _AccentColor ("Energy Conduit Color", Color) = (0.96, 0.62, 0.04, 1)
        _Metallic ("Metallic", Range(0, 1)) = 0.78
        _Smoothness ("Smoothness", Range(0, 1)) = 0.62
        _PulseSpeed ("Conduit Pulse Speed", Range(0, 8)) = 2.4
        _RimPower ("Fresnel Rim Power", Range(1, 8)) = 3.2
    }

    SubShader
    {
        Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" }
        LOD 200

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode"="UniversalForward" }

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float2 uv         : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionHCS : SV_POSITION;
                float3 normalWS    : TEXCOORD0;
                float3 viewDirWS   : TEXCOORD1;
                float2 uv          : TEXCOORD2;
            };

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseColor;
                float4 _AccentColor;
                float _Metallic;
                float _Smoothness;
                float _PulseSpeed;
                float _RimPower;
            CBUFFER_END

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                OUT.positionHCS = posInputs.positionCS;
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                OUT.viewDirWS = GetWorldSpaceViewDir(posInputs.positionWS);
                OUT.uv = IN.uv;
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                float3 N = normalize(IN.normalWS);
                float3 V = normalize(IN.viewDirWS);
                Light mainLight = GetMainLight();

                float ndotl = saturate(dot(N, mainLight.direction));
                float fresnel = pow(1.0 - saturate(dot(N, V)), _RimPower);
                float pulse = 0.65 + 0.35 * sin(_Time.y * _PulseSpeed + IN.uv.y * 6.2831);

                float3 lit = _BaseColor.rgb * (0.28 + ndotl * mainLight.color);
                float3 rimGlow = _AccentColor.rgb * fresnel * pulse * 0.85;
                return half4(lit + rimGlow, 1.0);
            }
            ENDHLSL
        }
    }
}`,
      },
    ],
  },
  {
    id: 'game_cryo_bastion',
    title: 'Cryo Bastion Mech Siege',
    tagline: 'Heavy bipedal Aegis mech defense on a frozen orbital relay shelf',
    genre: 'Tactical Mech Defense',
    prompt:
      'A tactical 3D Unity Spark mech arena set on a glacial titanium relay shelf. Pilot a heavy Aegis chassis with directional shield thrusters against vortex turrets and basalt stalkers.',
    unityVersion: 'Unity 6000.0 LTS (URP 17)',
    renderPipeline: 'Universal Render Pipeline + Spark Runtime',
    createdAt: '2026-12-05T17:45:00.000Z',
    overview:
      'Cryo Bastion pairs deliberate mech footwork and twin shoulder cannons against aggressive flankers on a reflective ice-and-slate shelf ringed by crystalline rock monoliths.',
    coreLoop: [
      'Hold high-ground lines while managing thruster dash cooldowns.',
      'Interrupt vortex turret charge telegraphs with precision rail volleys.',
      'Secure cryo relay cores across 4 escalating tactical waves.',
    ],
    sceneHierarchy: [
      'CryoBastionRoot (SparkGameManager, GlacialWeatherController)',
      'GlacialArena (IceShelfMesh, CrystallinePerimeter, RelayBeacons)',
      'AegisMechRig (BipedalChassis, DualRailArms, GyroCamera)',
      'HostileWaveManager (VortexTurretPool, StalkerPool)',
    ],
    worldConfig: {
      biome: 'cryo-outpost',
      skyTopHex: '#091524',
      skyHorizonHex: '#233B54',
      fogHex: '#1B2F45',
      fogDensity: 0.012,
      sunHex: '#D8F1FF',
      groundHex: '#1D2C3C',
      accentHex: '#38BDF8',
      hazardHex: '#F97316',
      arenaRadius: 36,
      terrainRelief: 1.05,
      playerCraftType: 'aegis-mech',
      playerSpeed: 13.8,
      dashSpeed: 33,
      fireCooldown: 0.22,
      playerMaxHealth: 120,
      enemyArchetype: 'basalt-stalker',
      enemyBaseSpeed: 7.1,
      enemyFireRate: 1.9,
      wavesToWin: 4,
      coresPerWave: 4,
      gravityScale: 1.15,
      ambientScale: 'dorian',
    },
    scripts: [
      {
        path: 'Assets/Scripts/Core/CryoBastionManager.cs',
        language: 'csharp',
        summary: 'Glacial wave escalation and Aegis chassis armor shield recovery loop.',
        code: `using UnityEngine;

namespace ForgeSpark.CryoBastion
{
    public sealed class CryoBastionManager : MonoBehaviour
    {
        [SerializeField] private int totalWaves = 4;
        [SerializeField] private float shieldRegenDelay = 4.0f;
        [SerializeField] private float shieldRegenPerSec = 8.0f;

        public int ActiveWave { get; private set; } = 1;
        public float CurrentShield { get; private set; } = 120f;
        private float _lastDamageTime;

        public void ApplyChassisDamage(float amount)
        {
            CurrentShield = Mathf.Max(0f, CurrentShield - amount);
            _lastDamageTime = Time.time;
        }

        private void Update()
        {
            if (Time.time - _lastDamageTime > shieldRegenDelay && CurrentShield < 120f)
            {
                CurrentShield = Mathf.Min(120f, CurrentShield + shieldRegenPerSec * Time.deltaTime);
            }
        }

        public void AdvanceWave()
        {
            ActiveWave = Mathf.Min(totalWaves, ActiveWave + 1);
        }
    }
}`,
      },
    ],
  },
];
