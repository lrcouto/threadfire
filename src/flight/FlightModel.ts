import * as THREE from 'three';
import type { FlightActions } from '../input/actions';

/**
 * Every number that shapes how flight feels. Rates are radians per second,
 * speeds units per second (the dragon is ~5 units long), and "response"
 * values are 1/seconds: higher = reaches its target faster.
 * Later, dragon stats (agility, stability) will map onto these.
 */
export interface FlightParams {
  maxPitchRate: number;
  maxRollRate: number;
  maxYawRate: number;
  /** How quickly turn rates follow the input. Lower = heavier dragon. */
  rateResponse: number;
  /** Heading change (rad/s) at a 90° bank: what makes banking turn the dragon. */
  bankTurnRate: number;
  /** How strongly the dragon rolls back to wings-level with no pitch/roll input. 0 = off. */
  autoLevel: number;
  /** Seconds of hands-off pitch and roll before auto-level engages (tester request). */
  autoLevelDelay: number;

  cruiseSpeed: number;
  boostSpeed: number;
  brakeSpeed: number;
  /** How quickly speed reaches its target (cruise/boost/brake). */
  speedResponse: number;
  /** Speed gained per second diving straight down (and lost climbing). 0 = off. */
  gravityEffect: number;
  /** How quickly the direction of travel follows the nose. Lower = more drift. */
  grip: number;
  /** Seconds of holding full brake before the dragon slows to a hover. */
  hoverDelay: number;
  /** Fraction of speed lost hitting an obstacle head-on (glancing hits lose less). */
  bumpSpeedLoss: number;
  /** How strongly a bump turns the nose away from the surface. 0 = slide along it. */
  bumpBounce: number;

  /** Hard floor: the dragon can't go below this height. Off (-Infinity) where terrain collision exists. */
  minAltitude: number;

  /** Height where the soft ceiling starts pushing the nose down. Infinity = no ceiling. Set by the world. */
  ceiling: number;
  /** How far above the ceiling the push reaches full strength; also where the hard stop is. */
  ceilingSoftness: number;
  /** Nose-down turn rate (rad/s) at full push. */
  ceilingPush: number;
}

// Tuned by hand in the tuning panel, 2026-12-29.
export const DEFAULT_FLIGHT_PARAMS: FlightParams = {
  maxPitchRate: 2,
  maxRollRate: 4.25,
  maxYawRate: 3.5,
  rateResponse: 11,
  bankTurnRate: 1.85,
  autoLevel: 1.5,
  autoLevelDelay: 0.5,

  cruiseSpeed: 60,
  boostSpeed: 115,
  brakeSpeed: 20,
  speedResponse: 3.5,
  gravityEffect: 26,
  grip: 4,
  hoverDelay: 0.8,
  bumpSpeedLoss: 0.6,
  bumpBounce: 0.3,

  minAltitude: 1,

  ceiling: Infinity,
  ceilingSoftness: 20,
  ceilingPush: 2.5,
};

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Arcade flight: reads FlightActions, moves and rotates an Object3D.
 * Knows nothing about input devices or about what the object looks like.
 * Local frame of the object: forward -Z, up +Y, right +X.
 */
export class FlightModel {
  params: FlightParams;

  /** Current turn rates around the local axes (x = pitch, y = yaw, z = roll), as rotation angles per second. */
  readonly angularVelocity = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  speed: number;
  /** Radians, + = banked right (right wing down), range -π..π. Updated every frame; handy for the HUD. */
  bank = 0;
  /** True while full brake has been held long enough to hover (for animation, HUD). */
  hovering = false;
  /** Seconds since the last bump (for HUD/effects). */
  sinceBump = Infinity;

  private dashLeft = 0;
  private dashTargetSpeed = 0;

  private brakeHeldFor = 0;
  private handsOffFor = 0;

  // Scratch objects, reused every frame to avoid allocating garbage in the loop.
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly targetRates = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly deflected = new THREE.Vector3();
  private readonly dashAxis = new THREE.Vector3();
  private readonly ceilingAxis = new THREE.Vector3();

  constructor(params: FlightParams = DEFAULT_FLIGHT_PARAMS) {
    this.params = { ...params };
    this.speed = this.params.cruiseSpeed;
  }

  update(dt: number, a: FlightActions, obj: THREE.Object3D): void {
    const p = this.params;
    this.sinceBump += dt;
    this.readAxes(obj);

    // How level the nose is: 1 = horizontal, 0 = straight up/down. Bank-to-turn and
    // auto-level fade out near vertical, where "bank" stops meaning anything.
    const horizontal = 1 - Math.abs(this.forward.y);
    this.bank = Math.atan2(-this.right.y, this.up.y);

    // Hover: keep holding full brake and the dragon slows to a standstill.
    this.brakeHeldFor = a.throttle <= -0.99 ? this.brakeHeldFor + dt : 0;
    this.hovering = this.brakeHeldFor >= p.hoverDelay;

    // 1. Target turn rates from input. Rotation signs: +X = nose up, -Y = yaw right, -Z = roll right.
    this.targetRates.set(a.pitch * p.maxPitchRate, -a.yaw * p.maxYawRate, -a.roll * p.maxRollRate);

    // 4. Auto-level: only with hands off pitch and roll, so it never fights a turn or a loop,
    // and only after a short delay, so letting go briefly doesn't snap the wings level.
    const handsOff = Math.abs(a.roll) < 0.05 && Math.abs(a.pitch) < 0.05;
    this.handsOffFor = handsOff ? this.handsOffFor + dt : 0;
    if (handsOff && this.handsOffFor >= p.autoLevelDelay) {
      const correction = this.bank * p.autoLevel * horizontal; // banked right → roll left
      this.targetRates.z = THREE.MathUtils.clamp(this.targetRates.z + correction, -p.maxRollRate, p.maxRollRate);
      // While hovering, also bring the nose back to horizontal.
      if (this.hovering) {
        const noseUp = Math.asin(THREE.MathUtils.clamp(this.forward.y, -1, 1));
        this.targetRates.x = THREE.MathUtils.clamp(-noseUp * p.autoLevel, -p.maxPitchRate, p.maxPitchRate);
      }
    }

    // Turn rates ease toward the target: this is what gives the dragon some weight.
    this.angularVelocity.lerp(this.targetRates, smoothing(p.rateResponse, dt));

    // 2. Rotate around the dragon's own axes (quaternion maths underneath: no gimbal lock).
    obj.rotateX(this.angularVelocity.x * dt);
    obj.rotateY(this.angularVelocity.y * dt);
    obj.rotateZ(this.angularVelocity.z * dt);

    // 3. Bank-to-turn: banking swings the heading around the WORLD up axis.
    // premultiply = rotate in world space; multiply would be local.
    // Fades out below half brake speed, so rolling while hovering doesn't spin the dragon.
    const airspeedFactor = THREE.MathUtils.clamp(this.speed / (p.brakeSpeed * 0.5), 0, 1);
    const headingChange = -Math.sin(this.bank) * p.bankTurnRate * horizontal * airspeedFactor * dt;
    obj.quaternion.premultiply(this.turn.setFromAxisAngle(WORLD_UP, headingChange));

    // 4b. Soft ceiling: above it, turn the nose down about a horizontal axis (works at any
    // bank), harder the higher you are. Stops once the nose points well downward.
    const over = obj.position.y - p.ceiling;
    if (over > 0) {
      this.readAxes(obj);
      if (this.forward.y > -0.5) {
        this.ceilingAxis.crossVectors(this.forward, WORLD_UP);
        if (this.ceilingAxis.lengthSq() < 0.01) this.ceilingAxis.copy(this.right); // nose straight up
        this.ceilingAxis.normalize();
        const push = p.ceilingPush * Math.min(over / p.ceilingSoftness, 1);
        obj.quaternion.premultiply(this.turn.setFromAxisAngle(this.ceilingAxis, -push * dt));
      }
    }

    this.readAxes(obj);

    // 5. Speed eases toward cruise/boost/brake; diving adds speed, climbing costs it.
    const targetSpeed = this.hovering
      ? 0
      : a.throttle >= 0
        ? THREE.MathUtils.lerp(p.cruiseSpeed, p.boostSpeed, a.throttle)
        : THREE.MathUtils.lerp(p.cruiseSpeed, p.brakeSpeed, -a.throttle);
    if (this.dashLeft > 0) {
      // Dashing: hold the burst speed instead of easing toward the throttle target.
      this.dashLeft -= dt;
      this.speed = Math.max(this.speed, this.dashTargetSpeed);
    } else {
      this.speed += (targetSpeed - this.speed) * smoothing(p.speedResponse, dt);
    }
    this.speed -= this.forward.y * p.gravityEffect * dt;
    // No stalling (rule of cool): a minimum speed, except when hovering on purpose.
    this.speed = Math.max(this.speed, this.hovering ? 0 : p.brakeSpeed * 0.5);

    // 6. Velocity follows the nose with some grip, so hard turns drift a little.
    this.velocity.lerp(this.forward.multiplyScalar(this.speed), smoothing(p.grip, dt));

    // 7. Move. Hard floor (where there's no terrain collision) and hard ceiling stop.
    obj.position.addScaledVector(this.velocity, dt);
    if (obj.position.y < p.minAltitude) {
      obj.position.y = p.minAltitude;
      this.velocity.y = Math.max(0, this.velocity.y);
    }
    const hardCeiling = p.ceiling + p.ceilingSoftness;
    if (obj.position.y > hardCeiling) {
      obj.position.y = hardCeiling;
      this.velocity.y = Math.min(0, this.velocity.y);
    }
  }

  /**
   * React to hitting an obstacle. `normal` points out of the obstacle, `depth` is how
   * far the dragon is inside it. Call after update(), once per contact.
   */
  bump(obj: THREE.Object3D, normal: THREE.Vector3, depth: number): void {
    const p = this.params;
    obj.position.addScaledVector(normal, depth); // never stay inside

    this.readAxes(obj);
    const into = -this.forward.dot(normal); // 1 = head-on, ~0 = scraping, < 0 = already leaving
    if (into <= 0) return;

    this.speed *= 1 - p.bumpSpeedLoss * into;
    this.sinceBump = 0;
    this.dashLeft = 0; // hitting something ends a dash, or the hold would undo the speed loss

    // Turn the nose away from the surface: remove the part of `forward` that goes into
    // the obstacle, plus a little extra (bounce). Head-on, this bounces the dragon back.
    const deflected = this.deflected.copy(this.forward).addScaledVector(normal, into * (1 + p.bumpBounce));
    if (deflected.lengthSq() < 1e-6) deflected.copy(normal);
    deflected.normalize();
    obj.quaternion.premultiply(this.turn.setFromUnitVectors(this.forward, deflected));
    this.velocity.copy(deflected).multiplyScalar(this.speed);
  }

  /**
   * A ram connecting: the dash ends and `speedLoss` (0..1) of the speed goes, but the
   * heading is kept (unlike a bump, which turns the nose away). Counts as a bump for
   * `sinceBump`.
   */
  impact(speedLoss: number): void {
    this.dashLeft = 0;
    this.speed *= 1 - speedLoss;
    this.velocity.multiplyScalar(1 - speedLoss);
    this.sinceBump = 0;
  }

  /**
   * Burst of speed along the nose (ram dash): `extraSpeed` on top of the current speed,
   * held for `duration` seconds, then easing back via speedResponse. With `toward` (a
   * unit direction), the body first turns to face it, by at most `maxTurn` radians.
   */
  dash(obj: THREE.Object3D, extraSpeed: number, duration: number, toward?: THREE.Vector3, maxTurn = Math.PI): void {
    this.readAxes(obj);
    if (toward) {
      const angle = this.forward.angleTo(toward);
      if (angle > 1e-5) {
        const target = this.deflected.copy(toward);
        if (angle > maxTurn) {
          // Only part of the way: turn the nose toward `toward` by maxTurn.
          const axis = this.dashAxis.crossVectors(this.forward, toward);
          if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0); // straight behind: turn about up
          target.copy(this.forward).applyAxisAngle(axis.normalize(), maxTurn);
        }
        obj.quaternion.premultiply(this.turn.setFromUnitVectors(this.forward, target));
        this.readAxes(obj);
      }
    }
    this.brakeHeldFor = 0; // a dash breaks out of a hover
    this.hovering = false;
    this.speed += extraSpeed;
    this.dashTargetSpeed = this.speed;
    this.dashLeft = duration;
    this.velocity.copy(this.forward).multiplyScalar(this.speed);
  }

  /** True while a dash is holding its burst speed. */
  get dashing(): boolean {
    return this.dashLeft > 0;
  }

  /** Point the velocity along the object's nose at cruise speed (e.g. at spawn). */
  launch(obj: THREE.Object3D): void {
    this.readAxes(obj);
    this.speed = this.params.cruiseSpeed;
    this.velocity.copy(this.forward).multiplyScalar(this.speed);
  }

  private readAxes(obj: THREE.Object3D): void {
    const q = obj.quaternion;
    this.forward.set(0, 0, -1).applyQuaternion(q);
    this.right.set(1, 0, 0).applyQuaternion(q);
    this.up.set(0, 1, 0).applyQuaternion(q);
  }
}

/**
 * Fraction to move toward a target this frame for exponential smoothing at `rate` (1/s).
 * Frame-rate independent, unlike a fixed `lerp(x, target, 0.1)` per frame.
 */
function smoothing(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}
