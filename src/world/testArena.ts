import * as THREE from 'three';
import { BoxCollider, PillarCollider, type Collider } from './colliders';

/**
 * Flight test area: ground, scattered pillars and a ring of gates to thread.
 * The layout comes from a seeded random generator, so it's the same on every load.
 * Every obstacle also gets a collider, matching its visible shape.
 */

const ARENA_HALF_SIZE = 600; // pillars spread over 1200 × 1200 units
const PILLAR_COUNT = 120;
const SPAWN_CLEAR_RADIUS = 60; // keep the area around the spawn point (origin) empty
const GATE_COUNT = 8;
const GATE_RING_RADIUS = 350;
const GATE_CLEAR_RADIUS = 45; // keep random pillars out of the gates
const SEED = 1234;

export interface Arena {
  root: THREE.Group;
  colliders: Collider[];
}

export function createTestArena(): Arena {
  const arena = new THREE.Group();
  const colliders: Collider[] = [];
  const random = mulberry32(SEED);

  // Ground: a dark plane just under the grid lines (slightly lower so they don't flicker).
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000),
    new THREE.MeshStandardMaterial({ color: 0x3a2a20 }),
  );
  ground.rotation.x = -Math.PI / 2; // PlaneGeometry is vertical (XY) by default
  ground.position.y = -0.05;
  arena.add(ground);

  // One shared low-poly column (7 sides, slightly tapered, base at y = 0), scaled per pillar.
  const column = new THREE.CylinderGeometry(0.8, 1, 1, 7);
  column.translate(0, 0.5, 0);
  const rock = [0xc2734a, 0xa95f3b, 0xd08a5c].map(
    (color) => new THREE.MeshStandardMaterial({ color, flatShading: true }),
  );

  const gates: THREE.Vector3[] = [];
  for (let i = 0; i < GATE_COUNT; i++) {
    const angle = (i / GATE_COUNT) * Math.PI * 2;
    const gate = createGate(column, rock[0], 30, 60);
    gate.position.set(Math.cos(angle) * GATE_RING_RADIUS, 0, Math.sin(angle) * GATE_RING_RADIUS);
    gate.rotation.y = -angle; // posts along the radius, so the opening faces along the ring
    arena.add(gate);
    gates.push(gate.position);
    colliders.push(...gateColliders(gate));
  }

  let placed = 0;
  while (placed < PILLAR_COUNT) {
    const x = (random() * 2 - 1) * ARENA_HALF_SIZE;
    const z = (random() * 2 - 1) * ARENA_HALF_SIZE;
    if (Math.hypot(x, z) < SPAWN_CLEAR_RADIUS) continue;
    if (gates.some((g) => Math.hypot(x - g.x, z - g.z) < GATE_CLEAR_RADIUS)) continue;

    const radius = 3 + random() * 9;
    const height = 30 + random() ** 2 * 170; // mostly medium, a few tall ones
    const pillar = new THREE.Mesh(column, rock[Math.floor(random() * rock.length)]);
    pillar.position.set(x, 0, z);
    pillar.scale.set(radius, height, radius);
    pillar.rotation.y = random() * Math.PI; // vary which facet faces you
    arena.add(pillar);
    colliders.push(new PillarCollider(x, z, radius, height));
    placed++;
  }

  return { root: arena, colliders };
}

/** Colliders for a gate's two posts and crossbar, from their world transforms. */
function gateColliders(gate: THREE.Group): Collider[] {
  gate.updateMatrixWorld(true);
  const [left, right, bar] = gate.children as THREE.Mesh[];
  const colliders: Collider[] = [];
  for (const post of [left, right]) {
    const p = post.getWorldPosition(new THREE.Vector3());
    colliders.push(new PillarCollider(p.x, p.z, post.scale.x, post.scale.y));
  }
  const size = (bar.geometry as THREE.BoxGeometry).parameters;
  colliders.push(new BoxCollider(bar.matrixWorld, new THREE.Vector3(size.width / 2, size.height / 2, size.depth / 2)));
  return colliders;
}

/** Two posts and a crossbar; the opening is `width` wide and faces local ±Z. */
function createGate(column: THREE.BufferGeometry, material: THREE.Material, width: number, height: number): THREE.Group {
  const gate = new THREE.Group();
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(column, material);
    post.position.x = side * (width / 2 + 3);
    post.scale.set(3, height, 3);
    gate.add(post);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(width + 12, 5, 6), material);
  bar.position.y = height + 2.5;
  gate.add(bar);
  return gate;
}

/** Tiny seeded random generator (mulberry32): same seed, same sequence. Returns 0..1. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
