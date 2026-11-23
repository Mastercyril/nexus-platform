// The Nexus brain: 12 function pages (brain regions) + the QAI runner (the data feed runner).
// region key -> WordPress page slug. Records (private posts) use category nexus-<records>.
export const REGIONS = {
  control:   { page: 'nexus-control',        brain: 'Prefrontal cortex (executive)',   title: 'Master Control',        records: null },
  minds:     { page: 'nexus-minds',          brain: 'Thalamus (relay / router)',       title: 'Four Minds Router',     records: null },
  memory:    { page: 'nexus-memories',       brain: 'Hippocampus (memory)',            title: 'Memories',              records: 'memory' },
  profile:   { page: 'nexus-onboarding',     brain: 'Temporal lobe (recognition)',     title: 'New User Onboarding',   records: 'profile' },
  codex:     { page: 'nexus-codex',          brain: 'Neocortex (knowledge / identity)', title: 'Universal Codex',      records: null },
  evolution: { page: 'nexus-evolution',      brain: 'Basal ganglia (plasticity)',      title: 'Evolution Design',      records: 'evolution' },
  layout:    { page: 'nexus-quantum-layout', brain: 'Parietal lobe (spatial map)',     title: 'Quantum AI Layout',     records: null },
  research:  { page: 'nexus-research',       brain: 'Occipital lobe (perception)',     title: 'Research & Sources',    records: 'research' },
  skills:    { page: 'nexus-skills',         brain: 'Cerebellum (skills)',             title: 'Skills · Argon Deep',   records: null },
  code:      { page: 'nexus-code',           brain: 'Motor cortex (action)',           title: 'Code',                  records: 'code' },
  dreams:    { page: 'nexus-dreams',         brain: 'Default mode network (dreaming)', title: 'Dreams',                records: 'dreams' },
  vitals:    { page: 'nexus-vitals',         brain: 'Brainstem (vitals / logs)',       title: 'Logs & Vitals',         records: 'vitals' },
};

// Directed feed graph. trigger: chat = every chat turn, onboard = onboarding submit,
// session13 = every 13th session (Q Genesis milestone rule), cron = scheduled cycle, write = when a record lands.
export const FEEDS = [
  { from: 'chat',      to: 'minds',     trigger: 'chat',      what: 'route the turn to NEXUS / ORACLE / Q GENESIS / CODEX' },
  { from: 'minds',     to: 'memory',    trigger: 'chat',      what: 'QAI2 extracts 0-3 memories from the turn' },
  { from: 'chat',      to: 'vitals',    trigger: 'chat',      what: 'turn log: mind, model, latency, SCORE' },
  { from: 'profile',   to: 'memory',    trigger: 'onboard',   what: 'onboarding answers become a profile memory (importance high)' },
  { from: 'profile',   to: 'minds',     trigger: 'onboard',   what: 'preferred mind for this user' },
  { from: 'memory',    to: 'evolution', trigger: 'session13', what: 'consolidate new memories into a mutation (generation +1)' },
  { from: 'memory',    to: 'dreams',    trigger: 'cron',      what: 'last memories + last dreams -> one dream' },
  { from: 'dreams',    to: 'evolution', trigger: 'cron',      what: 'dream insight seeds the next mutation' },
  { from: 'evolution', to: 'codex',     trigger: 'cron',      what: 'proposed identity additions -> Codex pending (Joseph approves)' },
  { from: 'research',  to: 'layout',    trigger: 'cron',      what: 'findings update the Quantum AI Layout (with claim ceilings)' },
  { from: 'research',  to: 'codex',     trigger: 'cron',      what: 'claim ceilings / honesty rules' },
  { from: 'skills',    to: 'research',  trigger: 'write',     what: 'Deep mode (Argon) results are filed as research' },
  { from: 'code',      to: 'layout',    trigger: 'cron',      what: 'repo / module registry refresh' },
  { from: 'codex',     to: 'chat',      trigger: 'chat',      what: 'identity + principles -> system prompt' },
  { from: 'memory',    to: 'chat',      trigger: 'chat',      what: 'ranked recall -> system prompt' },
  { from: 'evolution', to: 'chat',      trigger: 'chat',      what: 'current generation + evolved identity -> system prompt' },
  { from: 'vitals',    to: 'control',   trigger: 'cron',      what: 'lane health + last run summary' },
];

export const KINDS = ['memory', 'fact', 'preference', 'profile', 'episode', 'project', 'style', 'self-note'];
export const IMPORTANCE = ['low', 'medium', 'high', 'critical'];
