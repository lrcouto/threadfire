/**
 * Normalized player intent: the contract between input devices and gameplay.
 * Input sources (keyboard, later gamepad) produce it; the flight model only reads it.
 */
export interface FlightActions {
  /** -1..1, +1 = nose up. */
  pitch: number;
  /** -1..1, +1 = roll right (right wing down). */
  roll: number;
  /** -1..1, +1 = yaw right. */
  yaw: number;
  /** -1..1: -1 = full brake, 0 = cruise, +1 = full boost. */
  throttle: number;
  /** Breath weapon. */
  fire: boolean;
  /** Horn ram. */
  ram: boolean;
}

export function neutralActions(): FlightActions {
  return { pitch: 0, roll: 0, yaw: 0, throttle: 0, fire: false, ram: false };
}

/** Anything that turns a device into FlightActions. Call update(dt) once per frame. */
export interface ActionSource {
  readonly actions: FlightActions;
  update(dt: number): void;
  dispose(): void;
}
