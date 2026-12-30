import { afterEach, describe, expect, it, vi } from 'vitest';
import { neutralActions, type ActionSource, type FlightActions } from '../src/input/actions';
import { CombinedInput } from '../src/input/CombinedInput';
import { GamepadInput, PAD } from '../src/input/GamepadInput';
import { DT } from './helpers';

const source = (a: Partial<FlightActions>): ActionSource => ({
  actions: { ...neutralActions(), ...a },
  update() {},
  dispose() {},
});

describe('CombinedInput', () => {
  it('sums and clamps axes, ORs buttons, and resets every frame', () => {
    const c = new CombinedInput([
      source({ pitch: 1, yaw: -0.5, throttle: 1 }),
      source({ pitch: 0.7, yaw: 0.5, fire: true }),
      source({ ram: true }),
    ]);
    c.update(DT);
    expect(c.actions).toEqual({ pitch: 1, roll: 0, yaw: 0, throttle: 1, fire: true, ram: true });
    c.update(DT);
    expect(c.actions.pitch).toBe(1); // not accumulated across frames
  });
});

describe('GamepadInput', () => {
  let pad: unknown = null;
  vi.stubGlobal('navigator', { getGamepads: () => [null, pad] });
  afterEach(() => { pad = null; });

  const button = (value = 0) => ({ pressed: value > 0.5, value });
  const makePad = (axes: number[], buttons: Record<number, number> = {}) => ({
    id: 'Test pad', connected: true, axes,
    buttons: Array.from({ length: 17 }, (_, i) => button(buttons[i] ?? 0)),
  });
  const read = (p: unknown, frames = 1) => {
    pad = p;
    const g = new GamepadInput();
    for (let i = 0; i < frames; i++) g.update(DT);
    return g;
  };

  it('reports no pad and neutral actions when none is connected', () => {
    const g = read(null);
    expect(g.connected).toBeNull();
    expect(g.actions).toEqual(neutralActions());
  });

  it('ignores stick drift inside the deadzone', () => {
    const g = read(makePad([0.1, -0.12, 0.05, 0.14]));
    expect(g.actions.pitch).toBe(0);
    expect(g.actions.yaw).toBe(0);
    expect(Math.abs(g.look.x) + Math.abs(g.look.y)).toBe(0); // may be -0
  });

  it('maps the sticks: left stick up = nose down, right stick up = look up', () => {
    const g = read(makePad([1, -1, 1, -1]));
    expect(g.actions.pitch).toBe(-1);
    expect(g.actions.yaw).toBe(1);
    expect(g.look).toEqual({ x: 1, y: 1 });
  });

  it('triggers are analog throttle; a near-full brake pull counts as full', () => {
    expect(read(makePad([0, 0, 0, 0], { [PAD.RT]: 0.5 })).actions.throttle).toBe(0.5);
    expect(read(makePad([0, 0, 0, 0], { [PAD.LT]: 0.97 })).actions.throttle).toBe(-1);
  });

  it('X fires, Y rams, shoulders roll', () => {
    const g = read(makePad([0, 0, 0, 0], { [PAD.X]: 1, [PAD.Y]: 1, [PAD.RB]: 1 }), 30);
    expect(g.actions.fire).toBe(true);
    expect(g.actions.ram).toBe(true);
    expect(g.actions.roll).toBe(1);
    expect(read(makePad([0, 0, 0, 0], { [PAD.LB]: 1 }), 30).actions.roll).toBe(-1);
  });
});
