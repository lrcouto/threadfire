import * as THREE from 'three';

/** Where a moving target will be `t` seconds from now (world space), written into `out`. */
export type Predictor = (t: number, out: THREE.Vector3) => THREE.Vector3;

export interface LeadSolution {
  /** Seconds a bolt fired now takes to reach the target. */
  time: number;
  /** Unit direction to fire in (relative to the shooter: the carrier velocity is added on top). */
  direction: THREE.Vector3;
  /** Where the target will be when the bolt arrives. */
  intercept: THREE.Vector3;
}

const toward = new THREE.Vector3();

/**
 * Lead for a bolt launched from `muzzle` at `muzzleSpeed` along some direction, with
 * the shooter's velocity added (as `BoltLauncher` does), at a target that moves as
 * `predict` says (curving paths included). Solves |predict(t) − muzzle − carrier·t| =
 * muzzleSpeed·t by fixed-point iteration: converges fast while the target is much
 * slower than the bolt. Null if it can't be reached within `maxTime`.
 */
export function solveLead(
  muzzle: THREE.Vector3,
  carrierVelocity: THREE.Vector3,
  muzzleSpeed: number,
  predict: Predictor,
  maxTime: number,
  out: LeadSolution,
): LeadSolution | null {
  let t = predict(0, out.intercept).distanceTo(muzzle) / muzzleSpeed;
  for (let i = 0; i < 8; i++) {
    predict(t, out.intercept);
    toward.copy(out.intercept).sub(muzzle).addScaledVector(carrierVelocity, -t);
    const next = toward.length() / muzzleSpeed;
    if (Math.abs(next - t) < 1e-5) {
      t = next;
      break;
    }
    t = next;
  }
  if (!(t <= maxTime)) return null; // also catches NaN
  predict(t, out.intercept);
  toward.copy(out.intercept).sub(muzzle).addScaledVector(carrierVelocity, -t);
  out.direction.copy(toward).normalize();
  // Diverged: the residual is still large (target as fast as the bolt, flying away).
  if (Math.abs(toward.length() - muzzleSpeed * t) > 0.5) return null;
  out.time = t;
  return out;
}

/**
 * How close a bolt fired now along `fireDirection` passes to the target's intercept
 * point, at the intercept time: small = it hits.
 */
export function leadMiss(muzzle: THREE.Vector3, carrierVelocity: THREE.Vector3, muzzleSpeed: number, fireDirection: THREE.Vector3, lead: LeadSolution): number {
  toward.copy(muzzle).addScaledVector(fireDirection, muzzleSpeed * lead.time).addScaledVector(carrierVelocity, lead.time);
  return toward.distanceTo(lead.intercept);
}

export const newLeadSolution = (): LeadSolution => ({ time: 0, direction: new THREE.Vector3(), intercept: new THREE.Vector3() });
