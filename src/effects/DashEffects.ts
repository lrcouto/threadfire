import type * as THREE from 'three';

/**
 * Screen effects for the ram dash: the field of view changes and dark edges close
 * in (tunnel vision) while dashing, then both relax. One `intensity` (0..1) drives
 * both: it rises quickly while dashing and fades out after.
 */
export class DashEffects {
  /** Degrees added to the field of view at full intensity. Negative = narrower (zoom in). */
  fovChange = -8;
  /** How dark the closed-in edges get at full intensity, 0..1. 0 = off. */
  vignetteStrength = 0.8;
  /** How fast the effects come in while dashing (1/s). */
  attack = 20;
  /** How fast they fade after the dash (1/s). */
  release = 4;

  private intensity = 0;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly baseFov: number;
  private readonly vignette: HTMLDivElement;

  constructor(camera: THREE.PerspectiveCamera, container: HTMLElement) {
    this.camera = camera;
    this.baseFov = camera.fov;
    this.vignette = document.createElement('div');
    this.vignette.className = 'dash-vignette';
    container.appendChild(this.vignette);
  }

  update(dt: number, dashing: boolean): void {
    const target = dashing ? 1 : 0;
    const rate = dashing ? this.attack : this.release;
    this.intensity += (target - this.intensity) * (1 - Math.exp(-rate * dt));
    if (this.intensity < 0.001) this.intensity = 0;

    const fov = this.baseFov + this.fovChange * this.intensity;
    if (fov !== this.camera.fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // The CSS uses --close to pull the clear center in as intensity grows.
    this.vignette.style.opacity = String(this.intensity * this.vignetteStrength);
    this.vignette.style.setProperty('--close', String(this.intensity));
  }
}
