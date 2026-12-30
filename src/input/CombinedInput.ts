import { neutralActions, type ActionSource, type FlightActions } from './actions';

/**
 * Merges several input sources into one set of actions: axes are added and
 * clamped to their range, buttons count if any source presses them.
 * E.g. keyboard (flying) + mouse (fire/ram), later + gamepad.
 */
export class CombinedInput implements ActionSource {
  readonly actions: FlightActions = neutralActions();
  private readonly sources: readonly ActionSource[];

  constructor(sources: readonly ActionSource[]) {
    this.sources = sources;
  }

  update(dt: number): void {
    const out = this.actions;
    Object.assign(out, neutralActions());
    for (const source of this.sources) {
      source.update(dt);
      const a = source.actions;
      out.pitch += a.pitch;
      out.roll += a.roll;
      out.yaw += a.yaw;
      out.throttle += a.throttle;
      out.fire ||= a.fire;
      out.ram ||= a.ram;
    }
    out.pitch = clamp1(out.pitch);
    out.roll = clamp1(out.roll);
    out.yaw = clamp1(out.yaw);
    out.throttle = clamp1(out.throttle);
  }

  dispose(): void {
    for (const source of this.sources) source.dispose();
  }
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
