import * as THREE from 'three';

const deg = THREE.MathUtils.degToRad;

export interface AimAssistParams {
  enabled: boolean;
  /**
   * Magnet cone (radians, from the camera): with the reticle this close to a target,
   * a bolt fired goes along the lead to hit it, so you aim at the dragon itself.
   */
  magnetMouse: number;
  magnetPad: number;
  /** Sticky cone (radians): inside it, looking around slows down so the aim stays on. */
  stickyMouse: number;
  stickyPad: number;
  /** Look speed at the target's center (1 = no slowdown), easing back to 1 at the cone's edge. */
  slowMouse: number;
  slowPad: number;
  /** Most a bolt is bent away from where the head points, toward the lead (radians). */
  maxBend: number;
}

export const DEFAULT_AIM_ASSIST: AimAssistParams = {
  enabled: true,
  magnetMouse: deg(2),
  magnetPad: deg(5),
  stickyMouse: deg(4),
  stickyPad: deg(9),
  slowMouse: 0.75,
  slowPad: 0.4,
  maxBend: deg(15),
};

const toTarget = new THREE.Vector3();

/**
 * Aim assistance, without any on-screen lead: how far the reticle is off the target,
 * whether it's close enough for shots to be magnetized onto it, and how much to slow
 * looking around (sticky aim). Stronger on a gamepad than with the mouse.
 */
export class AimAssist {
  readonly params: AimAssistParams = { ...DEFAULT_AIM_ASSIST };
  /** Angle between the line of sight and the target (radians); Infinity with no target. */
  offAngle = Infinity;
  /** Reticle inside the magnet cone. */
  onTarget = false;
  /** Multiplier for look speed (mouse and stick), 0..1. */
  lookScale = 1;

  update(cameraPosition: THREE.Vector3, aimDirection: THREE.Vector3, target: THREE.Vector3 | null, usingPad: boolean): void {
    const p = this.params;
    if (!target || !p.enabled) {
      this.offAngle = target ? angleTo(cameraPosition, aimDirection, target) : Infinity;
      this.onTarget = false;
      this.lookScale = 1;
      return;
    }
    this.offAngle = angleTo(cameraPosition, aimDirection, target);
    this.onTarget = this.offAngle <= (usingPad ? p.magnetPad : p.magnetMouse);
    const sticky = usingPad ? p.stickyPad : p.stickyMouse;
    const slow = usingPad ? p.slowPad : p.slowMouse;
    const t = THREE.MathUtils.smoothstep(this.offAngle, 0, sticky); // 0 at the center, 1 at the edge
    this.lookScale = slow + (1 - slow) * t;
  }
}

function angleTo(from: THREE.Vector3, direction: THREE.Vector3, target: THREE.Vector3): number {
  return direction.angleTo(toTarget.subVectors(target, from));
}
