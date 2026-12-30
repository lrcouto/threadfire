import * as THREE from 'three';
import type { HeightField } from './heightField';
import { mulberry32 } from './random';

/** Sandstone layers, bottom to top, repeating. */
const STRATA = [0xb5653a, 0xc97d4a, 0xa85a35, 0xd89a62, 0xb87048, 0x9c4f2f, 0xc4875a];
const STRATA_HEIGHT = 16; // world units per layer
const FLOOR_SAND = new THREE.Color(0xc9a06a);
const CLIFF_TOP = new THREE.Color(0x8f6f4c);

/**
 * Builds visible terrain from a height field: two triangles per cell, flat
 * shaded, one color per triangle so every facet reads crisply (PS1/N64 look).
 * Flat faces are ground sand, or cliff-top dust above `topHeight`; slopes get
 * sandstone strata.
 *
 * Each cell is split along its (i, j)–(i+1, j+1) diagonal, the same split as
 * `sampleHeight` and `HeightFieldCollider`, so what you see is what you hit.
 */
export function createTerrainMesh(field: HeightField, seed: number, topHeight: number): THREE.Mesh {
  const { cellsX, cellsZ, cellSize, originX, originZ, heights } = field;
  const row = cellsX + 1;
  const triangles = cellsX * cellsZ * 2;
  const positions = new Float32Array(triangles * 9);
  const colors = new Float32Array(triangles * 9);
  const random = mulberry32(seed + 3);

  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const color = new THREE.Color();
  let t = 0;

  const vertex = (out: THREE.Vector3, i: number, j: number) =>
    out.set(originX + i * cellSize, heights[j * row + i], originZ + j * cellSize);

  const addTriangle = () => {
    positions.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], t * 9);
    // Steepness from the face normal: 1 = flat ground, 0 = vertical wall.
    const flatness = ab.subVectors(b, a).cross(ac.subVectors(c, a)).normalize().y;
    const height = (a.y + b.y + c.y) / 3;
    if (flatness > 0.9) {
      color.copy(height < topHeight ? FLOOR_SAND : CLIFF_TOP);
    } else {
      strataColor(height, a.x, a.z, color);
    }
    color.multiplyScalar(0.92 + random() * 0.16); // per-facet grit
    for (let v = 0; v < 3; v++) colors.set([color.r, color.g, color.b], t * 9 + v * 3);
    t++;
  };

  for (let j = 0; j < cellsZ; j++) {
    for (let i = 0; i < cellsX; i++) {
      // Counter-clockwise seen from above, so faces point up.
      vertex(a, i, j); vertex(b, i, j + 1); vertex(c, i + 1, j + 1); addTriangle();
      vertex(a, i, j); vertex(b, i + 1, j + 1); vertex(c, i + 1, j); addTriangle();
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals(); // unshared vertices → face normals
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'terrain';
  return mesh;
}

/** Sandstone layer color at a height, shared by terrain and rocks so they read as the same stone. */
export function strataColor(height: number, x: number, z: number, out: THREE.Color): THREE.Color {
  // Layers tilt and wobble a little so they don't look ruled on.
  const wobble = 4 * Math.sin(x * 0.011) + 3 * Math.sin(z * 0.017);
  const layer = Math.floor((height + wobble) / STRATA_HEIGHT);
  return out.setHex(STRATA[((layer % STRATA.length) + STRATA.length) % STRATA.length]);
}
