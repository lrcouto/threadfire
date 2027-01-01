import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BoltLauncher, type BoltTarget, segmentHitsSphere } from '../src/combat/BoltLauncher';
import { RamDash } from '../src/combat/RamDash';
import { neutralActions } from '../src/input/actions';
import { PillarCollider } from '../src/world/colliders';
import { DT, fly, forwardOf, launch } from './helpers';

describe('BoltLauncher', () => {
  const setup = () => {
    const scene = new THREE.Scene();
    const head = new THREE.Object3D();
    head.position.set(0, 30, 0);
    scene.add(head);
    const launcher = new BoltLauncher(scene);
    const velocity = new THREE.Vector3(0, 0, -60);
    const colliders = [new PillarCollider(0, -200, 6, 100)];
    const targets: BoltTarget[] = [];
    let fired = 0;
    const run = (seconds: number, fire: boolean) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) if (launcher.update(DT, fire, head, velocity, colliders, targets)) fired++;
      return fired;
    };
    return { scene, head, launcher, run, targets };
  };

  it('fires one bolt per cooldown while fire is held', () => {
    const { launcher, run } = setup();
    expect(launcher.cooldown).toBe(0.5);
    expect(run(0.01, true)).toBe(1); // at once
    expect(run(0.45, true)).toBe(1); // still cooling down
    expect(run(2, true)).toBe(5); // then every 0.5 s
  });

  it('is ready again cooldown seconds after a shot', () => {
    const { launcher, run } = setup();
    run(DT, true);
    expect(launcher.cooldownLeft).toBeGreaterThan(0.45);
    run(0.5 + DT, false);
    expect(launcher.cooldownLeft).toBe(0);
    expect(run(DT, true)).toBe(2);
  });

  /** A target: one sphere at `at`, counting hits. */
  const sphereTarget = (at: THREE.Vector3, radius = 0.5) => {
    const t = { hittable: true, hitSpheres: [{ center: at, radius }], hits: 0, damage: 0, point: new THREE.Vector3(),
      hit(d: number, p: THREE.Vector3) { t.hits++; t.damage += d; t.point.copy(p); } };
    return t;
  };

  it('hits a target in its path, once, dealing its damage', () => {
    const { launcher, run, targets } = setup();
    const t = sphereTarget(new THREE.Vector3(0, 30, -100));
    targets.push(t);
    run(DT, true);
    run(0.4, false);
    expect(t.hits).toBe(1);
    expect(t.damage).toBe(launcher.damage);
    expect(t.point.z).toBeGreaterThan(-101.5); // stopped at the target, not past it
    expect(launcher.inFlight).toBe(0);
  });

  it('misses a target just off its path', () => {
    const { run, targets } = setup();
    const t = sphereTarget(new THREE.Vector3(1.2, 30, -100)); // bolt r 0.4 + target r 0.5 < 1.2
    targets.push(t);
    run(DT, true);
    run(0.4, false);
    expect(t.hits).toBe(0);
  });

  it('cannot skip through a small target between frames, however fast', () => {
    const { launcher, run, targets } = setup();
    launcher.muzzleSpeed = 1000; // ~18 units per frame, much more than the target is wide
    const t = sphereTarget(new THREE.Vector3(0, 30, -77.3), 0.3);
    targets.push(t);
    run(DT, true);
    run(0.3, false);
    expect(t.hits).toBe(1);
  });

  it('ignores targets that are not hittable', () => {
    const { run, targets } = setup();
    const t = { ...sphereTarget(new THREE.Vector3(0, 30, -100)), hittable: false };
    targets.push(t);
    run(DT, true);
    run(0.4, false);
    expect(t.hits).toBe(0);
  });

  it('returns bolts and puffs to the pool, leaving the scene clean', () => {
    const { scene, run } = setup();
    run(1, true);
    expect(scene.children.length).toBeGreaterThan(1);
    run(4, false);
    expect(scene.children.length).toBe(1);
  });
});

describe('segmentHitsSphere', () => {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  it('gives the fraction where the swept sphere first touches', () => {
    expect(segmentHitsSphere(v(0, 0, 0), v(10, 0, 0), 0.5, v(5, 0, 0), 1.5)).toBeCloseTo(0.3, 6);
    expect(segmentHitsSphere(v(0, 0, 0), v(10, 0, 0), 0.5, v(5, 2.1, 0), 1.5)).toBeNull();
    expect(segmentHitsSphere(v(0, 0, 0), v(2, 0, 0), 0.5, v(5, 0, 0), 1.5)).toBeNull(); // falls short
    expect(segmentHitsSphere(v(5, 0, 0), v(9, 0, 0), 0.5, v(5, 0, 0), 1.5)).toBe(0); // starts inside
  });
});

describe('RamDash', () => {
  it('is edge-triggered and respects the cooldown', () => {
    const ram = new RamDash();
    const results = [true, true, false, true, false].map((held) => ram.update(0.5, held));
    // press → dash; still held → nothing; released; pressed again 1 s later → still cooling down.
    expect(results).toEqual([true, false, false, false, false]);
    ram.update(ram.cooldown, false);
    expect(ram.update(DT, true)).toBe(true);
  });
});

describe('FlightModel dash', () => {
  const distance = (hold: number | null) => {
    const { fm, obj } = launch();
    if (hold !== null) fm.dash(obj, 80, hold);
    fly(fm, obj, 3);
    return -obj.position.z;
  };

  it('a dash covers extra ground, more with a longer hold', () => {
    const base = distance(null);
    expect(distance(0)).toBeGreaterThan(base + 20);
    expect(distance(0.3)).toBeGreaterThan(distance(0));
  });

  it('dashes toward a given direction: body and velocity turn onto it', () => {
    const { fm, obj } = launch();
    const toward = new THREE.Vector3(-1, 0.6, -1).normalize(); // up and to the left, ~50° off
    fm.dash(obj, 80, 0.3, toward, Math.PI / 2);
    expect(forwardOf(obj).angleTo(toward)).toBeLessThan(1e-6);
    expect(fm.velocity.clone().normalize().angleTo(toward)).toBeLessThan(1e-6);
    fm.update(DT, neutralActions(), obj);
    expect(fm.velocity.clone().normalize().angleTo(toward)).toBeLessThan(0.05);
  });

  it('turns at most maxTurn toward a direction behind, then dashes that way', () => {
    for (const toward of [new THREE.Vector3(1, 0, 0.5).normalize(), new THREE.Vector3(0, 0, 1)]) {
      const { fm, obj } = launch();
      const before = forwardOf(obj);
      fm.dash(obj, 80, 0.3, toward, Math.PI / 2);
      const after = forwardOf(obj);
      expect(THREE.MathUtils.radToDeg(before.angleTo(after))).toBeCloseTo(90, 3);
      expect(after.angleTo(toward)).toBeLessThan(before.angleTo(toward)); // turned toward it
    }
  });

  it('a bump ends the dash', () => {
    const { fm, obj } = launch();
    fm.dash(obj, 80, 0.3);
    fm.update(DT, neutralActions(), obj);
    expect(fm.dashing).toBe(true);
    fm.bump(obj, new THREE.Vector3(0, 0, 1), 0.1);
    expect(fm.dashing).toBe(false);
  });
});
