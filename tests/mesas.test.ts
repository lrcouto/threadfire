import { describe, expect, it } from 'vitest';
import { DEFAULT_COURSE_PARAMS as P, generateCourse, sampleHeight } from '../src/world/course';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const courses = SEEDS.map((s) => generateCourse(s));

describe('mesas', () => {
  it.each(SEEDS)('seed %i: a handful beside the route, a couple in the open', (seed) => {
    const { mesas } = courses[seed - 1];
    const beside = mesas.filter((m) => m.onRoute).length;
    expect(beside).toBeGreaterThanOrEqual(3);
    expect(beside).toBeLessThanOrEqual(P.mesas.routeMax);
    expect(mesas.length - beside).toBeLessThanOrEqual(P.mesas.open);
  });

  it.each(SEEDS)('seed %i: are raised into the ground, flat-topped at their height', (seed) => {
    const { mesas, field } = courses[seed - 1];
    for (const m of mesas) {
      expect(sampleHeight(field, m.x, m.z)).toBeGreaterThan(m.height - P.roughness - 1);
      expect(sampleHeight(field, m.x, m.z)).toBeLessThan(m.height + P.roughness + 1);
    }
  });

  it.each(SEEDS)('seed %i: keep out of the riverbed, so the route stays low and open', (seed) => {
    const { route, field } = courses[seed - 1];
    const low = P.hills + P.roughness + P.ridges + 1;
    for (let s = 0; s < route.length; s += 3) {
      const p = route[s], q = route[(s + 1) % route.length];
      const len = Math.hypot(q.x - p.x, q.z - p.z), sx = (q.z - p.z) / len, sz = -(q.x - p.x) / len;
      for (const d of [-P.washWidth, 0, P.washWidth])
        expect(sampleHeight(field, p.x + sx * d, p.z + sz * d)).toBeLessThan(low);
    }
  });

  it.each(SEEDS)('seed %i: none near the spawn point', (seed) => {
    const { mesas, spawn } = courses[seed - 1];
    for (const m of mesas) expect(Math.hypot(m.x - spawn.x, m.z - spawn.z) - m.reach).toBeGreaterThan(100);
  });

  it('some rise past the ceiling\'s hard stop (fly around), most can be flown over', () => {
    const all = courses.flatMap((c) => c.mesas.map((m) => m.height > c.ceiling + 20));
    const tall = all.filter(Boolean).length;
    expect(tall).toBeGreaterThan(0.15 * all.length);
    expect(tall).toBeLessThan(0.5 * all.length);
  });

  it.each(SEEDS)('seed %i: mesas beside the route hide the way ahead around a bend', (seed) => {
    const { mesas, route, field } = courses[seed - 1];
    const n = route.length;
    let blockers = 0;
    for (const m of mesas.filter((q) => q.onRoute)) {
      // The route point nearest the mesa, then pairs of points either side of it.
      let near = 0;
      for (let s = 0; s < n; s++) if (Math.hypot(route[s].x - m.x, route[s].z - m.z) < Math.hypot(route[near].x - m.x, route[near].z - m.z)) near = s;
      const blocked = [20, 30, 40, 50].some((k) => {
        const a = route[(near - k + n) % n], b = route[(near + k) % n];
        const ya = sampleHeight(field, a.x, a.z) + 30, yb = sampleHeight(field, b.x, b.z) + 30;
        // Is the ground above the sight line anywhere between them?
        for (let t = 0.05; t < 1; t += 0.05) {
          const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          if (sampleHeight(field, x, z) > ya + (yb - ya) * t) return true;
        }
        return false;
      });
      if (blocked) blockers++;
    }
    expect(blockers).toBeGreaterThanOrEqual(1);
  });
});
