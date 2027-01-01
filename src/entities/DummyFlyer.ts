import * as THREE from 'three';
import type { RamTarget } from '../combat/RamAttack';
import type { Collider } from '../world/colliders';
import type { Dragon } from './Dragon';

/** A level circle in the air: center (cx, cz), altitude y, radius; direction +1 or -1 picks which way round. */
export interface CirclePath {
  cx: number;
  cz: number;
  y: number;
  radius: number;
  direction: 1 | -1;
}

/** Felt gravity for the bank angle: higher = flatter turns. Game units, not real-world. */
const BANK_GRAVITY = 40;
const MAX_BANK = THREE.MathUtils.degToRad(60);

const euler = new THREE.Euler(0, 0, 0, 'YXZ'); // yaw, then bank about the body's own forward axis

/**
 * Where a dragon flying round `path` is at `angle` (radians round the circle), facing
 * along its direction of travel and banked into the turn as a flyer at `speed` would be.
 */
export function poseOnCircle(path: CirclePath, angle: number, speed: number, position: THREE.Vector3, quaternion: THREE.Quaternion): void {
  position.set(path.cx + Math.cos(angle) * path.radius, path.y, path.cz + Math.sin(angle) * path.radius);
  // Direction of travel: the circle's tangent, signed by which way round.
  const vx = -Math.sin(angle) * path.direction, vz = Math.cos(angle) * path.direction;
  const yaw = Math.atan2(-vx, -vz); // forward is -Z
  // Bank toward the center: tan(bank) = v² / (r·g). Positive z rotation lifts the right wing (banks left).
  const bank = Math.min(Math.atan((speed * speed) / (path.radius * BANK_GRAVITY)), MAX_BANK);
  const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
  const centerOnRight = (path.cx - position.x) * rightX + (path.cz - position.z) * rightZ > 0;
  euler.set(0, yaw, centerOnRight ? -bank : bank);
  quaternion.setFromEuler(euler);
}

/**
 * A circle near the start, ahead of it (up to ~60° off its heading), that a dragon can
 * fly round without touching anything: tries a few distances, directions, radii and
 * heights (above the highest ground under it) and takes the first clear one.
 * Null if none is (the caller can skip the dummy).
 */
export function findClearCircle(
  start: { x: number; z: number; dirX: number; dirZ: number },
  colliders: readonly Collider[],
  groundAt: (x: number, z: number) => number,
  ceiling: number,
): CirclePath | null {
  const probe = new THREE.Vector3(), normal = new THREE.Vector3();
  const CLEARANCE = 6; // sphere around the dragon, wings included (~6.2 wingspan)
  const heading = Math.atan2(start.dirZ, start.dirX);
  for (const ahead of [150, 260, 380])
    for (const turn of [0, 0.5, -0.5, 1, -1]) // radians off the spawn's heading: still in view
      for (const radius of [80, 100, 60]) {
        const dx = Math.cos(heading + turn), dz = Math.sin(heading + turn);
        const cx = start.x + dx * (ahead + radius), cz = start.z + dz * (ahead + radius);
        // Height above the highest ground under the circle.
        let highest = -Infinity;
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * 2 * Math.PI;
          highest = Math.max(highest, groundAt(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius));
        }
        for (const altitude of [40, 70, 100]) {
          const y = highest + altitude;
          if (y > ceiling - 15) continue;
          let clear = true;
          for (let k = 0; k < 48 && clear; k++) {
            const a = (k / 48) * 2 * Math.PI;
            probe.set(cx + Math.cos(a) * radius, y, cz + Math.sin(a) * radius);
            clear = colliders.every((c) => c.resolveSphere(probe, CLEARANCE, normal) <= 0);
          }
          if (clear) return { cx, cz, y, radius, direction: 1 };
        }
      }
  return null;
}

const FLASH_TIME = 0.15; // seconds of white glow after a hit
const KNOCK_DRAG = 5; // 1/s: how fast a knock's speed dies
const KNOCK_RETURN = 2.5; // 1/s: how fast it eases back onto its circle
const FALL_GRAVITY = 40;

/**
 * A target dragon flying round a circle at constant speed: no flight model, so its
 * path is predictable (good for learning to aim). Takes bolt hits; at 0 health it's
 * downed: it falls away, disappears on reaching the ground, and comes back on its
 * circle with full health after `respawnDelay`. Tunable live from the panel.
 */
export class DummyFlyer implements RamTarget {
  /** Units per second along the circle. */
  speed = 60;
  paused = false;
  maxHealth = 100;
  health = this.maxHealth;
  /** Seconds from being downed to coming back. */
  respawnDelay = 4;
  readonly path: CirclePath;
  /** The dragon's collision spheres in world space, kept current: what bolts test against. */
  readonly hitSpheres: { center: THREE.Vector3; radius: number }[];
  /** Rams connect this far past the body spheres: the wings (6.2 across). */
  readonly ramReach = 1.5;
  /** Knocked off its circle by this much, easing back (world units). */
  readonly knockOffset = new THREE.Vector3();
  private readonly knockVelocity = new THREE.Vector3();
  private angle = 0;
  private sinceHit = Infinity;
  /** Seconds since downed; null while flying. */
  private downedFor: number | null = null;
  private readonly fallVelocity = new THREE.Vector3();
  private readonly fallSpin = new THREE.Quaternion();
  private readonly dragon: Dragon;
  private readonly groundAt: (x: number, z: number) => number;

  constructor(dragon: Dragon, path: CirclePath, groundAt: (x: number, z: number) => number = () => -Infinity) {
    this.dragon = dragon;
    this.path = path;
    this.groundAt = groundAt;
    this.hitSpheres = dragon.collisionSpheres.map((s) => ({ center: new THREE.Vector3(), radius: s.radius }));
    this.place();
  }

  get hittable(): boolean {
    return this.downedFor === null;
  }

  /** Where the health bar goes: just above the dragon (null while gone). */
  get position(): THREE.Vector3 | null {
    return this.dragon.root.visible ? this.dragon.root.position : null;
  }

  /**
   * Where the middle of its body will be `t` seconds from now, if it keeps flying (for
   * leading shots). Exact on the circle, so the lead follows the curve.
   */
  readonly predict = (t: number, out: THREE.Vector3): THREE.Vector3 => {
    const angle = this.angle + (this.paused ? 0 : (this.path.direction * this.speed * t) / Math.max(this.path.radius, 1));
    poseOnCircle(this.path, angle, this.speed, out, predictQuat);
    return out.add(predictOffset.copy(BODY_MIDDLE).applyQuaternion(predictQuat)).add(this.knockOffset);
  };

  knock(velocity: THREE.Vector3): void {
    this.knockVelocity.add(velocity);
  }

  hit(damage: number, _point: THREE.Vector3): void {
    if (!this.hittable) return;
    this.health = Math.max(0, this.health - damage);
    this.sinceHit = 0;
    if (this.health === 0) this.down();
  }

  update(dt: number): void {
    this.sinceHit += dt;
    this.dragon.setFlash(this.sinceHit < FLASH_TIME ? 1 - this.sinceHit / FLASH_TIME : 0);
    // The circle keeps turning while down, so it comes back somewhere else round it.
    if (!this.paused) this.angle += (this.path.direction * this.speed * dt) / Math.max(this.path.radius, 1);
    // Knockback: shoved along, slowing fast, while drawn back to the circle (~1 s).
    this.knockOffset.addScaledVector(this.knockVelocity, dt);
    this.knockVelocity.multiplyScalar(Math.exp(-KNOCK_DRAG * dt));
    this.knockOffset.multiplyScalar(Math.exp(-KNOCK_RETURN * dt));
    if (this.downedFor === null) {
      this.place();
      return;
    }
    this.downedFor += dt;
    const root = this.dragon.root;
    if (root.visible) {
      this.fallVelocity.y -= FALL_GRAVITY * dt;
      root.position.addScaledVector(this.fallVelocity, dt);
      root.quaternion.multiply(this.fallSpin.setFromAxisAngle(FORWARD, 4 * dt)); // tumbling roll
      if (root.position.y < this.groundAt(root.position.x, root.position.z)) root.visible = false;
    }
    if (this.downedFor >= this.respawnDelay) {
      this.downedFor = null;
      this.health = this.maxHealth;
      root.visible = true;
      this.place();
    }
  }

  private down(): void {
    this.downedFor = 0;
    this.knockVelocity.set(0, 0, 0);
    this.knockOffset.set(0, 0, 0);
    // Keep its forward speed, nose dipping as it falls.
    this.fallVelocity.set(0, 0, -this.speed).applyQuaternion(this.dragon.root.quaternion);
  }

  private place(): void {
    const root = this.dragon.root;
    poseOnCircle(this.path, this.angle, this.speed, root.position, root.quaternion);
    root.position.add(this.knockOffset);
    root.updateMatrixWorld();
    this.dragon.collisionSpheres.forEach((s, i) => {
      this.hitSpheres[i].center.copy(s.offset).applyMatrix4(root.matrixWorld);
    });
  }
}

const FORWARD = new THREE.Vector3(0, 0, -1);
/** Middle of the hit spheres along the body (hips z 0.5 to head z -2.15), local frame. */
const BODY_MIDDLE = new THREE.Vector3(0, 0.1, -0.8);
const predictQuat = new THREE.Quaternion();
const predictOffset = new THREE.Vector3();
