import * as THREE from 'three';
import type { FlightModel } from '../flight/FlightModel';
import { type BoltTarget, segmentHitsSphere } from './BoltLauncher';
import { newLeadSolution, type Predictor, solveLead } from './lead';

/** Something a ram can hit: a bolt target that can also be shoved, and says where it's going. */
export interface RamTarget extends BoltTarget {
  /** Where the target's middle will be `t` seconds from now. */
  readonly predict: Predictor;
  /** How far past its hit spheres a ram still connects (wings). */
  readonly ramReach: number;
  /** Shove it: a velocity (world units/s) it is knocked along, easing off. */
  knock(velocity: THREE.Vector3): void;
}

export interface RamHit {
  target: RamTarget;
  point: THREE.Vector3;
}

/** The horns' hit zone, in the rammer's body frame: just ahead of the head. */
const HORNS = new THREE.Vector3(0, 0.35, -2.6);

/**
 * Horn ramming: during a dash (and `linger` seconds after its hold), the horns hit the first target they touch (swept, as
 * the dash covers ~2.3 units a frame), once per dash. The hit deals `damage`, knocks
 * the target along the rammer's path, and ends the dash with some speed lost. A mild
 * assist steers the dash toward a target that is nearly straight ahead.
 */
export class RamAttack {
  damage = 35;
  /** Radius of the horns' hit zone. */
  hornRadius = 1.25;
  /** Speed the target is knocked away at (units/s). */
  knockback = 25;
  /** Share of the rammer's speed lost on impact. */
  impactSpeedLoss = 0.4;
  /** Seconds the horns stay dangerous after the dash's hold ends, while the speed eases off. */
  linger = 0.2;
  assist = true;
  /** Targets within this angle of the heading (radians) get steered toward. */
  assistCone = THREE.MathUtils.degToRad(15);
  /** Most the assist turns the body (radians/s): mild, about 17° over a dash. */
  assistRate = 1;

  private hitThisDash = false;
  /** Seconds left in the hit window; 0 = closed. */
  private windowLeft = 0;
  private hasPrevious = false;
  private readonly horns = new THREE.Vector3();
  private readonly previous = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly lead = newLeadSolution();
  private readonly still = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();

  /** Call on the frame a dash starts, with the dash's hold time: the new dash may hit again. */
  startDash(holdTime: number): void {
    this.hitThisDash = false;
    this.windowLeft = holdTime + this.linger;
  }

  /** True while a ram can still connect. */
  get active(): boolean {
    return this.windowLeft > 0 && !this.hitThisDash;
  }

  /**
   * Ram assist. Call before `flight.update` while dashing: turns the body (and its
   * velocity) a little toward where the nearest target ahead will be met.
   */
  steer(dt: number, body: THREE.Object3D, flight: FlightModel, targets: readonly RamTarget[]): void {
    if (!this.assist || !this.active) return;
    this.forward.set(0, 0, -1).applyQuaternion(body.quaternion);
    this.hornsAt(body);
    let best: THREE.Vector3 | null = null, bestAngle = this.assistCone;
    for (const target of targets) {
      if (!target.hittable) continue;
      const lead = solveLead(this.horns, this.still, Math.max(flight.speed, 1), target.predict, 1.5, this.lead);
      if (!lead) continue;
      const angle = this.forward.angleTo(lead.direction);
      if (angle <= bestAngle) { bestAngle = angle; best = this.axis.copy(lead.direction); }
    }
    if (!best || bestAngle < 1e-4) return;
    const step = Math.min(bestAngle, this.assistRate * dt);
    this.turn.setFromAxisAngle(this.normal.crossVectors(this.forward, best).normalize(), step);
    body.quaternion.premultiply(this.turn);
    flight.velocity.applyQuaternion(this.turn);
  }

  /**
   * Call after `flight.update`, before body collisions. Returns the hit, if the horns
   * struck a target this frame.
   */
  update(dt: number, body: THREE.Object3D, flight: FlightModel, targets: readonly RamTarget[]): RamHit | null {
    this.hornsAt(body);
    let hit: RamHit | null = null;
    if (this.active && this.hasPrevious) {
      let first = Infinity, struck: RamTarget | null = null, center: THREE.Vector3 | null = null;
      for (const target of targets) {
        if (!target.hittable) continue;
        for (const s of target.hitSpheres) {
          const t = segmentHitsSphere(this.previous, this.horns, this.hornRadius, s.center, s.radius + target.ramReach);
          if (t !== null && t < first) { first = t; struck = target; center = s.center; }
        }
      }
      if (struck && center) {
        this.hitThisDash = true;
        const point = new THREE.Vector3().lerpVectors(this.previous, this.horns, first).lerp(center, 0.5);
        struck.hit(this.damage, point);
        this.normal.copy(flight.velocity).normalize();
        struck.knock(this.normal.multiplyScalar(this.knockback));
        flight.impact(this.impactSpeedLoss);
        hit = { target: struck, point };
      }
    }
    this.previous.copy(this.horns);
    this.hasPrevious = true;
    this.windowLeft = Math.max(0, this.windowLeft - dt);
    return hit;
  }

  /** Close the window (the dash hit rock). */
  cancel(): void {
    this.windowLeft = 0;
  }

  private hornsAt(body: THREE.Object3D): THREE.Vector3 {
    return this.horns.copy(HORNS).applyQuaternion(body.quaternion).add(body.position);
  }
}
