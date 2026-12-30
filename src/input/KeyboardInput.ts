import { neutralActions, type ActionSource, type FlightActions } from './actions';

type Axis = 'pitch' | 'roll' | 'yaw' | 'throttle';
const AXES: readonly Axis[] = ['pitch', 'roll', 'yaw', 'throttle'];

/** Keys that push an axis toward -1 or +1. Values are KeyboardEvent.code (physical keys). */
interface AxisBinding {
  negative: readonly string[];
  positive: readonly string[];
}

export interface KeyBindings {
  axes: Record<Axis, AxisBinding>;
  fire: readonly string[];
}

export const DEFAULT_BINDINGS: KeyBindings = {
  axes: {
    pitch: { negative: ['KeyW'], positive: ['KeyS'] }, // W = nose down, like pushing a stick forward
    roll: { negative: ['KeyQ'], positive: ['KeyE'] },
    yaw: { negative: ['KeyA'], positive: ['KeyD'] },
    // Thumb rests on Space (brake), pinky on Shift (boost). Not Ctrl: Ctrl+W closes the tab.
    throttle: { negative: ['Space'], positive: ['ShiftLeft'] },
  },
  fire: [], // fire and ram are on the mouse buttons (MouseInput)
};

/**
 * Keyboard → FlightActions. Keys are digital, so each axis ramps toward its
 * target (-1, 0 or +1) at `rampPerSecond` instead of jumping, which softens
 * key presses into something closer to a stick.
 */
export class KeyboardInput implements ActionSource {
  readonly actions: FlightActions = neutralActions();
  /** How fast an axis moves toward its target, in units per second (6 → 1/6 s from 0 to full). */
  rampPerSecond = 6;

  private readonly pressed = new Set<string>();
  private readonly bindings: KeyBindings;

  constructor(bindings: KeyBindings = DEFAULT_BINDINGS) {
    this.bindings = bindings;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  update(dt: number): void {
    const step = this.rampPerSecond * dt;
    for (const axis of AXES) {
      const { negative, positive } = this.bindings.axes[axis];
      const target = (this.anyPressed(positive) ? 1 : 0) - (this.anyPressed(negative) ? 1 : 0);
      this.actions[axis] = moveTowards(this.actions[axis], target, step);
    }
    this.actions.fire = this.anyPressed(this.bindings.fire);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  private anyPressed(codes: readonly string[]): boolean {
    return codes.some((code) => this.pressed.has(code));
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return; // typing in a tuning field shouldn't steer
    this.pressed.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.pressed.delete(e.code);
  };

  // A keyup that happens while the window is unfocused never arrives; forget everything
  // so keys don't stay "stuck" after alt-tabbing.
  private onBlur = (): void => {
    this.pressed.clear();
  };
}

/** Move `current` toward `target` by at most `maxStep`, without overshooting. */
function moveTowards(current: number, target: number, maxStep: number): number {
  const delta = target - current;
  return Math.abs(delta) <= maxStep ? target : current + Math.sign(delta) * maxStep;
}
