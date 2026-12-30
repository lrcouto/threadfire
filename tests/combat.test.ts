import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BoltLauncher } from '../src/combat/BoltLauncher';
import { RamDash } from '../src/combat/RamDash';
import { neutralActions } from '../src/input/actions';
import { PillarCollider } from '../src/world/colliders';
import { DT, fly, launch } from './helpers';

describe('BoltLauncher', () => {
  const setup = () => {
    const scene = new THREE.Scene();
    const head = new THREE.Object3D();
    head.position.set(0, 30, 0);
    scene.add(head);
    const launcher = new BoltLauncher(scene);
    const velocity = new THREE.Vector3(0, 0, -60);
    const colliders = [new PillarCollider(0, -200, 6, 100)];
    let fired = 0;
    const run = (seconds: number, fire: boolean) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        const before = launcher.charges;
        launcher.update(DT, fire, head, velocity, colliders);
        if (launcher.charges < before) fired++;
      }
      return fired;
    };
    return { scene, launcher, run };
  };

  it('fires a magazine, then stays empty while fire is held', () => {
    const { launcher, run } = setup();
    expect(run(1, true)).toBe(launcher.maxCharges);
    expect(run(2, true)).toBe(launcher.maxCharges);
    expect(launcher.charges).toBe(0);
  });

  it('refills rechargeDelay seconds after the last shot', () => {
    const { launcher, run } = setup();
    run(1, true); // last shot leaves at 2 × fireInterval = 0.4 s
    run(launcher.rechargeDelay - 0.7, false);
    expect(launcher.charges).toBe(0);
    run(0.5, false);
    expect(launcher.charges).toBe(launcher.maxCharges);
  });

  it('returns bolts and puffs to the pool, leaving the scene clean', () => {
    const { scene, run } = setup();
    run(1, true);
    expect(scene.children.length).toBeGreaterThan(1);
    run(4, false);
    expect(scene.children.length).toBe(1);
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

  it('a bump ends the dash', () => {
    const { fm, obj } = launch();
    fm.dash(obj, 80, 0.3);
    fm.update(DT, neutralActions(), obj);
    expect(fm.dashing).toBe(true);
    fm.bump(obj, new THREE.Vector3(0, 0, 1), 0.1);
    expect(fm.dashing).toBe(false);
  });
});
