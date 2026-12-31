import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Dragon } from '../src/entities/Dragon';
import { FlightModel } from '../src/flight/FlightModel';
import { neutralActions } from '../src/input/actions';
import { ArchCollider, BoxCollider, HeightFieldCollider, PillarCollider, RockCollider, type Collider } from '../src/world/colliders';
import type { HeightField } from '../src/world/course';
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

describe('ArchCollider', () => {
  // A half-circle arch of radius 30 in the x-y plane, band radius 4 (6 at the feet).
  const points = Array.from({ length: 17 }, (_, i) => {
    const a = Math.PI * (1 - i / 16);
    return { x: Math.cos(a) * 30, y: Math.sin(a) * 30, z: 0 };
  });
  const radii = points.map((_, i) => (i === 0 || i === 16 ? 6 : 4));
  const arch = new ArchCollider(points, radii);
  const n = new THREE.Vector3();

  it('lets you fly through the opening', () => {
    expect(arch.resolveSphere(new THREE.Vector3(0, 10, 0), 2, n)).toBe(0);
    expect(arch.resolveSphere(new THREE.Vector3(0, 22, 0), 2, n)).toBe(0);
  });

  it('is hit at the crown, from below, pushing down', () => {
    expect(arch.resolveSphere(new THREE.Vector3(0, 25, 0), 2, n)).toBeGreaterThan(0);
    expect(n.y).toBeLessThan(-0.9);
  });

  it('is hit from above and from the side, pushing outward', () => {
    expect(arch.resolveSphere(new THREE.Vector3(0, 35, 0), 2, n)).toBeGreaterThan(0);
    expect(n.y).toBeGreaterThan(0.9);
    expect(arch.resolveSphere(new THREE.Vector3(0, 30, 5), 2, n)).toBeGreaterThan(0);
    expect(n.z).toBeGreaterThan(0.9);
  });

  it('uses the thicker radius at the feet', () => {
    expect(arch.resolveSphere(new THREE.Vector3(30, 0, 6.5), 1, n)).toBeGreaterThan(0);
    expect(arch.resolveSphere(new THREE.Vector3(0, 30, 6.5), 1, n)).toBe(0);
  });

  it('misses far away', () => {
    expect(arch.resolveSphere(new THREE.Vector3(0, 0, 100), 2, n)).toBe(0);
  });
});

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

/** A 10×10-cell field: flat at 0 for x < 40, a 45° slope rising +x from x = 40 to 80. */
function rampField(): HeightField {
  const cells = 10, size = 8;
  const heights = new Float32Array((cells + 1) * (cells + 1));
  for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = Math.max(0, i * size - 40);
  return { originX: 0, originZ: 0, cellSize: size, cellsX: cells, cellsZ: cells, heights };
}

describe('HeightFieldCollider', () => {
  const ground = new HeightFieldCollider(rampField());
  const n = new THREE.Vector3();

  it('ignores a sphere clear of the ground', () => {
    expect(ground.resolveSphere(new THREE.Vector3(20, 2, 40), 1, n)).toBeLessThanOrEqual(0);
  });

  it('pushes a sphere touching flat ground straight up', () => {
    const depth = ground.resolveSphere(new THREE.Vector3(20, 0.6, 40), 1, n);
    expect(depth).toBeCloseTo(0.4, 5);
    expect(n.y).toBeCloseTo(1, 5);
  });

  it('pushes a sphere against a slope out along the slope normal, partly sideways', () => {
    // On the 45° slope at x = 60 the surface is y = 20; a sphere just off it, toward -x.
    const depth = ground.resolveSphere(new THREE.Vector3(59.5, 20.5, 40), 1, n);
    expect(depth).toBeGreaterThan(0);
    expect(n.x).toBeCloseTo(-Math.SQRT1_2, 3);
    expect(n.y).toBeCloseTo(Math.SQRT1_2, 3);
  });

  it('pushes a sphere whose center sank below the surface back up through it', () => {
    const depth = ground.resolveSphere(new THREE.Vector3(20, -3, 40), 1, n);
    expect(depth).toBeCloseTo(4, 5);
    expect(n.y).toBe(1);
  });
});

describe('RockCollider', () => {
  // A hoodoo-like rock: radius 6 at the base, a 3-wide waist at mid height, a 7-wide cap at the top (height 40).
  const rock = new RockCollider(0, 0, 0, 40, [6, 5, 3, 6, 7]);
  const n = new THREE.Vector3();

  it('follows the profile: misses the waist, hits the cap at the same distance', () => {
    expect(rock.resolveSphere(new THREE.Vector3(5, 20, 0), 0.5, n)).toBeLessThanOrEqual(0); // waist radius 3
    expect(rock.resolveSphere(new THREE.Vector3(6.8, 39, 0), 0.5, n)).toBeGreaterThan(0); // cap radius ~7
    expect(n.x).toBeCloseTo(1, 5);
  });

  it('is hit from below the cap overhang', () => {
    // Just under the cap's edge (cap widens from 6 at y=30 to 7 at y=40): the sphere's top reaches it.
    expect(rock.resolveSphere(new THREE.Vector3(6.6, 34, 0), 0.5, n)).toBeGreaterThan(0);
  });

  it('pushes a sphere on top straight up', () => {
    expect(rock.resolveSphere(new THREE.Vector3(1, 40.3, 0), 0.5, n)).toBeCloseTo(0.2, 5);
    expect(n.y).toBeCloseTo(1, 5);
  });

  it('ignores spheres clear of it, above it and below its base', () => {
    expect(rock.resolveSphere(new THREE.Vector3(10, 20, 0), 0.5, n)).toBeLessThanOrEqual(0);
    expect(rock.resolveSphere(new THREE.Vector3(0, 41, 0), 0.5, n)).toBeLessThanOrEqual(0);
    expect(rock.resolveSphere(new THREE.Vector3(0, -1, 0), 0.5, n)).toBeLessThanOrEqual(0);
  });
});
