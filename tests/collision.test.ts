import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Dragon } from '../src/entities/Dragon';
import { FlightModel } from '../src/flight/FlightModel';
import { neutralActions } from '../src/input/actions';
import { BoxCollider, PillarCollider, type Collider } from '../src/world/colliders';
import { DT } from './helpers';

describe('colliders', () => {
  it('pillar pushes a touching sphere out sideways', () => {
    const n = new THREE.Vector3();
    const depth = new PillarCollider(0, 0, 5, 50).resolveSphere(new THREE.Vector3(5.5, 10, 0), 1, n);
    expect(depth).toBeGreaterThan(0);
    expect(n.x).toBeGreaterThan(0.9);
  });

  it('pillar ignores a sphere clear of it', () => {
    const n = new THREE.Vector3();
    expect(new PillarCollider(0, 0, 5, 50).resolveSphere(new THREE.Vector3(8, 10, 0), 1, n)).toBeLessThanOrEqual(0);
    expect(new PillarCollider(0, 0, 5, 50).resolveSphere(new THREE.Vector3(0, 52, 0), 1, n)).toBeLessThanOrEqual(0);
  });

  it('box pushes a sphere whose center is inside out through the nearest face', () => {
    const n = new THREE.Vector3();
    const box = new BoxCollider(new THREE.Matrix4(), new THREE.Vector3(2, 2, 2));
    const depth = box.resolveSphere(new THREE.Vector3(1.8, 0, 0), 0.5, n);
    expect(depth).toBeGreaterThan(0.5);
    expect(n.x).toBeGreaterThan(0.99);
  });
});

/** Fly the placeholder dragon straight along -Z from `start`, resolving collisions like Game does. */
function flyInto(colliders: Collider[], start: THREE.Vector3, seconds = 2) {
  const dragon = new Dragon();
  const obj = dragon.root;
  obj.position.copy(start);
  const fm = new FlightModel();
  fm.launch(obj);
  const a = neutralActions();
  const n = new THREE.Vector3();
  const c = new THREE.Vector3();
  let bumps = 0, stuckFrames = 0, minSpeed = Infinity;
  for (let i = 0; i < seconds / DT; i++) {
    fm.update(DT, a, obj);
    let bumped = false;
    for (const s of dragon.collisionSpheres) for (const col of colliders) {
      c.copy(s.offset).applyQuaternion(obj.quaternion).add(obj.position);
      const d = col.resolveSphere(c, s.radius, n);
      if (d > 0) { fm.bump(obj, n, d); bumped = true; }
    }
    if (bumped) bumps++;
    for (const s of dragon.collisionSpheres) for (const col of colliders) {
      c.copy(s.offset).applyQuaternion(obj.quaternion).add(obj.position);
      if (col.resolveSphere(c, s.radius, n) > 0.05) stuckFrames++;
    }
    minSpeed = Math.min(minSpeed, fm.speed);
  }
  dragon.dispose();
  return { bumps, stuckFrames, minSpeed };
}

describe('dragon vs pillar', () => {
  const pillar = [new PillarCollider(0, -60, 6, 100)];

  it('head-on: bumps, loses a lot of speed, never ends up inside', () => {
    const r = flyInto(pillar, new THREE.Vector3(0, 30, 0));
    expect(r.bumps).toBeGreaterThan(0);
    expect(r.minSpeed).toBeLessThan(35);
    expect(r.stuckFrames).toBe(0);
  });

  it('glancing: loses less speed than head-on', () => {
    const r = flyInto(pillar, new THREE.Vector3(5.9, 30, 0));
    expect(r.bumps).toBeGreaterThan(0);
    expect(r.minSpeed).toBeGreaterThan(35);
    expect(r.stuckFrames).toBe(0);
  });

  it('passing beside it touches nothing', () => {
    expect(flyInto(pillar, new THREE.Vector3(10, 30, 0)).bumps).toBe(0);
  });
});
