import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateCourse, sampleHeight } from '../src/world/course';
import { createTerrainMesh } from '../src/world/terrainMesh';

describe('createTerrainMesh', () => {
  const course = generateCourse(5);
  const mesh = createTerrainMesh(course.field, course.seed, 160);
  const position = mesh.geometry.getAttribute('position');
  const normal = mesh.geometry.getAttribute('normal');

  it('has two triangles per height-field cell', () => {
    expect(position.count).toBe(course.field.cellsX * course.field.cellsZ * 2 * 3);
  });

  it('every face points upward (correct winding, visible from above)', () => {
    let lowest = Infinity;
    for (let v = 0; v < normal.count; v += 3) lowest = Math.min(lowest, normal.getY(v));
    expect(lowest).toBeGreaterThan(0);
  });

  it('agrees with sampleHeight inside its triangles (what you see is what you hit)', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < position.count / 3; t += 997) {
      a.fromBufferAttribute(position, t * 3);
      b.fromBufferAttribute(position, t * 3 + 1);
      c.fromBufferAttribute(position, t * 3 + 2);
      const centroid = a.clone().add(b).add(c).divideScalar(3);
      expect(sampleHeight(course.field, centroid.x, centroid.z)).toBeCloseTo(centroid.y, 3);
    }
  });

  it('colors every vertex', () => {
    const color = mesh.geometry.getAttribute('color');
    let darkest = Infinity;
    for (let v = 0; v < color.count; v++) darkest = Math.min(darkest, color.getX(v) + color.getY(v) + color.getZ(v));
    expect(darkest).toBeGreaterThan(0.3);
  });
});
