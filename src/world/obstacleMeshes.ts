import * as THREE from 'three';
import { BoxCollider, type Collider, PillarCollider } from './colliders';
import type { ObstacleLayout } from './obstacles';
import { mulberry32 } from './random';

const TAPER = 0.8; // pillar top radius / base radius: mesh and collider must agree
const ROCK = [0xc2734a, 0xa95f3b, 0xd08a5c, 0xb86a44];
const GATE_ROCK = 0x8a5236;

/** Meshes and matching colliders for an obstacle layout. */
export function createObstacles(layout: ObstacleLayout, seed: number): { root: THREE.Group; colliders: Collider[] } {
  const root = new THREE.Group();
  root.name = 'obstacles';
  const colliders: Collider[] = [];
  const random = mulberry32(seed + 200);

  // One shared low-poly column (7 sides, tapered, base at y = 0), scaled per pillar.
  const column = new THREE.CylinderGeometry(TAPER, 1, 1, 7);
  column.translate(0, 0.5, 0);
  const rock = ROCK.map((color) => new THREE.MeshLambertMaterial({ color, flatShading: true }));
  for (const p of layout.pillars) {
    const mesh = new THREE.Mesh(column, rock[Math.floor(random() * rock.length)]);
    mesh.position.set(p.x, p.baseY, p.z);
    mesh.scale.set(p.radius, p.height, p.radius);
    mesh.rotation.y = random() * Math.PI; // vary which facet faces you
    root.add(mesh);
    colliders.push(new PillarCollider(p.x, p.z, p.radius, p.height, TAPER, p.baseY));
  }

  // Boxes (gate posts and crossbars): one unit cube scaled per box. The collider takes the
  // unscaled transform plus half-sizes, since it doesn't support scale.
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const gateRock = new THREE.MeshLambertMaterial({ color: GATE_ROCK, flatShading: true });
  const transform = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const b of layout.boxes) {
    const mesh = new THREE.Mesh(cube, gateRock);
    mesh.position.set(b.x, b.y, b.z);
    mesh.rotation.y = b.yaw;
    mesh.scale.set(b.sizeX, b.sizeY, b.sizeZ);
    root.add(mesh);
    rotation.setFromAxisAngle(up, b.yaw);
    transform.compose(mesh.position, rotation, new THREE.Vector3(1, 1, 1));
    colliders.push(new BoxCollider(transform, new THREE.Vector3(b.sizeX / 2, b.sizeY / 2, b.sizeZ / 2)));
  }

  return { root, colliders };
}
