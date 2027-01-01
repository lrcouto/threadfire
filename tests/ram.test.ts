import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RamAttack } from '../src/combat/RamAttack';
import { Dragon } from '../src/entities/Dragon';
import { DummyFlyer } from '../src/entities/DummyFlyer';
import { FlightModel } from '../src/flight/FlightModel';
import { neutralActions } from '../src/input/actions';
import { SphereCollider } from '../src/world/colliders';
import { DT } from './helpers';

const path = { cx: 0, cz: -300, y: 200, radius: 80, direction: 1 as const };

/**
 * A still (paused) dummy, and a rammer `distance` behind its middle (along +Z, facing
 * -Z), `side` units off to the right.
 */
const setup = (distance: number, side = 0) => {
  const dummy = new DummyFlyer(new Dragon(), { ...path });
  dummy.paused = true;
  const middle = dummy.predict(0, new THREE.Vector3());
  const body = new THREE.Object3D();
  body.position.set(middle.x + side, middle.y - 0.35, middle.z + distance);
  const flight = new FlightModel();
  flight.launch(body);
  const ram = new RamAttack();
  const targets = [dummy];
  const actions = neutralActions();
  /** Fly `seconds`; returns how many ram hits. */
  const run = (seconds: number) => {
    let hits = 0;
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      dummy.update(DT);
      ram.steer(DT, body, flight, targets);
      flight.update(DT, actions, body);
      if (ram.update(DT, body, flight, targets)) hits++;
    }
    return hits;
  };
  const dash = (extra = 80) => {
    flight.dash(body, extra, 0.3);
    ram.startDash(0.3);
  };
  return { dummy, body, flight, ram, run, dash };
};

describe('ramming', () => {
  it('a dash into the dummy hits once: damage, knockback, and the dash ends with speed lost', () => {
    const { dummy, flight, ram, run, dash } = setup(25);
    run(DT);
    dash();
    const before = flight.speed;
    expect(run(0.3)).toBe(1);
    expect(dummy.health).toBe(dummy.maxHealth - ram.damage);
    expect(flight.dashing).toBe(false);
    expect(flight.speed).toBeLessThan(before * 0.7);
    run(0.2);
    expect(dummy.knockOffset.length()).toBeGreaterThan(1);
    expect(dummy.knockOffset.z).toBeLessThan(0); // pushed along the ram's path (-Z)
  });

  it('flying into it without a dash does no damage', () => {
    const { dummy, run } = setup(25);
    expect(run(1)).toBe(0);
    expect(dummy.health).toBe(dummy.maxHealth);
  });

  it('a dash just beside it misses (assist off)', () => {
    const { dummy, ram, run, dash } = setup(25, 5);
    ram.assist = false;
    run(DT);
    dash();
    expect(run(0.5)).toBe(0);
    expect(dummy.health).toBe(dummy.maxHealth);
  });

  it('still hits a little after the hold ends, but not long after', () => {
    const reach = (distance: number) => {
      const s = setup(distance);
      s.run(DT);
      s.dash();
      return s.run(1);
    };
    expect(reach(55)).toBe(1); // past the ~42 units the 0.3 s hold covers
    expect(reach(90)).toBe(0);
  });

  it('a dash spent on rock cannot hit after', () => {
    const { ram, run, dash } = setup(25);
    run(DT);
    dash();
    ram.cancel();
    expect(run(0.5)).toBe(0);
  });

  it('cannot pass through it without hitting, however fast', () => {
    const { run, dash } = setup(40);
    run(DT);
    dash(1500); // ~26 units a frame
    expect(run(0.2)).toBe(1);
  });

  it('one hit per dash; a new dash can hit again', () => {
    const { body, flight, run, dash } = setup(25);
    run(DT);
    const start = body.position.clone();
    dash();
    expect(run(0.3)).toBe(1);
    body.position.copy(start); // back, still dashing the same dash
    flight.dash(body, 80, 0.3);
    run(DT);
    expect(run(0.3)).toBe(0);
    body.position.copy(start);
    run(DT);
    dash();
    expect(run(0.3)).toBe(1);
  });

  it('ram assist steers a slightly-off dash onto the dummy, mildly', () => {
    const near = () => {
      const s = setup(35, 4); // ~6.5° off
      s.run(DT);
      return s;
    };
    const off = near();
    off.ram.assist = false;
    off.dash();
    expect(off.run(0.4)).toBe(0);
    const on = near();
    on.dash();
    expect(on.run(0.4)).toBe(1);
    const far = setup(35, 16); // ~25°: outside the cone
    far.run(DT);
    far.dash();
    expect(far.run(0.4)).toBe(0);
  });

  it('a knocked dummy eases back onto its circle', () => {
    const { dummy, run } = setup(100);
    dummy.knock(new THREE.Vector3(25, 0, 0));
    run(0.4);
    expect(dummy.knockOffset.length()).toBeGreaterThan(2);
    run(3);
    expect(dummy.knockOffset.length()).toBeLessThan(0.1);
  });
});

describe('SphereCollider', () => {
  it('pushes a touching sphere out along the line between centers', () => {
    const center = new THREE.Vector3(0, 0, 0);
    const col = new SphereCollider(center, 1);
    const n = new THREE.Vector3();
    expect(col.resolveSphere(new THREE.Vector3(1.2, 0, 0), 0.5, n)).toBeCloseTo(0.3, 6);
    expect(n.x).toBeCloseTo(1, 6);
    expect(col.resolveSphere(new THREE.Vector3(2, 0, 0), 0.5, n)).toBe(0);
    center.set(1.5, 0, 0); // moves with its owner
    expect(col.resolveSphere(new THREE.Vector3(2, 0, 0), 0.5, n)).toBeGreaterThan(0);
  });
});
