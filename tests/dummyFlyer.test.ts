import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Dragon } from '../src/entities/Dragon';
import { type CirclePath, DummyFlyer, findClearCircle, poseOnCircle } from '../src/entities/DummyFlyer';
import { HeightFieldCollider } from '../src/world/colliders';
import { generateCourse, sampleHeight } from '../src/world/course';
import { createObstacles } from '../src/world/obstacleMeshes';

const path: CirclePath = { cx: 10, cz: -20, y: 80, radius: 90, direction: 1 };
const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
const forward = () => new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
const up = () => new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
const toCenter = () => new THREE.Vector3(path.cx - pos.x, 0, path.cz - pos.z).normalize();

describe('dummy flyer', () => {
  it.each([1, -1] as const)('direction %i: stays on its circle, facing along it and banked toward the center', (direction) => {
    const p = { ...path, direction };
    for (let a = 0; a < 2 * Math.PI; a += 0.4) {
      poseOnCircle(p, a, 60, pos, quat);
      expect(Math.hypot(pos.x - p.cx, pos.z - p.cz)).toBeCloseTo(p.radius, 6);
      expect(pos.y).toBe(p.y);
      // Facing along the direction of travel: the next point round the circle.
      const next = new THREE.Vector3(p.cx + Math.cos(a + direction * 1e-3) * p.radius, p.y, p.cz + Math.sin(a + direction * 1e-3) * p.radius).sub(pos).normalize();
      expect(forward().dot(next)).toBeGreaterThan(0.999);
      expect(forward().y).toBeCloseTo(0, 6); // level
      // Banked: the up vector leans toward the center.
      const lean = up().dot(toCenter());
      expect(lean).toBeGreaterThan(0.3);
      expect(up().y).toBeGreaterThan(0.45); // ≤ 60°
    }
  });

  it('banks harder when faster or on a tighter circle', () => {
    const lean = (speed: number, radius: number) => {
      poseOnCircle({ ...path, radius }, 1, speed, pos, quat);
      return up().y;
    };
    expect(lean(80, 90)).toBeLessThan(lean(40, 90));
    expect(lean(60, 50)).toBeLessThan(lean(60, 150));
  });

  it('moves round at its speed, and stops when paused', () => {
    const dragon = new Dragon();
    const dummy = new DummyFlyer(dragon, { ...path });
    const start = dragon.root.position.clone();
    dummy.speed = 45;
    for (let i = 0; i < 60; i++) dummy.update(1 / 60);
    // One second at 45: an arc of 45 units, chord slightly shorter.
    const chord = 2 * path.radius * Math.sin(45 / path.radius / 2);
    expect(dragon.root.position.distanceTo(start)).toBeCloseTo(chord, 3);
    dummy.paused = true;
    const held = dragon.root.position.clone();
    dummy.update(1);
    expect(dragon.root.position.distanceTo(held)).toBe(0);
  });

  it.each(Array.from({ length: 20 }, (_, i) => i + 1))('seed %i: finds a clear circle ahead of the spawn, below the ceiling', (seed) => {
    const c = generateCourse(seed);
    const colliders = [new HeightFieldCollider(c.field), ...createObstacles(c.obstacles).colliders];
    const circle = findClearCircle(c.spawn, colliders, (x, z) => sampleHeight(c.field, x, z), c.ceiling);
    expect(circle).not.toBeNull();
    if (!circle) return;
    expect(circle.y).toBeLessThan(c.ceiling);
    // Ahead of the spawn.
    expect((circle.cx - c.spawn.x) * c.spawn.dirX + (circle.cz - c.spawn.z) * c.spawn.dirZ).toBeGreaterThan(0);
    // The dragon's collision spheres stay clear all the way round (finer than the search's probes).
    const dragon = new Dragon(), v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let a = 0; a < 2 * Math.PI; a += 0.02) {
      poseOnCircle(circle, a, 60, dragon.root.position, dragon.root.quaternion);
      dragon.root.updateMatrixWorld();
      for (const s of dragon.collisionSpheres) {
        v.copy(s.offset).applyMatrix4(dragon.root.matrixWorld);
        for (const col of colliders) expect(col.resolveSphere(v, s.radius, n)).toBeLessThanOrEqual(0);
      }
    }
  });
});

describe('dummy health', () => {
  const ground = () => 0;
  const make = () => {
    const dragon = new Dragon();
    return { dragon, dummy: new DummyFlyer(dragon, { ...path }, ground) };
  };

  it('keeps its hit spheres on the dragon as it flies', () => {
    const { dragon, dummy } = make();
    for (let i = 0; i < 30; i++) dummy.update(1 / 60);
    dragon.root.updateMatrixWorld();
    dragon.collisionSpheres.forEach((s, i) => {
      expect(dummy.hitSpheres[i].center.distanceTo(s.offset.clone().applyMatrix4(dragon.root.matrixWorld))).toBeLessThan(1e-9);
    });
  });

  it('loses health per hit and flashes', () => {
    const { dragon, dummy } = make();
    dummy.hit(10, new THREE.Vector3());
    expect(dummy.health).toBe(90);
    dummy.update(1 / 60);
    const m = (dragon.root.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(m.emissive.r).toBeGreaterThan(0.5);
    for (let i = 0; i < 20; i++) dummy.update(1 / 60);
    expect(m.emissive.r).toBe(0);
  });

  it('at 0 health: downed (not hittable), falls, vanishes at the ground, then respawns full', () => {
    const { dragon, dummy } = make();
    for (let i = 0; i < 10; i++) dummy.hit(10, new THREE.Vector3());
    expect(dummy.health).toBe(0);
    expect(dummy.hittable).toBe(false);
    dummy.hit(10, new THREE.Vector3()); // ignored while down
    expect(dummy.health).toBe(0);
    const y0 = dragon.root.position.y;
    dummy.update(0.5);
    expect(dragon.root.position.y).toBeLessThan(y0);
    for (let t = 0; t < 3; t += 0.05) dummy.update(0.05); // 80 up, gravity 40: lands in ~2 s
    expect(dragon.root.visible).toBe(false);
    expect(dummy.position).toBeNull();
    for (let t = 0; t < 1; t += 0.05) dummy.update(0.05);
    expect(dummy.hittable).toBe(true);
    expect(dummy.health).toBe(dummy.maxHealth);
    expect(dragon.root.visible).toBe(true);
    expect(dragon.root.position.y).toBe(path.y);
  });
});
