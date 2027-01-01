import * as THREE from 'three';
import { type HeightField, sampleHeight } from './heightField';

/**
 * Static obstacle shapes, tested against a sphere (the dragon).
 * `resolveSphere` returns how deep the sphere is inside the shape (0 = no contact)
 * and writes the direction to push it out into `outNormal` (world space, unit length).
 */
export interface Collider {
  resolveSphere(center: THREE.Vector3, radius: number, outNormal: THREE.Vector3): number;
}

/** Vertical tapered cylinder standing on y = baseY (matches the pillar meshes). */
export class PillarCollider implements Collider {
  private readonly x: number;
  private readonly z: number;
  private readonly radius: number;
  private readonly height: number;
  /** Top radius as a fraction of the base radius. */
  private readonly taper: number;
  private readonly baseY: number;
  private readonly local = new THREE.Vector3();

  constructor(x: number, z: number, radius: number, height: number, taper = 0.8, baseY = 0) {
    this.x = x;
    this.z = z;
    this.radius = radius;
    this.height = height;
    this.taper = taper;
    this.baseY = baseY;
  }

  resolveSphere(center: THREE.Vector3, r: number, outNormal: THREE.Vector3): number {
    // Work with heights measured from the pillar's base.
    const c = this.local.set(center.x, center.y - this.baseY, center.z);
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

/**
 * Terrain from a height field: the sphere is tested against the actual triangles
 * of the cells under it (same diagonal split as the mesh and `sampleHeight`), so
 * steep walls push sideways, not just up. A sphere whose center has sunk below
 * the surface is pushed straight back up through it.
 */
export class HeightFieldCollider implements Collider {
  private readonly field: HeightField;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly closest = new THREE.Vector3();
  private readonly best = new THREE.Vector3();
  private readonly triangle = new THREE.Triangle();

  constructor(field: HeightField) {
    this.field = field;
  }

  resolveSphere(center: THREE.Vector3, r: number, outNormal: THREE.Vector3): number {
    const f = this.field;
    const surface = sampleHeight(f, center.x, center.z);

    // Center below the surface (fast fall, or tunnelled into a slope): back out upward.
    if (center.y < surface) {
      outNormal.set(0, 1, 0);
      return surface - center.y + r;
    }

    // Otherwise: nearest point on any triangle of the cells the sphere overlaps.
    const i0 = Math.max(0, Math.floor((center.x - r - f.originX) / f.cellSize));
    const i1 = Math.min(f.cellsX - 1, Math.floor((center.x + r - f.originX) / f.cellSize));
    const j0 = Math.max(0, Math.floor((center.z - r - f.originZ) / f.cellSize));
    const j1 = Math.min(f.cellsZ - 1, Math.floor((center.z + r - f.originZ) / f.cellSize));
    let bestDistSq = r * r;
    let found = false;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        for (let half = 0; half < 2; half++) {
          // Same split as the mesh: (i,j)(i,j+1)(i+1,j+1) and (i,j)(i+1,j+1)(i+1,j).
          this.vertex(this.a, i, j);
          if (half === 0) { this.vertex(this.b, i, j + 1); this.vertex(this.c, i + 1, j + 1); }
          else { this.vertex(this.b, i + 1, j + 1); this.vertex(this.c, i + 1, j); }
          this.triangle.set(this.a, this.b, this.c).closestPointToPoint(center, this.closest);
          const dSq = this.closest.distanceToSquared(center);
          if (dSq < bestDistSq) { bestDistSq = dSq; this.best.copy(this.closest); found = true; }
        }
      }
    }
    if (!found) return 0;
    const dist = Math.sqrt(bestDistSq);
    if (dist < 1e-6) { outNormal.set(0, 1, 0); return r; }
    outNormal.subVectors(center, this.best).divideScalar(dist);
    return r - dist;
  }

  private vertex(out: THREE.Vector3, i: number, j: number): void {
    const f = this.field;
    out.set(f.originX + i * f.cellSize, f.heights[j * (f.cellsX + 1) + i], f.originZ + j * f.cellSize);
  }
}

/**
 * Vertical rock with a height profile (radius at evenly spaced heights, base to top),
 * standing on y = baseY. Treated as round at each height; the mesh's jagged facets
 * stay within a few percent of it.
 *
 * Contact with the side uses the widest radius within the sphere's vertical reach,
 * so bulges and cap-rock overhangs are hit where they are, from beside or below.
 */
export class RockCollider implements Collider {
  private readonly x: number;
  private readonly z: number;
  private readonly baseY: number;
  private readonly height: number;
  /** Absolute radii, base to top. */
  private readonly radii: number[];

  constructor(x: number, z: number, baseY: number, height: number, radii: number[]) {
    this.x = x;
    this.z = z;
    this.baseY = baseY;
    this.height = height;
    this.radii = radii;
  }

  /** Radius at height y above the base (clamped to the rock). */
  radiusAt(y: number): number {
    const segments = this.radii.length - 1;
    const f = THREE.MathUtils.clamp(y / this.height, 0, 1) * segments;
    const k = Math.min(Math.floor(f), segments - 1);
    return this.radii[k] + (this.radii[k + 1] - this.radii[k]) * (f - k);
  }

  resolveSphere(center: THREE.Vector3, r: number, outNormal: THREE.Vector3): number {
    const y = center.y - this.baseY;
    if (y > this.height + r || y < -r) return 0;
    const dx = center.x - this.x, dz = center.z - this.z;
    const d = Math.hypot(dx, dz);

    // Above the flat top: closest point on the top disk.
    if (y > this.height) {
      const top = this.radii[this.radii.length - 1];
      const scale = d > top ? top / d : 1;
      outNormal.set(dx - dx * scale, y - this.height, dz - dz * scale);
      const dist = outNormal.length();
      if (dist >= r || dist === 0) return 0;
      outNormal.divideScalar(dist);
      return r - dist;
    }

    // Beside it: widest radius within the sphere's reach (exact at the center height, safe at bulges).
    const steps = 4;
    let reach = 0;
    for (let s = 0; s <= steps; s++) reach = Math.max(reach, this.radiusAt(y - r + (2 * r * s) / steps));
    const depth = reach + r - d;
    if (depth <= 0) return 0;
    if (d === 0) outNormal.set(1, 0, 0);
    else outNormal.set(dx / d, 0, dz / d);
    // Very deep inside (fast hit): leaving through the top may be shorter.
    const topDepth = this.height - y + r;
    if (d < this.radiusAt(y) && topDepth < depth) {
      outNormal.set(0, 1, 0);
      return topDepth;
    }
    return depth;
  }
}

/**
 * Rock arch or bridge: a band of rock around a center line, as a chain of tapered
 * capsules (radius interpolated along each segment). Matches the arch mesh, whose
 * rings are built from the same points and radii.
 */
export class ArchCollider implements Collider {
  private readonly points: THREE.Vector3[];
  private readonly radii: number[];
  /** Bounding sphere around the whole band, for a quick miss. */
  private readonly center = new THREE.Vector3();
  private readonly bound: number;
  private readonly segment = new THREE.Line3();
  private readonly closest = new THREE.Vector3();

  constructor(points: { x: number; y: number; z: number }[], radii: number[]) {
    this.points = points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    this.radii = radii;
    for (const p of this.points) this.center.add(p);
    this.center.divideScalar(this.points.length);
    this.bound = Math.max(...this.points.map((p, i) => p.distanceTo(this.center) + radii[i]));
  }

  resolveSphere(center: THREE.Vector3, r: number, outNormal: THREE.Vector3): number {
    if (center.distanceTo(this.center) > this.bound + r) return 0;
    let best = 0;
    for (let i = 0; i < this.points.length - 1; i++) {
      this.segment.set(this.points[i], this.points[i + 1]);
      const t = this.segment.closestPointToPointParameter(center, true);
      this.segment.at(t, this.closest);
      const band = this.radii[i] + (this.radii[i + 1] - this.radii[i]) * t;
      const dist = center.distanceTo(this.closest);
      const depth = band + r - dist;
      if (depth > best) {
        best = depth;
        if (dist === 0) outNormal.set(0, 1, 0);
        else outNormal.subVectors(center, this.closest).divideScalar(dist);
      }
    }
    return best;
  }
}

/**
 * A sphere whose center is a live vector (it moves with whatever owns it, e.g. a
 * dragon's body part), for bumping into other dragons.
 */
export class SphereCollider implements Collider {
  readonly center: THREE.Vector3;
  readonly radius: number;

  constructor(center: THREE.Vector3, radius: number) {
    this.center = center;
    this.radius = radius;
  }

  resolveSphere(c: THREE.Vector3, r: number, outNormal: THREE.Vector3): number {
    outNormal.subVectors(c, this.center);
    const d = outNormal.length();
    const depth = r + this.radius - d;
    if (depth <= 0) return 0;
    if (d > 1e-9) outNormal.divideScalar(d);
    else outNormal.set(0, 1, 0);
    return depth;
  }
}
