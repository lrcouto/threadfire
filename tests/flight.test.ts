import { describe, expect, it } from 'vitest';
import { DEFAULT_FLIGHT_PARAMS } from '../src/flight/FlightModel';
import { deg, fly, forwardOf, launch } from './helpers';

describe('FlightModel steering', () => {
  it('pitch input raises the nose', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 0.5, { pitch: 1 });
    expect(forwardOf(obj).y).toBeGreaterThan(0.3);
  });

  it('yaw right turns right (+X)', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 0.5, { yaw: 1 });
    expect(forwardOf(obj).x).toBeGreaterThan(0.3);
  });

  it('rolling right banks right and the bank turns the dragon right', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 0.3, { roll: 1 });
    expect(fm.bank).toBeGreaterThan(0);
    fly(fm, obj, 1);
    expect(forwardOf(obj).x).toBeGreaterThan(0.1);
  });

  it('a pure pitch loop stays in its vertical plane, without rolling or turning', () => {
    const { fm, obj } = launch(400);
    fly(fm, obj, 3.5, { pitch: 1 });
    fly(fm, obj, 2);
    expect(Math.abs(forwardOf(obj).x)).toBeLessThan(0.05);
    expect(Math.abs(deg(fm.bank))).toBeLessThan(5);
  });
});

describe('FlightModel auto-level', () => {
  const bankAfterRelease = (seconds: number, params: Partial<typeof DEFAULT_FLIGHT_PARAMS> = {}) => {
    const { fm, obj } = launch();
    Object.assign(fm.params, params);
    fly(fm, obj, 0.25, { roll: 1 });
    fly(fm, obj, seconds);
    return deg(fm.bank);
  };

  it('levels the wings after letting go', () => {
    expect(Math.abs(bankAfterRelease(6))).toBeLessThan(3);
  });

  it('waits autoLevelDelay before engaging', () => {
    // Half a second after release, a delayed dragon still holds more bank than an undelayed one.
    const delayed = bankAfterRelease(0.5, { autoLevelDelay: 0.5 });
    const immediate = bankAfterRelease(0.5, { autoLevelDelay: 0 });
    expect(delayed).toBeGreaterThan(immediate + 5);
  });

  it('is off at autoLevel 0', () => {
    expect(bankAfterRelease(4, { autoLevel: 0 })).toBeGreaterThan(30);
  });
});

describe('FlightModel speed', () => {
  it('settles at cruise speed', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 4);
    expect(fm.speed).toBeCloseTo(DEFAULT_FLIGHT_PARAMS.cruiseSpeed, 0);
  });

  it('boost approaches boost speed', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 3, { throttle: 1 });
    expect(fm.speed).toBeGreaterThan(100);
  });

  it('diving gains speed', () => {
    const { fm, obj } = launch(400);
    fly(fm, obj, 0.8, { pitch: -1 });
    fly(fm, obj, 1.5);
    expect(fm.speed).toBeGreaterThan(DEFAULT_FLIGHT_PARAMS.cruiseSpeed + 5);
  });
});

describe('FlightModel hover', () => {
  it('a brake tap slows down, then returns to cruise without hovering', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 0.3, { throttle: -1 });
    expect(fm.hovering).toBe(false);
    fly(fm, obj, 3);
    expect(fm.speed).toBeCloseTo(DEFAULT_FLIGHT_PARAMS.cruiseSpeed, 0);
  });

  it('holding full brake hovers to a standstill', () => {
    const { fm, obj } = launch();
    fly(fm, obj, DEFAULT_FLIGHT_PARAMS.hoverDelay - 0.1, { throttle: -1 });
    expect(fm.hovering).toBe(false);
    fly(fm, obj, 3, { throttle: -1 });
    expect(fm.hovering).toBe(true);
    expect(fm.speed).toBeLessThan(1);
  });

  it('levels the nose while hovering hands-off', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 3, { throttle: -1 });
    fly(fm, obj, 0.5, { throttle: -1, pitch: 1 });
    expect(forwardOf(obj).y).toBeGreaterThan(0.2);
    fly(fm, obj, 4, { throttle: -1 });
    expect(Math.abs(forwardOf(obj).y)).toBeLessThan(0.05);
  });

  it('releasing the brake leaves the hover', () => {
    const { fm, obj } = launch();
    fly(fm, obj, 3, { throttle: -1 });
    fly(fm, obj, 4);
    expect(fm.hovering).toBe(false);
    expect(fm.speed).toBeGreaterThan(50);
  });
});

describe('FlightModel soft ceiling', () => {
  it('turns a climbing dragon back down and never lets it past the hard stop', () => {
    const { fm, obj } = launch(100);
    fm.params.ceiling = 150;
    let highest = 0;
    for (let i = 0; i < 6 * 60; i++) { fly(fm, obj, 1 / 60, { pitch: 1, throttle: 1 }); highest = Math.max(highest, obj.position.y); }
    expect(highest).toBeLessThanOrEqual(150 + fm.params.ceilingSoftness + 1e-6);
  });

  it('does nothing below the ceiling', () => {
    const a = launch(100), b = launch(100);
    b.fm.params.ceiling = 500;
    fly(a.fm, a.obj, 1, { pitch: 1 });
    fly(b.fm, b.obj, 1, { pitch: 1 });
    expect(b.obj.position.distanceTo(a.obj.position)).toBeLessThan(1e-9);
  });

  it('noses a level dragon above the ceiling downward, even banked', () => {
    const { fm, obj } = launch(165);
    fm.params.ceiling = 150;
    obj.rotateZ(-1); // banked right ~57°
    fly(fm, obj, 0.5, { roll: 0 });
    expect(forwardOf(obj).y).toBeLessThan(-0.1);
  });
});
