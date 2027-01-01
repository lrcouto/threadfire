import * as THREE from 'three';

/** A sphere in the dragon's local frame, used for collision. */
export interface CollisionSphere {
  offset: THREE.Vector3;
  radius: number;
}

export interface DragonOptions {
  /** Main scale color. */
  color?: number;
  /** Wing membranes and tail fin. */
  accentColor?: number;
}

/**
 * Placeholder low-poly dragon built from boxes and cones.
 *
 * Local frame: forward is -Z, up is +Y, right is +X (the Three.js convention for
 * cameras and the one the flight model will use). Move and rotate `root`; turn
 * `head` on its own for aiming (task 1.11).
 *
 * Hierarchy:
 *   root
 *   ├── body
 *   ├── neck pivot ── neck, head pivot ── head, snout, horns
 *   ├── left/right wing pivots ── wing
 *   └── tail pivot ── tail, tail fin
 */
export class Dragon {
  readonly root = new THREE.Group();
  /** Pivot at the top of the neck; rotating it turns the head (where the weapons are). */
  readonly head = new THREE.Group();

  /**
   * What collides: a chain of spheres along the spine (body, neck, head with horns).
   * Wings and tail don't collide, so they can be animated freely and gaps are easier to thread.
   */
  readonly collisionSpheres: readonly CollisionSphere[] = [
    { offset: new THREE.Vector3(0, 0, 0.5), radius: 0.5 }, // hips
    { offset: new THREE.Vector3(0, 0, -0.5), radius: 0.5 }, // chest
    { offset: new THREE.Vector3(0, 0.25, -1.4), radius: 0.3 }, // neck
    { offset: new THREE.Vector3(0, 0.35, -2.15), radius: 0.45 }, // head and horns
  ];

  /** The neck tilts up by this much; the head counter-rotates so 0/0 looks straight ahead. */
  private readonly neckTilt = 0.25;
  private readonly neckTiltInverse = new THREE.Quaternion();
  private readonly headEuler = new THREE.Euler(0, 0, 0, 'YXZ'); // yaw first, then pitch

  constructor(options: DragonOptions = {}) {
    const scales = new THREE.MeshStandardMaterial({ color: options.color ?? 0xff7a3d, flatShading: true });
    const membrane = new THREE.MeshStandardMaterial({ color: options.accentColor ?? 0x7a2e1a, flatShading: true });
    const bone = new THREE.MeshStandardMaterial({ color: 0xeee6cc, flatShading: true });

    // Body: the reference size. The whole dragon is about 5 units nose to tail.
    this.root.add(box(1.0, 0.7, 2.0, scales));

    // Neck rises slightly forward from the front of the body.
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.15, -1.0);
    neckPivot.rotation.x = this.neckTilt;
    neckPivot.add(box(0.35, 0.35, 0.8, scales, 0, 0, -0.4));
    this.root.add(neckPivot);

    // Head at the end of the neck, looking straight ahead (setHeadAngles undoes the neck tilt).
    this.head.position.set(0, 0, -0.8);
    this.neckTiltInverse.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -this.neckTilt);
    this.setHeadAngles(0, 0);
    this.head.add(box(0.5, 0.4, 0.6, scales, 0, 0, -0.3));
    this.head.add(box(0.3, 0.22, 0.35, scales, 0, -0.05, -0.75)); // snout: makes "forward" obvious
    for (const side of [-1, 1]) {
      // ConeGeometry points along +Y; tip it forward and a little up, for ramming.
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.55, 4), bone);
      horn.position.set(0.15 * side, 0.22, -0.35);
      horn.rotation.x = -Math.PI / 2 + 0.5;
      this.head.add(horn);
    }
    neckPivot.add(this.head);

    // Wings: pivot at the shoulder, so they can flap or fold later.
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(0.5 * side, 0.2, -0.3);
      pivot.rotation.y = 0.25 * side; // swept back
      pivot.add(box(2.6, 0.06, 1.3, membrane, 1.3 * side, 0, 0.2));
      this.root.add(pivot);
    }

    // Tail: tapers away behind the body, with a fin at the tip.
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.05, 1.0);
    tailPivot.add(box(0.3, 0.3, 1.8, scales, 0, 0, 0.9));
    tailPivot.add(box(0.7, 0.05, 0.4, membrane, 0, 0, 1.8));
    this.root.add(tailPivot);
  }

  /**
   * Point the head relative to the body: yaw + = left, pitch + = up, radians.
   * 0/0 = looking where the body faces, whatever the neck's own tilt is.
   */
  setHeadAngles(yaw: number, pitch: number): void {
    this.headEuler.set(pitch, yaw, 0);
    // The head's parent is the tilted neck, so undo the tilt: head = tilt⁻¹ · desired.
    this.head.quaternion.setFromEuler(this.headEuler).premultiply(this.neckTiltInverse);
  }

  /**
   * Glow white by `amount` (0 = normal, 1 = full white), e.g. as hit feedback. Each
   * dragon has its own materials, so this only affects this dragon.
   */
  setFlash(amount: number): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const m = obj.material as THREE.MeshStandardMaterial;
        m.emissive.setScalar(amount);
      }
    });
  }

  /** Free GPU resources. Call when the dragon is removed for good. */
  dispose(): void {
    const materials = new Set<THREE.Material>();
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        materials.add(obj.material as THREE.Material); // shared, so dispose each once
      }
    });
    for (const m of materials) m.dispose();
  }
}

/** A box mesh of size (w, h, d) centered at (x, y, z) in its parent's frame. */
function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}
