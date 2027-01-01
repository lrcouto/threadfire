import * as THREE from 'three';
import type { Collider } from '../world/colliders';

interface Bolt {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  age: number;
}

interface Puff {
  mesh: THREE.Mesh;
  age: number;
  size: number;
}

/** Something bolts can hit: a set of world-space spheres, and what happens when hit. */
export interface BoltTarget {
  /** False while it can't be hit (downed, respawning). */
  readonly hittable: boolean;
  /** World-space spheres, kept current by the target. */
  readonly hitSpheres: readonly { center: THREE.Vector3; radius: number }[];
  hit(damage: number, point: THREE.Vector3): void;
}

/**
 * Where along the segment a→b a moving sphere of radius `r` first touches a sphere
 * (center c, radius R), as a fraction 0..1, or null if it doesn't. Swept, so a fast
 * bolt can't step over a target between frames.
 */
export function segmentHitsSphere(a: THREE.Vector3, b: THREE.Vector3, r: number, c: THREE.Vector3, R: number): number | null {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const fx = a.x - c.x, fy = a.y - c.y, fz = a.z - c.z;
  const reach = r + R;
  const cc = fx * fx + fy * fy + fz * fz - reach * reach;
  if (cc <= 0) return 0; // starts inside
  const aa = dx * dx + dy * dy + dz * dz;
  if (aa === 0) return null;
  const bb = 2 * (fx * dx + fy * dy + fz * dz);
  const disc = bb * bb - 4 * aa * cc;
  if (disc < 0) return null;
  const t = (-bb - Math.sqrt(disc)) / (2 * aa);
  return t >= 0 && t <= 1 ? t : null;
}

const BOLT_RADIUS = 0.4; // for collision
const PUFF_DURATION = 0.25;
const MUZZLE = new THREE.Vector3(0, -0.05, -1.0); // snout tip, in the head's local frame

/**
 * Breath weapon, bolt type: small glowing projectiles fired from the head along its
 * aim, one at a time with a `cooldown` between shots. Bolts vanish after `lifetime`,
 * or with a puff when they hit a target (dealing `damage`), an obstacle or the ground. Meshes are pooled: nothing is created or destroyed
 * while flying.
 */
export class BoltLauncher {
  /** Seconds after a shot before the next one (holding the button fires at this rate). */
  cooldown = 0.5;
  /** Health taken from a target per hit. */
  damage = 10;
  /** Launch speed relative to the dragon (units/s); the dragon's own velocity is added. */
  muzzleSpeed = 400;
  /** Seconds a bolt flies before disappearing. */
  lifetime = 1.25;

  private sinceShot = Infinity;
  private readonly scene: THREE.Scene;
  private readonly boltGeometry = new THREE.OctahedronGeometry(0.35).scale(1, 1, 3); // stretched diamond
  private readonly boltMaterial = new THREE.MeshBasicMaterial({ color: 0xffa040 }); // unlit: reads as glowing
  private readonly puffGeometry = new THREE.IcosahedronGeometry(1, 0);
  private readonly puffMaterial = new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true });
  private readonly active: Bolt[] = [];
  private readonly spareBolts: Bolt[] = [];
  private readonly puffs: Puff[] = [];
  private readonly sparePuffs: Puff[] = [];
  private readonly normal = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly previous = new THREE.Vector3();
  private readonly bend = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /** Seconds until the next bolt can be fired (0 = ready). */
  get cooldownLeft(): number {
    return Math.max(0, this.cooldown - this.sinceShot);
  }

  /**
   * @param wantFire fire button held
   * @param head the object bolts come out of, pointing along its local -Z
   * @param carrierVelocity velocity of the dragon, added to each bolt
   * @returns true if a bolt was fired this frame
   */
  update(
    dt: number,
    wantFire: boolean,
    head: THREE.Object3D,
    carrierVelocity: THREE.Vector3,
    colliders: readonly Collider[],
    targets: readonly BoltTarget[] = [],
    /** Fire along this (unit, world) instead of where the head points: aim assist. */
    fireDirection: THREE.Vector3 | null = null,
  ): boolean {
    this.sinceShot += dt;
    const fired = wantFire && this.sinceShot >= this.cooldown;
    if (fired) {
      this.launch(head, carrierVelocity, fireDirection);
      this.sinceShot = 0;
    }
    this.updateBolts(dt, colliders, targets);
    this.updatePuffs(dt);
    return fired;
  }

  /** Where bolts leave `head` (its snout tip), in world space. */
  muzzlePosition(head: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    head.updateWorldMatrix(true, false);
    return head.localToWorld(out.copy(MUZZLE));
  }

  /** Bolts in flight (read-only view, for tests and debugging). */
  get inFlight(): number {
    return this.active.length;
  }

  private launch(head: THREE.Object3D, carrierVelocity: THREE.Vector3, fireDirection: THREE.Vector3 | null): void {
    head.updateWorldMatrix(true, false); // the head was just re-aimed this frame
    const bolt = this.spareBolts.pop() ?? this.newBolt();
    head.localToWorld(bolt.mesh.position.copy(MUZZLE));
    head.getWorldQuaternion(bolt.mesh.quaternion);
    this.direction.set(0, 0, -1).applyQuaternion(bolt.mesh.quaternion);
    if (fireDirection) {
      // Turn the bolt (mesh included) from where the head points onto the given direction.
      bolt.mesh.quaternion.premultiply(this.bend.setFromUnitVectors(this.direction, fireDirection));
      this.direction.copy(fireDirection);
    }
    bolt.velocity.copy(this.direction).multiplyScalar(this.muzzleSpeed).add(carrierVelocity);
    bolt.age = 0;
    this.scene.add(bolt.mesh);
    this.active.push(bolt);
  }

  private updateBolts(dt: number, colliders: readonly Collider[], targets: readonly BoltTarget[]): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const bolt = this.active[i];
      bolt.age += dt;
      this.previous.copy(bolt.mesh.position);
      const p = bolt.mesh.position.addScaledVector(bolt.velocity, dt);

      // Targets first, along the whole step: the earliest sphere touched.
      let struck: BoltTarget | null = null, first = Infinity;
      for (const target of targets) {
        if (!target.hittable) continue;
        for (const s of target.hitSpheres) {
          const t = segmentHitsSphere(this.previous, p, BOLT_RADIUS, s.center, s.radius);
          if (t !== null && t < first) { first = t; struck = target; }
        }
      }
      if (struck) {
        p.lerpVectors(this.previous, p, first);
        struck.hit(this.damage, p);
      }

      let hit = struck !== null || p.y < 0;
      for (let c = 0; !hit && c < colliders.length; c++) {
        hit = colliders[c].resolveSphere(p, BOLT_RADIUS, this.normal) > 0;
      }

      if (hit || bolt.age > this.lifetime) {
        if (hit) this.spawnPuff(p);
        this.scene.remove(bolt.mesh);
        this.active.splice(i, 1);
        this.spareBolts.push(bolt);
      }
    }
  }

  /** An impact puff at `at`; `size` scales it (1 = a bolt's). */
  spawnPuff(at: THREE.Vector3, size = 1): void {
    const puff = this.sparePuffs.pop() ?? { mesh: new THREE.Mesh(this.puffGeometry, this.puffMaterial.clone()), age: 0, size };
    puff.mesh.position.copy(at);
    puff.age = 0;
    puff.size = size;
    this.scene.add(puff.mesh);
    this.puffs.push(puff);
  }

  private updatePuffs(dt: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const puff = this.puffs[i];
      puff.age += dt;
      const t = puff.age / PUFF_DURATION; // 0 → 1
      puff.mesh.scale.setScalar((0.5 + 3 * t) * puff.size);
      (puff.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      if (t >= 1) {
        this.scene.remove(puff.mesh);
        this.puffs.splice(i, 1);
        this.sparePuffs.push(puff);
      }
    }
  }

  private newBolt(): Bolt {
    return { mesh: new THREE.Mesh(this.boltGeometry, this.boltMaterial), velocity: new THREE.Vector3(), age: 0 };
  }
}
