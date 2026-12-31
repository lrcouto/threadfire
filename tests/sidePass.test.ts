import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HeightFieldCollider } from '../src/world/colliders';
import { DEFAULT_COURSE_PARAMS as P, generateCourse, sampleHeight } from '../src/world/course';
import { createObstacles } from '../src/world/obstacleMeshes';
import { passWidth } from '../src/world/sidePass';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const courses = SEEDS.map((s) => generateCourse(s));
const S = P.sidePass;

/** The cliff foot's distance from the center by direction, for a course (route radius + margin). */
const boundary = (c: ReturnType<typeof generateCourse>) => {
  const n = c.route.length;
  return (theta: number) => {
    const q = c.route[((Math.round((theta / (2 * Math.PI)) * n) % n) + n) % n];
    return Math.hypot(q.x, q.z) + P.boundaryMargin;
  };
};
/** A point `inside` units in from the cliff foot, at angle u from the pass's middle. */
const at = (c: ReturnType<typeof generateCourse>, u: number, inside: number) => {
  const theta = c.sidePass.theta + u, r = boundary(c)(theta) - inside;
  return { x: Math.cos(theta) * r, z: Math.sin(theta) * r };
};
const low = P.hills + P.roughness + P.ridges + 1;

describe('side pass', () => {
  it.each(SEEDS)('seed %i: one pass along the edge, its length in range, away from the spawn', (seed) => {
    const c = courses[seed - 1], sp = c.sidePass;
    const length = 2 * sp.halfAngle * boundary(c)(sp.theta);
    expect(length).toBeGreaterThan(S.lengthMin - 5);
    expect(length).toBeLessThan(S.lengthMax + 5);
    const spawnAngle = Math.atan2(c.spawn.z, c.spawn.x);
    expect(Math.abs(Math.atan2(Math.sin(sp.theta - spawnAngle), Math.cos(sp.theta - spawnAngle)))).toBeGreaterThan(sp.halfAngle);
  });

  it.each(SEEDS)('seed %i: the wall rises past the hard stop beside a low, clean floor', (seed) => {
    const c = courses[seed - 1], sp = c.sidePass;
    for (let u = -sp.halfAngle; u <= sp.halfAngle; u += sp.halfAngle / 6) {
      const w = passWidth(sp, u);
      const floor = at(c, u, w / 2), wall = at(c, u, w + S.wallRun + sp.thick / 2);
      expect(Math.abs(sampleHeight(c.field, floor.x, floor.z))).toBeLessThan(P.hills + P.roughness + 1); // no badlands ridges in the pass
      expect(sampleHeight(c.field, wall.x, wall.z)).toBeGreaterThan(c.ceiling + 20);
    }
  });

  it.each(SEEDS)('seed %i: the wall slopes down at both ends, so the pass can be entered', (seed) => {
    const c = courses[seed - 1], sp = c.sidePass;
    for (const side of [-1, 1]) {
      const u = side * (sp.halfAngle + (S.endRun + 10) / boundary(c)(sp.theta));
      const w = passWidth(sp, side * sp.halfAngle);
      const wall = at(c, u, w + S.wallRun + sp.thick / 2);
      expect(sampleHeight(c.field, wall.x, wall.z)).toBeLessThan(low);
    }
  });

  it.each(SEEDS)('seed %i: flying along the pass (through the tunnel) is clear', (seed) => {
    const c = courses[seed - 1], sp = c.sidePass;
    const ground = new HeightFieldCollider(c.field);
    const { colliders } = createObstacles(c.obstacles);
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const steps = Math.ceil((2 * sp.halfAngle * boundary(c)(sp.theta)) / 3);
    for (let i = 0; i <= steps; i++) {
      const u = -sp.halfAngle + (2 * sp.halfAngle * i) / steps;
      const q = at(c, u, passWidth(sp, u) / 2);
      for (const h of [15, 35]) {
        v.set(q.x, sampleHeight(c.field, q.x, q.z) + h, q.z);
        expect(ground.resolveSphere(v, 1.5, n)).toBeLessThanOrEqual(0);
        for (const col of colliders) expect(col.resolveSphere(v, 1.5, n)).toBeLessThanOrEqual(0);
      }
    }
  });

  it.each(SEEDS)('seed %i: the tunnel roof closes the pass from above, with no gaps', (seed) => {
    const c = courses[seed - 1], sp = c.sidePass;
    const roof = c.obstacles.arches.filter((a) => a.style === 'roof');
    expect(roof.length).toBeGreaterThan(10);
    const { colliders } = createObstacles({ ...c.obstacles, rocks: [], boxes: [], arches: roof });
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const steps = Math.ceil(((sp.roofTo - sp.roofFrom) * boundary(c)(sp.theta)) / 1);
    for (let i = 1; i < steps; i++) {
      const u = sp.roofFrom + ((sp.roofTo - sp.roofFrom) * i) / steps, w = passWidth(sp, u);
      // Floor height from the middle of the pass: near the wall, ground triangles already climb it.
      const mid = at(c, u, w / 2), floor = sampleHeight(c.field, mid.x, mid.z);
      for (const inside of [w * 0.15, w / 2, w * 0.85]) {
        const q = at(c, u, inside);
        let hit = false;
        // Dropped from above the roof down to just under it: meets rock.
        for (let y = floor + sp.roofHeight + 15; y > floor + sp.roofHeight - 15 && !hit; y -= 1) {
          v.set(q.x, y, q.z);
          hit = colliders.some((col) => col.resolveSphere(v, 1, n) > 0);
        }
        expect(hit).toBe(true);
      }
    }
  });

  it.each(SEEDS)('seed %i: roof bands are sunk into the wall and the cliff', (seed) => {
    const c = courses[seed - 1];
    for (const band of c.obstacles.arches.filter((a) => a.style === 'roof'))
      for (const end of [band.points[0], band.points[band.points.length - 1]])
        expect(end.y).toBeLessThan(sampleHeight(c.field, end.x, end.z));
  });

  it.each(SEEDS)('seed %i: mesas and rocks keep off the pass', (seed) => {
    const c = courses[seed - 1], sp = c.sidePass;
    const depth = S.widthMax + S.wallRun + S.thickMax + S.outerRun;
    for (let u = -sp.halfAngle; u <= sp.halfAngle; u += sp.halfAngle / 8) {
      const q = at(c, u, depth / 2);
      for (const m of c.mesas) expect(Math.hypot(m.x - q.x, m.z - q.z)).toBeGreaterThan(m.reach + depth / 2);
      for (const r of c.obstacles.rocks) expect(Math.hypot(r.x - q.x, r.z - q.z)).toBeGreaterThan(depth / 2);
    }
  });
});
