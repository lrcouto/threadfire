import * as THREE from 'three';
import type { Dragon } from './Dragon';

/**
 * Turns a dragon's head toward a world-space target point, within neck limits.
 * The body is not affected: the player (or later the AI) steers it separately.
 */
export class HeadAim {
  /** Max head turn left/right from straight ahead, radians. */
  maxYaw = THREE.MathUtils.degToRad(110);
  /** Max head turn up/down, radians. */
  maxPitch = THREE.MathUtils.degToRad(75);
  /** How fast the head catches up with the target angles (1/s). */
  response = 12;

  /** Current head angles relative to the body (yaw + = left, pitch + = up). */
  yaw = 0;
  pitch = 0;
  /** False when the target is outside the neck's reach and the head is pinned at a limit. */
  inReach = true;

  private readonly toTarget = new THREE.Vector3();
  private readonly headPos = new THREE.Vector3();
  private readonly bodyInverse = new THREE.Quaternion();

  update(dt: number, target: THREE.Vector3, dragon: Dragon): void {
    // Direction from the head to the target, expressed in the body's own frame.
    dragon.head.getWorldPosition(this.headPos);
    this.bodyInverse.copy(dragon.root.quaternion).invert();
    this.toTarget.subVectors(target, this.headPos).normalize().applyQuaternion(this.bodyInverse);

    // Body frame: forward -Z, so yaw = atan2(-x, -z) (+ = left), pitch = asin(y) (+ = up).
    const wantYaw = Math.atan2(-this.toTarget.x, -this.toTarget.z);
    const wantPitch = Math.asin(THREE.MathUtils.clamp(this.toTarget.y, -1, 1));

    const yaw = THREE.MathUtils.clamp(wantYaw, -this.maxYaw, this.maxYaw);
    const pitch = THREE.MathUtils.clamp(wantPitch, -this.maxPitch, this.maxPitch);
    this.inReach = yaw === wantYaw && pitch === wantPitch;

    const k = 1 - Math.exp(-this.response * dt);
    this.yaw += (yaw - this.yaw) * k;
    this.pitch += (pitch - this.pitch) * k;
    dragon.setHeadAngles(this.yaw, this.pitch);
  }
}
