import * as THREE from 'three';

/**
 * Mouse-driven third-person camera. The mouse sets an aim direction (yaw/pitch,
 * in world space); the camera sits behind the target along that direction, a bit
 * above it, and looks exactly along the aim. So the screen center is the aim
 * point, and the dragon sits just below it.
 *
 * Mouse movement needs Pointer Lock: click the canvas to capture, Esc to release.
 * Later, the mouse-aim autopilot (task 1.10) steers the dragon toward `aimDirection`.
 */
export class AimCamera {
  /** Radians around world up. 0 = looking toward -Z; + = turned left. */
  yaw = 0;
  /** Radians. + = looking up. Clamped to ±maxPitch. */
  pitch = -0.15;
  distance = 14;
  /** How far above the target the camera floats, so the target sits below screen center. */
  height = 3;
  /** Radians per pixel of mouse movement. */
  sensitivity = 0.0025;
  minDistance = 6;
  maxDistance = 40;
  /**
   * Mouse wheel zoom. Off for play (tester feedback: max zoom-out is just an
   * advantage), on only from the debug tuning panel.
   */
  wheelZoom = false;
  maxPitch = 1.4;
  /** Gamepad look speed at full stick, radians per second. */
  stickYawSpeed = 3;
  stickPitchSpeed = 2;
  /** Multiplier on mouse and stick look speed, set each frame by aim assist (sticky aim). */
  lookScale = 1;
  /** Counts mouse look movements, so the game can tell which device was used last. */
  mouseMoves = 0;

  /** Unit vector the camera looks along. Updated in update(). */
  readonly aimDirection = new THREE.Vector3(0, 0, -1);

  private readonly camera: THREE.PerspectiveCamera;
  private readonly element: HTMLElement;
  private readonly lookAtPoint = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, element: HTMLElement) {
    this.camera = camera;
    this.element = element;
    element.addEventListener('click', this.onClick);
    element.addEventListener('wheel', this.onWheel, { passive: true });
    document.addEventListener('mousemove', this.onMouseMove);
  }

  /** True while the mouse is captured. */
  get locked(): boolean {
    return document.pointerLockElement === this.element;
  }

  /** Turn the view from a stick: x + = right, y + = up, each -1..1. Call before update(). */
  addStickLook(x: number, y: number, dt: number): void {
    this.yaw -= x * this.stickYawSpeed * this.lookScale * dt;
    this.pitch = THREE.MathUtils.clamp(this.pitch + y * this.stickPitchSpeed * this.lookScale * dt, -this.maxPitch, this.maxPitch);
  }

  /** Place the camera relative to the target's position. Call once per frame, after the target moved. */
  update(target: THREE.Vector3): void {
    const cosPitch = Math.cos(this.pitch);
    this.aimDirection.set(-Math.sin(this.yaw) * cosPitch, Math.sin(this.pitch), -Math.cos(this.yaw) * cosPitch);

    // Behind the target along the aim, lifted by `height`; then look along the aim.
    this.camera.position.copy(target).addScaledVector(this.aimDirection, -this.distance);
    this.camera.position.y += this.height;
    this.camera.lookAt(this.lookAtPoint.copy(this.camera.position).add(this.aimDirection));
  }

  dispose(): void {
    this.element.removeEventListener('click', this.onClick);
    this.element.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('mousemove', this.onMouseMove);
  }

  private onClick = (): void => {
    if (!this.locked) void this.element.requestPointerLock();
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    // movementX/Y are raw deltas in pixels; they keep coming even though the cursor is hidden.
    if (e.movementX || e.movementY) this.mouseMoves++;
    this.yaw -= e.movementX * this.sensitivity * this.lookScale; // mouse right → look right
    this.pitch -= e.movementY * this.sensitivity * this.lookScale; // mouse up (negative Y) → look up
    this.pitch = THREE.MathUtils.clamp(this.pitch, -this.maxPitch, this.maxPitch);
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.wheelZoom) return;
    this.distance = THREE.MathUtils.clamp(this.distance * (1 + e.deltaY * 0.001), this.minDistance, this.maxDistance);
  };
}
