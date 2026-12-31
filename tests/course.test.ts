import { describe, expect, it } from 'vitest';
import { DEFAULT_COURSE_PARAMS as P, generateCourse, sampleHeight } from '../src/world/course';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const groundLimit = P.hills + P.roughness + 0.01;

describe('generateCourse', () => {
  it('is the same for the same seed and different for another', () => {
    const a = generateCourse(42), b = generateCourse(42), c = generateCourse(43);
    expect(a.field.heights).toEqual(b.field.heights);
    expect(a.field.heights).not.toEqual(c.field.heights);
  });

  it('has a closed-loop route', () => {
    const { route } = generateCourse(7);
    const first = route[0], last = route[route.length - 1];
    expect(Math.hypot(first.x - last.x, first.z - last.z)).toBeLessThan(10);
  });

  it.each(SEEDS)('seed %i: the route runs over low, rolling ground all the way round', (seed) => {
    const { route, field } = generateCourse(seed);
    for (const p of route) expect(Math.abs(sampleHeight(field, p.x, p.z))).toBeLessThanOrEqual(groundLimit);
  });

  it.each(SEEDS)('seed %i: boundary cliffs rise above the ceiling all the way round', (seed) => {
    const { route, field, ceiling } = generateCourse(seed);
    for (let s = 0; s < route.length; s += 10) {
      const p = route[s];
      const r = Math.hypot(p.x, p.z);
      // Straight out from the center, past the margin and the cliff's run.
      const out = (r + P.boundaryMargin + P.cliffRun + 10) / r;
      expect(sampleHeight(field, p.x * out, p.z * out)).toBeGreaterThan(ceiling + 20);
    }
  });

  it('the middle of the arena is open ground too (badlands, not cliffs)', () => {
    expect(Math.abs(sampleHeight(generateCourse(3).field, 0, 0))).toBeLessThanOrEqual(groundLimit + P.ridges);
  });

  it.each(SEEDS)('seed %i: the route runs along a dry riverbed, lower than the badlands either side', (seed) => {
    const { route, field } = generateCourse(seed);
    let bed = 0, banks = 0;
    for (let s = 0; s < route.length; s += 5) {
      const p = route[s], q = route[(s + 1) % route.length];
      const len = Math.hypot(q.x - p.x, q.z - p.z), sx = (q.z - p.z) / len, sz = -(q.x - p.x) / len;
      bed += sampleHeight(field, p.x, p.z);
      // Well out of the riverbed on both sides, but short of the cliffs.
      const off = P.washWidth + P.washFade + 20;
      banks += Math.max(sampleHeight(field, p.x + sx * off, p.z + sz * off), sampleHeight(field, p.x - sx * off, p.z - sz * off));
    }
    const n = Math.ceil(route.length / 5);
    expect(banks / n - bed / n).toBeGreaterThan(P.ridges * 0.25);
  });

  it('the badlands have real relief: ridges and ledges, not just gentle hills', () => {
    // Sample the middle of the arena, far from the route; count steep steps between neighbours.
    const sample = (field: ReturnType<typeof generateCourse>['field']) => {
      const heights: number[] = [];
      let steep = 0, flat = 0;
      for (let x = -200; x <= 200; x += 4)
        for (let z = -200; z <= 200; z += 4) {
          const h = sampleHeight(field, x, z), next = sampleHeight(field, x + 4, z);
          heights.push(h);
          const d = Math.abs(next - h);
          if (d > 2) steep++;
          else if (d < 0.5) flat++;
        }
      return { range: Math.max(...heights) - Math.min(...heights), steep, flat };
    };
    const terraced = sample(generateCourse(5).field);
    const smooth = sample(generateCourse(5, { ...P, terraceStep: 0 }).field);
    expect(terraced.range).toBeGreaterThan(P.hills + P.ridges * 0.6);
    // Ledges: the same climb gathered into flat treads and steep risers.
    expect(terraced.flat).toBeGreaterThan(smooth.flat * 1.2);
    expect(terraced.steep).toBeGreaterThan(smooth.steep);
  });

  it('spawns on the route, above the ground and below the ceiling, facing along the route', () => {
    const { spawn, field, route, ceiling } = generateCourse(9);
    const ground = sampleHeight(field, spawn.x, spawn.z);
    expect(spawn.y - ground).toBeCloseTo(30, 5);
    expect(spawn.y).toBeLessThan(ceiling);
    expect(Math.hypot(spawn.dirX, spawn.dirZ)).toBeCloseTo(1, 6);
    const ahead = { x: spawn.x + spawn.dirX * 20, z: spawn.z + spawn.dirZ * 20 };
    expect(Math.min(...route.map((p) => Math.hypot(p.x - ahead.x, p.z - ahead.z)))).toBeLessThan(2);
  });

  it('generates quickly enough to make a new course on the fly', () => {
    const t = performance.now();
    generateCourse(11);
    expect(performance.now() - t).toBeLessThan(500);
  });
});
