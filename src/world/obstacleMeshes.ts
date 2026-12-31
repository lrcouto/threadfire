import * as THREE from 'three';
import { ArchCollider, BoxCollider, type Collider, RockCollider } from './colliders';
import type { ArchPart, ObstacleLayout, RockPart } from './obstacles';
import { mulberry32 } from './random';
import { strataColor } from './terrainMesh';

const GATE_ROCK = 0x8a5236;

/**
 * Meshes and matching colliders for an obstacle layout. All rocks go into one
 * merged mesh (one draw call), colored with the same sandstone strata as the
 * terrain. Colliders: one per rock (following its profile), one per arch, then one
 * per box.
 */
export function createObstacles(layout: ObstacleLayout): { root: THREE.Group; colliders: Collider[] } {
  const root = new THREE.Group();
  root.name = 'obstacles';
  const colliders: Collider[] = [];

  const positions: number[] = [];
  const colors: number[] = [];
  for (const rock of layout.rocks) {
    addRockGeometry(rock, positions, colors);
    colliders.push(new RockCollider(rock.x, rock.z, rock.baseY, rock.height, rock.profile.map((m) => m * rock.radius)));
  }
  for (const arch of layout.arches) {
    addArchGeometry(arch, positions, colors);
    colliders.push(new ArchCollider(arch.points, arch.radii));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals(); // unshared vertices → face normals
  const rocks = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  rocks.name = 'rocks';
  root.add(rocks);

  // Boxes (gate crossbars): one unit cube scaled per box. The collider takes the
  // unscaled transform plus half-sizes, since it doesn't support scale.
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const gateRock = new THREE.MeshLambertMaterial({ color: GATE_ROCK, flatShading: true });
  const transform = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  for (const b of layout.boxes) {
    const mesh = new THREE.Mesh(cube, gateRock);
    mesh.position.set(b.x, b.y, b.z);
    mesh.rotation.y = b.yaw;
    mesh.scale.set(b.sizeX, b.sizeY, b.sizeZ);
    root.add(mesh);
    rotation.setFromAxisAngle(up, b.yaw);
    transform.compose(mesh.position, rotation, one);
    colliders.push(new BoxCollider(transform, new THREE.Vector3(b.sizeX / 2, b.sizeY / 2, b.sizeZ / 2)));
  }

  return { root, colliders };
}

/**
 * One eroded rock: rings of vertices up the profile, each vertex pushed in or out a
 * little and the rings twisting slightly, so facets look chipped rather than turned
 * on a lathe. Flat top cap; no bottom (it's sunk into the ground).
 */
function addRockGeometry(rock: RockPart, positions: number[], colors: number[]): void {
  const random = mulberry32(rock.seed);
  const sides = 7 + Math.floor(random() * 3); // 7–9
  const twist = (random() - 0.5) * 0.8; // radians over the full height
  const rings = rock.profile.length;
  const ring: THREE.Vector3[][] = [];
  for (let k = 0; k < rings; k++) {
    const t = k / (rings - 1);
    const y = rock.baseY + t * rock.height;
    const r = rock.profile[k] * rock.radius;
    const spin = twist * t + random() * 0.15;
    const row: THREE.Vector3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * 2 * Math.PI + spin;
      const jag = 0.9 + random() * 0.14; // chipped: mostly a little inside the collider's round profile
      row.push(new THREE.Vector3(rock.x + Math.cos(a) * r * jag, y, rock.z + Math.sin(a) * r * jag));
    }
    ring.push(row);
  }

  const triangle = rockTriangle(positions, colors, random);
  // Sides: counter-clockwise seen from outside.
  for (let k = 0; k < rings - 1; k++) {
    for (let i = 0; i < sides; i++) {
      const a = ring[k][i], b = ring[k][(i + 1) % sides], c = ring[k + 1][(i + 1) % sides], d = ring[k + 1][i];
      triangle(a, c, b);
      triangle(a, d, c);
    }
  }
  // Top: a fan around the center, facing up.
  const top = ring[rings - 1];
  const center = new THREE.Vector3(rock.x, rock.baseY + rock.height, rock.z);
  for (let i = 0; i < sides; i++) triangle(center, top[(i + 1) % sides], top[i]);
}

/** Adds one strata-colored triangle (with a little per-face grit) to the merged rock mesh. */
function rockTriangle(positions: number[], colors: number[], random: () => number) {
  const color = new THREE.Color();
  return (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    strataColor((a.y + b.y + c.y) / 3, a.x, a.z, color).multiplyScalar(0.88 + random() * 0.18);
    for (let v = 0; v < 3; v++) colors.push(color.r, color.g, color.b);
  };
}

/**
 * One arch: a ring of chipped vertices around each center-line point, square to the
 * line, joined into a band; both ends capped (they're sunk into ground or rock).
 * Rings are oriented by the arch's plane (its normal is roughly square to the line
 * everywhere), so they don't flip or spin along the curve.
 */
function addArchGeometry(arch: ArchPart, positions: number[], colors: number[]): void {
  const random = mulberry32(arch.seed);
  const sides = 7 + Math.floor(random() * 3); // 7–9
  const { points, radii } = arch;
  const n = points.length;
  const p = points.map((q) => new THREE.Vector3(q.x, q.y, q.z));
  const across = new THREE.Vector3().subVectors(p[n - 1], p[0]).setY(0);
  const planeNormal = new THREE.Vector3().crossVectors(across, new THREE.Vector3(0, 1, 0)).normalize();
  const tangent = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();

  const ring: THREE.Vector3[][] = [];
  for (let k = 0; k < n; k++) {
    tangent.subVectors(p[Math.min(k + 1, n - 1)], p[Math.max(k - 1, 0)]).normalize();
    u.copy(planeNormal).addScaledVector(tangent, -planeNormal.dot(tangent)).normalize();
    v.crossVectors(tangent, u); // u → v turns right-handed about the tangent
    const spin = random() * 0.15;
    const row: THREE.Vector3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * 2 * Math.PI + spin;
      const r = radii[k] * (0.9 + random() * 0.14); // chipped: mostly a little inside the collider
      row.push(p[k].clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r));
    }
    ring.push(row);
  }

  const triangle = rockTriangle(positions, colors, random);
  // Band: counter-clockwise seen from outside.
  for (let k = 0; k < n - 1; k++) {
    for (let i = 0; i < sides; i++) {
      const a = ring[k][i], b = ring[k][(i + 1) % sides], c = ring[k + 1][(i + 1) % sides], d = ring[k + 1][i];
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
  // End caps, facing back along the line at the start and forward at the end.
  for (let i = 0; i < sides; i++) {
    triangle(p[0], ring[0][(i + 1) % sides], ring[0][i]);
    triangle(p[n - 1], ring[n - 1][i], ring[n - 1][(i + 1) % sides]);
  }
}
