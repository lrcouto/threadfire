import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Dragon } from '../src/entities/Dragon';
import { HeadAim } from '../src/entities/HeadAim';
import { deg } from './helpers';

function aim(target: THREE.Vector3, bodyRoll = 0) {
  const d = new Dragon();
  const h = new HeadAim();
  d.root.rotation.set(0, 0, bodyRoll, 'YXZ');
  for (let i = 0; i < 120; i++) { d.root.updateMatrixWorld(true); h.update(1 / 60, target, d); }
  d.root.updateMatrixWorld(true);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(d.head.getWorldQuaternion(new THREE.Quaternion()));
  const want = target.clone().sub(d.head.getWorldPosition(new THREE.Vector3())).normalize();
  return { h, error: deg(fwd.angleTo(want)) };
}

describe('HeadAim', () => {
  it.each([
    ['straight ahead', new THREE.Vector3(0, 0, -150)],
    ['left 45°', new THREE.Vector3(-100, 0, -100)],
    ['up 30°', new THREE.Vector3(0, 86, -150)],
    ['right and up', new THREE.Vector3(100, 51, -100)],
  ])('points the head at an in-reach target: %s', (_label, target) => {
    const { h, error } = aim(target);
    expect(h.inReach).toBe(true);
    expect(error).toBeLessThan(1);
  });

  it('works with the body rolled 90°', () => {
    expect(aim(new THREE.Vector3(0, 86, -150), -Math.PI / 2).error).toBeLessThan(1);
  });

  it('clamps at the neck limit for a target behind', () => {
    const { h } = aim(new THREE.Vector3(0, 0, 150));
    expect(h.inReach).toBe(false);
    expect(Math.abs(deg(h.yaw))).toBeCloseTo(deg(h.maxYaw), 0);
  });
});
