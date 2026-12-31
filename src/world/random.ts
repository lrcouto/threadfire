/** Tiny seeded random generator (mulberry32): same seed, same sequence. Returns 0..1. */
export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeded 2D value noise: random values on an integer lattice, smoothly
 * interpolated between. Returns a function of (x, y) giving -1..1, with features
 * about 1 unit across: scale the inputs to choose the feature size.
 */
export function valueNoise2D(seed: number): (x: number, y: number) => number {
  const SIZE = 256; // lattice repeats every 256 units; fine for terrain at our scales
  const random = mulberry32(seed);
  const values = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < values.length; i++) values[i] = random() * 2 - 1;
  const at = (ix: number, iy: number) => values[(iy & (SIZE - 1)) * SIZE + (ix & (SIZE - 1))];
  const fade = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = fade(x - ix), fy = fade(y - iy);
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
    const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
    return top + (bottom - top) * fy;
  };
}

/** Sum of `octaves` layers of noise, each half the size and half the strength of the last. Roughly -1..1. */
export function fractalNoise2D(seed: number, octaves = 3): (x: number, y: number) => number {
  const layers = Array.from({ length: octaves }, (_, i) => valueNoise2D(seed + i * 7919));
  const norm = 1 / (2 - 2 ** (1 - octaves)); // 1 + 1/2 + 1/4 + …
  return (x, y) => {
    let sum = 0, amp = 1, freq = 1;
    for (const layer of layers) { sum += layer(x * freq, y * freq) * amp; amp *= 0.5; freq *= 2; }
    return sum * norm;
  };
}

/** A random smooth periodic function of θ: Σ a_k sin(kθ + φ_k), k = 1..count, scaled so its peak |f| is exactly `amplitude`. */
export function harmonics(random: () => number, count: number, amplitude: number): (theta: number) => number {
  const terms = Array.from({ length: count }, (_, i) => ({
    k: i + 1,
    a: (0.5 + 0.5 * random()) / Math.sqrt(i + 1), // higher harmonics somewhat weaker: bends, not jitter
    phase: random() * 2 * Math.PI,
  }));
  const raw = (theta: number) => terms.reduce((sum, t) => sum + t.a * Math.sin(t.k * theta + t.phase), 0);
  let peak = 0;
  for (let s = 0; s < 720; s++) peak = Math.max(peak, Math.abs(raw((s / 720) * 2 * Math.PI)));
  const scale = amplitude / (peak || 1);
  return (theta) => raw(theta) * scale;
}
