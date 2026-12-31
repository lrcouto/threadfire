import { describe, expect, it } from 'vitest';
import { DEFAULT_HAZE_PARAMS as P, hazeAt } from '../src/effects/AltitudeHaze';

describe('ceiling haze', () => {
  it('leaves clear air alone below the start altitude', () => {
    for (const y of [-10, 0, 50, P.start]) {
      const h = hazeAt(y, P);
      expect(h.amount).toBe(0);
      expect(h.near).toBe(P.clearNear);
      expect(h.far).toBe(P.clearFar);
    }
  });

  it('closes in steadily as you climb, thickest at the ceiling and above', () => {
    let last = Infinity;
    for (let y = P.start; y <= P.full; y += 5) {
      const { far } = hazeAt(y, P);
      expect(far).toBeLessThanOrEqual(last);
      last = far;
    }
    for (const y of [P.full, P.full + 20, 500]) {
      const h = hazeAt(y, P);
      expect(h.amount).toBe(1);
      expect(h.far).toBeCloseTo(P.hazeFar, 6);
    }
  });

  it('is already noticeable halfway up, not only at the very top', () => {
    const { far } = hazeAt((P.start + P.full) / 2, P);
    expect(far).toBeLessThan(P.clearFar * 0.6);
  });

  it('keeps fog near inside fog far', () => {
    for (let y = 0; y <= 300; y += 10) {
      const h = hazeAt(y, { ...P, hazeNear: 400, hazeFar: 100 });
      expect(h.near).toBeLessThan(h.far);
    }
  });

  it('does nothing when switched off', () => {
    expect(hazeAt(300, { ...P, enabled: false })).toEqual({ near: P.clearNear, far: P.clearFar, amount: 0 });
  });
});
