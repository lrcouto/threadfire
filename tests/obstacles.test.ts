import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COURSE_PARAMS as P, generateCourse, sampleHeight } from '../src/world/course';
import { createObstacles } from '../src/world/obstacleMeshes';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const distanceToRoute = (route: { x: number; z: number }[], x: number, z: number) =>
  Math.min(...route.map((p) => Math.hypot(p.x - x, p.z - z)));

describe('obstacle layout', () => {
  it('is the same for the same seed', () => {
    expect(generateCourse(4).obstacles).toEqual(generateCourse(4).obstacles);
  });

  it('uses every kind of feature across seeds', () => {
    const kinds = new Set(SEEDS.flatMap((s) => generateCourse(s).obstacles.features.map((f) => f.kind)));
    expect([...kinds].sort()).toEqual(['forest', 'gate', 'gateRun', 'scatter', 'weave']);
  });

  it.each(SEEDS)('seed %i: features never overlap', (seed) => {
    const { features } = generateCourse(seed).obstacles;
    for (let a = 0; a < features.length; a++)
      for (let b = a + 1; b < features.length; b++) {
        const fa = features[a], fb = features[b];
        expect(Math.hypot(fa.x - fb.x, fa.z - fb.z)).toBeGreaterThan(fa.radius + fb.radius);
      }
  });

  it.each(SEEDS)('seed %i: the route itself is always flyable (nothing blocks its center line)', (seed) => {
    const course = generateCourse(seed);
    const { colliders } = createObstacles(course.obstacles);
    const c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const p of course.route) {
      c.set(p.x, sampleHeight(course.field, p.x, p.z) + 15, p.z);
      for (const col of colliders) expect(col.resolveSphere(c, 1, n)).toBeLessThanOrEqual(0);
    }
  });

  it.each(SEEDS)('seed %i: thick rocks keep clear of the route; all stand on open ground', (seed) => {
    const { obstacles, route, field } = generateCourse(seed);
    for (const p of obstacles.rocks) {
      const widest = p.radius * Math.max(...p.profile);
      if (p.shape !== 'spire') expect(distanceToRoute(route, p.x, p.z) - widest).toBeGreaterThan(3); // weave spires sit on the lane edge; gate posts flank the route
      expect(p.baseY).toBeLessThanOrEqual(sampleHeight(field, p.x, p.z)); // sunk into the ground, no floating
      expect(Math.abs(sampleHeight(field, p.x, p.z))).toBeLessThan(P.hills + P.roughness + 1); // not on the cliffs
    }
  });

  it.each(SEEDS)('seed %i: nothing near the spawn point', (seed) => {
    const { obstacles, spawn } = generateCourse(seed);
    for (const p of obstacles.rocks) expect(Math.hypot(p.x - spawn.x, p.z - spawn.z)).toBeGreaterThan(30);
    for (const b of obstacles.boxes) expect(Math.hypot(b.x - spawn.x, b.z - spawn.z)).toBeGreaterThan(30);
  });

  it.each(SEEDS)('seed %i: some towers rise past the ceiling\'s hard stop, so you can\'t fly over everything', (seed) => {
    const { obstacles, ceiling } = generateCourse(seed);
    const hardStop = ceiling + 20; // FlightModel ceilingSoftness default
    const towers = obstacles.rocks.filter((p) => p.baseY + p.height > hardStop);
    expect(towers.length).toBeGreaterThanOrEqual(3);
    // …but most rocks stay below the ceiling.
    expect(towers.length / obstacles.rocks.length).toBeLessThan(0.3);
  });

  it('tracks the tallest obstacle', () => {
    const { obstacles } = generateCourse(6);
    const tops = [...obstacles.rocks.map((p) => p.baseY + p.height), ...obstacles.boxes.map((b) => b.y + b.sizeY / 2)];
    expect(Math.max(...tops)).toBeCloseTo(obstacles.tallest, 6);
  });

  it('uses every rock shape', () => {
    const shapes = new Set(SEEDS.flatMap((s) => generateCourse(s).obstacles.rocks.map((r) => r.shape)));
    expect([...shapes].sort()).toEqual(['butte', 'column', 'hoodoo', 'spire']);
  });
});

describe('createObstacles', () => {
  const course = generateCourse(8);
  const { root, colliders } = createObstacles(course.obstacles);

  it('makes one merged rock mesh, one mesh per box, and one collider per part', () => {
    expect(root.children.length).toBe(1 + course.obstacles.boxes.length);
    expect(colliders.length).toBe(course.obstacles.rocks.length + course.obstacles.boxes.length);
  });

  it('rock faces point outward (visible from outside) and the top faces up', () => {
    const rocks = root.getObjectByName('rocks') as THREE.Mesh;
    const pos = rocks.geometry.getAttribute('position');
    const nrm = rocks.geometry.getAttribute('normal');
    const rock = course.obstacles.rocks[0];
    // The first rock's triangles come first: check every one of them points away from its axis.
    const sideTris = (rock.profile.length - 1) * 2 * 9; // at most 9 sides
    const v = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let t = 0; t < sideTris && t * 3 < pos.count; t++) {
      v.fromBufferAttribute(pos, t * 3);
      if (Math.hypot(v.x - rock.x, v.z - rock.z) > rock.radius * 2) break; // into the next rock
      nn.fromBufferAttribute(nrm, t * 3);
      const outward = new THREE.Vector3(v.x - rock.x, 0, v.z - rock.z);
      if (outward.lengthSq() < 1e-6) { expect(nn.y).toBeGreaterThan(0); continue; } // top fan center
      expect(nn.dot(outward.normalize()) + nn.y).toBeGreaterThan(0);
    }
  });

  it('rock meshes stay close to their colliders (what you see is what you hit)', () => {
    const rocks = root.getObjectByName('rocks') as THREE.Mesh;
    const pos = rocks.geometry.getAttribute('position');
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    let inside = 0, total = 0;
    for (let i = 0; i < pos.count; i += 7) {
      v.fromBufferAttribute(pos, i);
      // A vertex on the surface should be touching a collider: a small sphere there overlaps one.
      total++;
      if (colliders.some((c) => c.resolveSphere(v, 0.6, n) > 0)) inside++;
    }
    expect(inside / total).toBeGreaterThan(0.97);
  });

  it('box colliders sit where their meshes are, turned the same way', () => {
    const b = course.obstacles.boxes[0];
    const col = colliders[course.obstacles.rocks.length]; // boxes come after rocks
    const n = new THREE.Vector3();
    // A point just inside the box's end along its local Z (turned by yaw) is inside; just past it is not.
    const along = new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw));
    const inside = new THREE.Vector3(b.x, b.y, b.z).addScaledVector(along, b.sizeZ / 2 - 0.5);
    const outside = new THREE.Vector3(b.x, b.y, b.z).addScaledVector(along, b.sizeZ / 2 + 1.5);
    expect(col.resolveSphere(inside, 0.1, n)).toBeGreaterThan(0);
    expect(col.resolveSphere(outside, 0.1, n)).toBeLessThanOrEqual(0);
  });
});
