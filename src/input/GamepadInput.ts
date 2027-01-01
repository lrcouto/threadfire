import { neutralActions, type ActionSource, type FlightActions } from './actions';

/**
 * Button indices in the browser's "standard" gamepad mapping
 * (Xbox names; PlayStation: A=Cross, B=Circle, X=Square, Y=Triangle, LB=L1, RB=R1, LT=L2, RT=R2).
 */
export const PAD = {
  A: 0, B: 1, X: 2, Y: 3,
  LB: 4, RB: 5, LT: 6, RT: 7,
  BACK: 8, START: 9, L3: 10, R3: 11,
} as const;

/** Standard-mapping axes: left stick X/Y, right stick X/Y. Up and left are negative. */
const AXIS = { LX: 0, LY: 1, RX: 2, RY: 3 } as const;

export interface PadBindings {
  rollLeft: number;
  rollRight: number;
  /** Read as analog values (triggers). */
  boost: number;
  brake: number;
  fire: number;
  ram: number;
}

/** Triggers and shoulders fly the dragon, face buttons attack (user's layout, 2026-12-29). */
export const DEFAULT_PAD_BINDINGS: PadBindings = {
  rollLeft: PAD.LB,
  rollRight: PAD.RB,
  boost: PAD.RT,
  brake: PAD.LT,
  fire: PAD.X,
  ram: PAD.Y,
};

/**
 * Gamepad → FlightActions, plus a `look` vector for the right stick (camera and
 * head aim, consumed by AimCamera). The Gamepad API is polled, not event-driven:
 * update() reads the pad's current state every frame. A pad only shows up after
 * one of its buttons is pressed while the page has focus.
 */
export class GamepadInput implements ActionSource {
  readonly actions: FlightActions = neutralActions();
  /** Right stick after deadzone and curve, -1..1 each. x + = look right, y + = look up. */
  readonly look = { x: 0, y: 0 };
  /** True this frame if any stick is off center or any button is pressed (which device is in use). */
  active = false;

  /** Stick values below this (0..1) count as centered: sticks never rest at exactly 0. */
  deadzone = 0.15;
  /** Response curve exponent. 1 = linear; higher = finer control near the center. */
  curve = 1.5;
  /** Roll buttons ramp like keys do (units per second). */
  rollRamp = 6;

  /** Name of the connected pad, or null. */
  connected: string | null = null;

  private readonly bindings: PadBindings;

  constructor(bindings: PadBindings = DEFAULT_PAD_BINDINGS) {
    this.bindings = bindings;
  }

  update(dt: number): void {
    const pad = firstPad();
    this.connected = pad?.id ?? null;
    if (!pad) {
      Object.assign(this.actions, neutralActions());
      this.look.x = this.look.y = 0;
      this.active = false;
      return;
    }

    const a = this.actions;
    const b = this.bindings;
    const stick = (i: number) => this.shape(pad.axes[i] ?? 0);
    const pressed = (i: number) => pad.buttons[i]?.pressed ?? false;
    const value = (i: number) => pad.buttons[i]?.value ?? 0;

    a.pitch = stick(AXIS.LY); // stick up reads -1 → nose down, like pushing a flight stick
    a.yaw = stick(AXIS.LX);
    const rollTarget = (pressed(b.rollRight) ? 1 : 0) - (pressed(b.rollLeft) ? 1 : 0);
    a.roll = moveTowards(a.roll, rollTarget, this.rollRamp * dt);

    // Both triggers are analog: partial pull = partial boost/brake.
    a.throttle = trigger(value(b.boost)) - trigger(value(b.brake));

    a.fire = pressed(b.fire);
    a.ram = pressed(b.ram);

    this.look.x = stick(AXIS.RX);
    this.look.y = -stick(AXIS.RY); // up is negative on the axis; make + = look up
    this.active = [AXIS.LX, AXIS.LY, AXIS.RX, AXIS.RY].some((i) => stick(i) !== 0) || pad.buttons.some((btn) => btn.pressed);
  }

  dispose(): void {}

  /** Deadzone (rescaled so output still starts at 0) and response curve. */
  private shape(v: number): number {
    const m = Math.abs(v);
    if (m < this.deadzone) return 0;
    const t = (m - this.deadzone) / (1 - this.deadzone);
    return Math.sign(v) * Math.min(1, t ** this.curve);
  }
}

/** Trigger 0..1 with a little slack at both ends: ignores resting noise, and a nearly-full pull counts as full (so holding brake can reach hover). */
function trigger(v: number): number {
  return Math.min(1, Math.max(0, (v - 0.05) / 0.9));
}

function firstPad(): Gamepad | null {
  for (const pad of navigator.getGamepads()) if (pad?.connected) return pad;
  return null;
}

function moveTowards(current: number, target: number, maxStep: number): number {
  const delta = target - current;
  return Math.abs(delta) <= maxStep ? target : current + Math.sign(delta) * maxStep;
}
