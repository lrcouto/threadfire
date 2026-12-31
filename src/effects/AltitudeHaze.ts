import * as THREE from 'three';
import { smoothstep01 } from '../world/heightField';

/**
 * A haze layer near the ceiling: the higher the camera, the closer the fog and the
 * paler its color. Flying high skips the obstacles but costs sight: obstacles (and,
 * later, opponents) show up late. It's per viewer, so a high flyer is still seen
 * clearly from below.
 */
export interface HazeParams {
  enabled: boolean;
  /** Altitude where the haze starts closing in. */
  start: number;
  /** Altitude where it is thickest (the ceiling). */
  full: number;
  /** Fog distances in clear air (below `start`). */
  clearNear: number;
  clearFar: number;
  /** Fog distances at `full` and above. */
  hazeNear: number;
  hazeFar: number;
}

export const DEFAULT_HAZE_PARAMS: HazeParams = {
  enabled: true,
  start: 120,
  full: 210,
  clearNear: 300,
  clearFar: 1500,
  hazeNear: 60,
  hazeFar: 400,
};

/** Fog at an altitude: near/far distances and how far toward the haze color (0..1). */
export function hazeAt(altitude: number, p: HazeParams): { near: number; far: number; amount: number } {
  const amount = p.enabled ? smoothstep01((altitude - p.start) / Math.max(p.full - p.start, 1e-6)) : 0;
  // Far distance blends geometrically: the drop from 1500 to 220 should feel even, not all at the end.
  const far = p.clearFar * (p.hazeFar / p.clearFar) ** amount;
  const near = p.clearNear + (p.hazeNear - p.clearNear) * amount;
  return { near: Math.min(near, far * 0.9), far, amount };
}

export class AltitudeHaze {
  readonly params: HazeParams;
  private readonly fog: THREE.Fog;
  private readonly scene: THREE.Scene;
  /** Fog and sky color in clear air, and at the haze's thickest. Edited live by the tuning panel. */
  readonly clearColor: THREE.Color;
  readonly hazeColor: THREE.Color;

  constructor(scene: THREE.Scene, fog: THREE.Fog, hazeColor: THREE.ColorRepresentation, params: Partial<HazeParams> = {}) {
    this.scene = scene;
    this.fog = fog;
    this.clearColor = fog.color.clone();
    this.hazeColor = new THREE.Color(hazeColor);
    this.params = { ...DEFAULT_HAZE_PARAMS, ...params };
  }

  /** Call each frame with the camera's altitude. */
  update(altitude: number): void {
    const h = hazeAt(altitude, this.params);
    this.fog.near = h.near;
    this.fog.far = h.far;
    this.fog.color.lerpColors(this.clearColor, this.hazeColor, h.amount);
    // The sky matches the fog, so distant ground fades into it with no seam.
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.fog.color);
  }
}
