import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BoltLauncher } from '../src/combat/BoltLauncher';
import { leadMiss, newLeadSolution, solveLead } from '../src/combat/lead';
import { Dragon } from '../src/entities/Dragon';
import { DummyFlyer } from '../src/entities/DummyFlyer';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const S = 400;

describe('solveLead', () => {
  it('aims straight at a still target from a still shooter', () => {
    const lead = solveLead(v(0, 0, 0), v(0, 0, 0), S, (_t, out) => out.set(0, 0, -200), 2, newLeadSolution());
    expect(lead).not.toBeNull();
    expect(lead?.time).toBeCloseTo(0.5, 6);
    expect(lead?.direction.z).toBeCloseTo(-1, 6);
  });

  it('meets a target moving in a straight line, with the shooter moving too', () => {
    const muzzle = v(5, 30, 0), carrier = v(10, 0, -60);
    const start = v(80, 50, -250), velocity = v(-50, 5, 20);
    const predict = (t: number, out: THREE.Vector3) => out.copy(start).addScaledVector(velocity, t);
    const lead = solveLead(muzzle, carrier, S, predict, 2, newLeadSolution());
    expect(lead).not.toBeNull();
    if (!lead) return;
    const bolt = muzzle.clone().addScaledVector(lead.direction, S * lead.time).addScaledVector(carrier, lead.time);
    expect(bolt.distanceTo(predict(lead.time, v(0, 0, 0)))).toBeLessThan(1e-3);
    expect(leadMiss(muzzle, carrier, S, lead.direction, lead)).toBeLessThan(1e-3);
    // Aiming straight at where the target is now misses by about its motion during the flight.
    const naive = start.clone().sub(muzzle).normalize();
    expect(leadMiss(muzzle, carrier, S, naive, lead)).toBeGreaterThan(10);
  });

  it('gives up on targets out of range or too fast to catch', () => {
    expect(solveLead(v(0, 0, 0), v(0, 0, 0), S, (_t, out) => out.set(0, 0, -1000), 1.25, newLeadSolution())).toBeNull();
    const fleeing = (t: number, out: THREE.Vector3) => out.set(0, 0, -100 - 500 * t);
    expect(solveLead(v(0, 0, 0), v(0, 0, 0), S, fleeing, 1.25, newLeadSolution())).toBeNull();
  });
});

describe('leading the dummy', () => {
  const path = { cx: 0, cz: -250, y: 60, radius: 80, direction: 1 as const };

  it('predict(t) is where the dummy actually flies', () => {
    const dragon = new Dragon(), dummy = new DummyFlyer(dragon, { ...path });
    const ahead = dummy.predict(0.5, v(0, 0, 0));
    for (let i = 0; i < 30; i++) dummy.update(1 / 60);
    expect(dummy.predict(0, v(0, 0, 0)).distanceTo(ahead)).toBeLessThan(1e-6);
  });

  it.each([0, 1, 2, 3, 4, 5])('a bolt fired along the lead hits the circling dummy (shot %i)', (shot) => {
    const scene = new THREE.Scene();
    const dragon = new Dragon(), dummy = new DummyFlyer(dragon, { ...path });
    for (let i = 0; i < shot * 40; i++) dummy.update(1 / 60); // different points round the circle
    const launcher = new BoltLauncher(scene);
    const head = new THREE.Object3D();
    head.position.set(30, 40, 0);
    scene.add(head);
    const carrier = v(0, 0, -60);
    const lead = solveLead(launcher.muzzlePosition(head, v(0, 0, 0)), carrier, launcher.muzzleSpeed, dummy.predict, launcher.lifetime, newLeadSolution());
    expect(lead).not.toBeNull();
    if (!lead) return;
    // Turn the head to the lead direction (its -Z), then solve again from the turned muzzle.
    head.lookAt(head.position.clone().sub(lead.direction));
    solveLead(launcher.muzzlePosition(head, v(0, 0, 0)), carrier, launcher.muzzleSpeed, dummy.predict, launcher.lifetime, lead);
    head.lookAt(head.position.clone().sub(lead.direction));
    let hits = 0;
    const real = dummy.hit.bind(dummy);
    dummy.hit = (d, p) => { hits++; real(d, p); };
    launcher.update(1 / 60, true, head, carrier, [], [dummy]);
    for (let i = 0; i < 90 && hits === 0; i++) {
      // The head moves with the shooter; the bolt carries that velocity.
      head.position.addScaledVector(carrier, 1 / 60);
      dummy.update(1 / 60);
      launcher.update(1 / 60, false, head, carrier, [], [dummy]);
    }
    expect(hits).toBe(1);
  });
});
