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

  it('the middle of the arena is open ground too', () => {
    expect(Math.abs(sampleHeight(generateCourse(3).field, 0, 0))).toBeLessThanOrEqual(groundLimit);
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
