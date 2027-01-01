import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AimAssist } from '../src/combat/AimAssist';
import { BoltLauncher } from '../src/combat/BoltLauncher';
import { newLeadSolution, solveLead } from '../src/combat/lead';
import { Dragon } from '../src/entities/Dragon';
import { DummyFlyer } from '../src/entities/DummyFlyer';

const deg = THREE.MathUtils.degToRad;
const origin = new THREE.Vector3();
/** A target at 300 along -Z, turned `angle` off to the side. */
const targetAt = (angle: number) => new THREE.Vector3(Math.sin(angle) * 300, 0, -Math.cos(angle) * 300);
const ahead = new THREE.Vector3(0, 0, -1);

describe('AimAssist', () => {
  it('magnet cone: small for the mouse, larger on a pad', () => {
    const assist = new AimAssist();
    assist.update(origin, ahead, targetAt(deg(1.5)), false);
    expect(assist.onTarget).toBe(true);
    assist.update(origin, ahead, targetAt(deg(3.5)), false);
    expect(assist.onTarget).toBe(false);
    assist.update(origin, ahead, targetAt(deg(3.5)), true);
    expect(assist.onTarget).toBe(true);
    assist.update(origin, ahead, targetAt(deg(6)), true);
    expect(assist.onTarget).toBe(false);
  });

  it('sticky aim: slowest on the target, back to full speed at the cone edge; stronger on a pad', () => {
    const assist = new AimAssist();
    const scale = (angle: number, pad: boolean) => {
      assist.update(origin, ahead, targetAt(angle), pad);
      return assist.lookScale;
    };
    expect(scale(0, true)).toBeCloseTo(assist.params.slowPad, 6);
    expect(scale(0, false)).toBeCloseTo(assist.params.slowMouse, 6);
    expect(scale(0, true)).toBeLessThan(scale(0, false));
    expect(scale(deg(4), true)).toBeGreaterThan(scale(deg(1), true));
    expect(scale(deg(12), true)).toBe(1);
    expect(scale(deg(6), false)).toBe(1);
  });

  it('does nothing when off or without a target', () => {
    const assist = new AimAssist();
    assist.update(origin, ahead, null, true);
    expect([assist.onTarget, assist.lookScale]).toEqual([false, 1]);
    assist.params.enabled = false;
    assist.update(origin, ahead, targetAt(0), true);
    expect([assist.onTarget, assist.lookScale]).toEqual([false, 1]);
  });
});

describe('aiming at the dragon itself', () => {
  const path = { cx: 0, cz: -250, y: 40, radius: 80, direction: 1 as const };

  /** Fire once with the head pointing straight at the dummy (no lead), with or without assist. */
  const shoot = (assisted: boolean, start: number) => {
    const scene = new THREE.Scene();
    const dummy = new DummyFlyer(new Dragon(), { ...path });
    for (let i = 0; i < start; i++) dummy.update(1 / 60);
    const launcher = new BoltLauncher(scene);
    const head = new THREE.Object3D();
    head.position.set(0, 40, 0);
    scene.add(head);
    const carrier = new THREE.Vector3(0, 0, -60);
    head.lookAt(head.position.clone().multiplyScalar(2).sub(dummy.predict(0, new THREE.Vector3()))); // -Z at the dummy
    head.updateMatrixWorld();
    let fire: THREE.Vector3 | null = null;
    if (assisted) {
      const lead = solveLead(launcher.muzzlePosition(head, new THREE.Vector3()), carrier, launcher.muzzleSpeed, dummy.predict, launcher.lifetime, newLeadSolution());
      const forward = head.getWorldDirection(new THREE.Vector3()).negate();
      expect(lead).not.toBeNull();
      expect(lead?.direction.angleTo(forward)).toBeLessThan(deg(15)); // within the bend limit
      fire = lead?.direction ?? null;
    }
    let hits = 0;
    const real = dummy.hit.bind(dummy);
    dummy.hit = (d, p) => { hits++; real(d, p); };
    launcher.update(1 / 60, true, head, carrier, [], [dummy], fire);
    for (let i = 0; i < 90 && hits === 0; i++) {
      head.position.addScaledVector(carrier, 1 / 60);
      dummy.update(1 / 60);
      launcher.update(1 / 60, false, head, carrier, [], [dummy]);
    }
    return hits;
  };

  it.each([0, 50, 100, 150, 200])('misses without assist, hits with it (start %i)', (start) => {
    expect(shoot(false, start)).toBe(0);
    expect(shoot(true, start)).toBe(1);
  });

  it('the bolt mesh turns with the bent direction', () => {
    const scene = new THREE.Scene(), launcher = new BoltLauncher(scene), head = new THREE.Object3D();
    scene.add(head);
    const dir = new THREE.Vector3(0.2, 0.1, -1).normalize();
    launcher.update(1 / 60, true, head, new THREE.Vector3(), [], [], dir);
    const bolt = scene.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh;
    expect(new THREE.Vector3(0, 0, -1).applyQuaternion(bolt.quaternion).angleTo(dir)).toBeLessThan(1e-6);
  });
});
