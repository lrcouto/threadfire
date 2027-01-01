import * as THREE from 'three';

/** Height above the target's center where the bar sits (world units). */
const LIFT = 3;

/**
 * A small health bar drawn over a target, in screen space so it stays readable at
 * any distance (it also helps find the target). Hidden when the target is gone,
 * behind the camera or off screen.
 */
export class TargetHealthBar {
  private readonly el: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly projected = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'target-health';
    this.fill = document.createElement('div');
    this.el.appendChild(this.fill);
    container.appendChild(this.el);
  }

  /**
   * @param position the target's world position, or null when it isn't there
   * @param fraction health left, 0..1
   */
  update(camera: THREE.Camera, position: THREE.Vector3 | null, fraction: number, width: number, height: number): void {
    if (!position) {
      this.el.style.display = 'none';
      return;
    }
    const p = this.projected.copy(position).setY(position.y + LIFT).project(camera);
    if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) {
      this.el.style.display = 'none'; // behind the camera or off screen
      return;
    }
    this.el.style.display = 'block';
    this.el.style.left = `${((p.x + 1) / 2) * width}px`;
    this.el.style.top = `${((1 - p.y) / 2) * height}px`;
    this.fill.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
  }
}
