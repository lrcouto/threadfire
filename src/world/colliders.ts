import * as THREE from 'three';

/**
 * Static obstacle shapes, tested against a sphere (the dragon).
 * `resolveSphere` returns how deep the sphere is inside the shape (0 = no contact)
 * and writes the direction to push it out into `outNormal` (world space, unit length).
 */
export interface Collider {
  resolveSphere(center: THREE.Vector3, radius: number, outNormal: THREE.Vector3): number;
}

/** Vertical tapered cylinder standing on y = 0 (matches the arena's pillars). */
export class PillarCollider implements Collider {
  private readonly x: number;
  private readonly z: number;
  private readonly radius: number;
  private readonly height: number;
  /** Top radius as a fraction of the base radius. */
  private readonly taper: number;

  constructor(x: number, z: number, radius: number, height: number, taper = 0.8) {
    this.x = x;
    this.z = z;
    this.radius = radius;
    this.height = height;
    this.taper = taper;
  }

  resolveSphere(c: THREE.Vector3, r: number, outNormal: THREE.Vector3): number {
    if (c.y > this.height + r) return 0; // cheap early-out: above the top

    const dx = c.x - this.x;
    const dz = c.z - this.z;
    const d = Math.hypot(dx, dz);
    const y = THREE.MathUtils.clamp(c.y, 0, this.height);
    const radiusHere = this.radius * (1 - (1 - this.taper) * (y / this.height));

    if (d > radiusHere || c.y > this.height) {
      // Center outside: distance to the closest point on the surface (side or top edge).
      const scale = d > radiusHere ? radiusHere / d : 1;
      outNormal.set(dx - dx * scale, c.y - y, dz - dz * scale);
      const dist = outNormal.length();
      if (dist >= r || dist === 0) return 0;
      outNormal.divideScalar(dist);
      return r - dist;
    }

    // Center inside the pillar (very fast or deep hit): leave through the side or the
    // top, whichever is closer.
    const sideDepth = radiusHere - d;
    const topDepth = this.height - c.y;
    if (topDepth < sideDepth) {
      outNormal.set(0, 1, 0);
      return topDepth + r;
    }
    if (d === 0) outNormal.set(1, 0, 0);
    else outNormal.set(dx / d, 0, dz / d);
    return sideDepth + r;
  }
}

/** Oriented box, taken from a mesh's world transform (no scale) and its half size. */
export class BoxCollider implements Collider {
  private readonly matrix = new THREE.Matrix4();
  private readonly inverse = new THREE.Matrix4();
  private readonly half: THREE.Vector3;
  private readonly local = new THREE.Vector3();
  private readonly closest = new THREE.Vector3();

  constructor(worldMatrix: THREE.Matrix4, halfSize: THREE.Vector3) {
    this.matrix.copy(worldMatrix);
    this.inverse.copy(worldMatrix).invert();
    this.half = halfSize.clone();
  }

  resolveSphere(c: THREE.Vector3, r: number, outNormal: THREE.Vector3): number {
    const p = this.local.copy(c).applyMatrix4(this.inverse);
    const h = this.half;
    this.closest.set(
      THREE.MathUtils.clamp(p.x, -h.x, h.x),
      THREE.MathUtils.clamp(p.y, -h.y, h.y),
      THREE.MathUtils.clamp(p.z, -h.z, h.z),
    );

    if (!this.closest.equals(p)) {
      // Center outside the box.
      outNormal.subVectors(p, this.closest);
      const dist = outNormal.length();
      if (dist >= r) return 0;
      outNormal.divideScalar(dist).transformDirection(this.matrix);
      return r - dist;
    }

    // Center inside: push out through the nearest face.
    const gaps = [h.x - Math.abs(p.x), h.y - Math.abs(p.y), h.z - Math.abs(p.z)];
    const axis = gaps.indexOf(Math.min(...gaps));
    outNormal.set(0, 0, 0).setComponent(axis, Math.sign(p.getComponent(axis)) || 1);
    outNormal.transformDirection(this.matrix);
    return gaps[axis] + r;
  }
}
