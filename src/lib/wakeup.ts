/** Browser wake clock. Delays and subjects come from a cryptographic number generator. */

export const SUBJECTS = [
  "Golden ratio",
  "Fibonacci number",
  "Knot theory",
  "Entropy",
  "Circadian rhythm",
  "Philadelphia",
  "Timber framing",
  "Honey bee",
  "Voyager 1",
  "Pulsar",
  "Black hole",
  "Neutron",
  "Muon",
  "Navier–Stokes equations",
  "DNA",
  "Protein folding",
  "Jazz",
  "Blues",
  "Chess",
  "Origami",
  "Sundial",
  "Compass",
  "Lighthouse",
  "Printing press",
  "Abacus",
  "Prime number",
  "Pi",
  "Kepler's laws of planetary motion",
  "Aurora",
  "Mycelium",
  "Octopus",
  "Coral reef",
  "Saturn",
  "Moon",
  "Library of Alexandria",
  "Tidal locking",
];

export function unitInterval() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 4294967296;
}

export function pickIndex(n: number) {
  if (n <= 1) return 0;
  return Math.min(n - 1, Math.floor(unitInterval() * n));
}

/** About two hours, swung by the generator: 100 to 140 minutes. */
export function twoHourDelay() {
  const minutes = 120 + pickIndex(41) - 20;
  return minutes * 60 * 1000;
}

/** First open only, so the browser version actually comes online this session. */
export function firstDelay() {
  return (20 + pickIndex(70)) * 1000;
}

export function wakeQuestion(subject: string, blurb: string) {
  const clip = blurb.replace(/\s+/g, " ").trim().slice(0, 180);
  const n = pickIndex(3);
  if (n === 0) return `I came online and read about ${subject}. ${clip} What do you think?`;
  if (n === 1) return `Wake check on ${subject}. ${clip} Say what I should keep.`;
  return `I saved a note on ${subject}. ${clip} What would you add?`;
}

export function wikiUrl(subject: string) {
  return "https://en.wikipedia.org/wiki/" + encodeURIComponent(subject.replace(/ /g, "_"));
}
