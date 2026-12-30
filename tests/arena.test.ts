import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createTestArena } from '../src/world/testArena';

const pillarPositions = (root: THREE.Object3D) =>
  root.children
    .filter((c): c is THREE.Mesh => c instanceof THREE.Mesh && c.geometry.type === 'CylinderGeometry')
    .map((m) => [m.position.x, m.position.z]);

describe('test arena', () => {
  it('is the same every time (seeded)', () => {
    expect(pillarPositions(createTestArena().root)).toEqual(pillarPositions(createTestArena().root));
  });

  it('keeps the spawn area clear', () => {
    const near = pillarPositions(createTestArena().root).filter(([x, z]) => Math.hypot(x, z) < 60);
    expect(near).toEqual([]);
  });
});
