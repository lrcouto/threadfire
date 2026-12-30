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
    const { colliders } = createObstacles(course.obstacles, seed);
    const c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const p of course.route) {
      c.set(p.x, sampleHeight(course.field, p.x, p.z) + 15, p.z);
      for (const col of colliders) expect(col.resolveSphere(c, 1, n)).toBeLessThanOrEqual(0);
    }
  });

  it.each(SEEDS)('seed %i: thick pillars keep clear of the route; all stand on open ground', (seed) => {
    const { obstacles, route, field } = generateCourse(seed);
    for (const p of obstacles.pillars) {
      if (p.radius > 2.5) expect(distanceToRoute(route, p.x, p.z) - p.radius).toBeGreaterThan(10); // weave poles are ≤ 2.5
      expect(p.baseY).toBeLessThanOrEqual(sampleHeight(field, p.x, p.z)); // sunk into the ground, no floating
      expect(Math.abs(sampleHeight(field, p.x, p.z))).toBeLessThan(P.hills + P.roughness + 1); // not on the cliffs
    }
  });

  it.each(SEEDS)('seed %i: nothing near the spawn point', (seed) => {
    const { obstacles, spawn } = generateCourse(seed);
    for (const p of obstacles.pillars) expect(Math.hypot(p.x - spawn.x, p.z - spawn.z)).toBeGreaterThan(30);
    for (const b of obstacles.boxes) expect(Math.hypot(b.x - spawn.x, b.z - spawn.z)).toBeGreaterThan(30);
  });

  it('puts the ceiling a little above the tallest obstacle', () => {
    const { obstacles, ceiling } = generateCourse(6);
    expect(ceiling).toBeCloseTo(obstacles.tallest + P.ceilingMargin, 6);
    const tops = [
      ...obstacles.pillars.map((p) => p.baseY + p.height),
      ...obstacles.boxes.map((b) => b.y + b.sizeY / 2),
    ];
    expect(Math.max(...tops)).toBeCloseTo(obstacles.tallest, 6);
  });
});

describe('createObstacles', () => {
  const course = generateCourse(8);
  const { root, colliders } = createObstacles(course.obstacles, 8);

  it('makes one mesh and one collider per part', () => {
    const parts = course.obstacles.pillars.length + course.obstacles.boxes.length;
    expect(root.children.length).toBe(parts);
    expect(colliders.length).toBe(parts);
  });

  it('box colliders sit where their meshes are, turned the same way', () => {
    const b = course.obstacles.boxes[0];
    const col = colliders[course.obstacles.pillars.length]; // boxes come after pillars
    const n = new THREE.Vector3();
    // A point just inside the box's end along its local Z (turned by yaw) is inside; just past it is not.
    const along = new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw));
    const inside = new THREE.Vector3(b.x, b.y, b.z).addScaledVector(along, b.sizeZ / 2 - 0.5);
    const outside = new THREE.Vector3(b.x, b.y, b.z).addScaledVector(along, b.sizeZ / 2 + 1.5);
    expect(col.resolveSphere(inside, 0.1, n)).toBeGreaterThan(0);
    expect(col.resolveSphere(outside, 0.1, n)).toBeLessThanOrEqual(0);
  });
});
