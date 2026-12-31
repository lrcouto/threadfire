import { clamp01, type HeightField, sampleHeight, smoothstep01, terrace } from './heightField';
import type { ArchPart } from './obstacles';
import { mulberry32 } from './random';

/**
 * Side pass: a hidden corridor along the arena's edge, between the boundary cliffs
 * and a tall wall standing just inside them. The wall rises past the ceiling's hard
 * stop, so the pass can only be entered at its ends (where the wall slopes down) and
 * hides you from the rest of the arena. Part of the ground's height field. A stretch
 * of it is roofed over with crosswise rock bands, making a low tunnel.
 *
 * Laid out by angle around the arena, like the boundary, so "how far inside the
 * cliff foot" is a cheap polar lookup.
 */
export interface SidePass {
  /** Direction of the pass's middle from the arena center, and its half-length as an angle. */
  theta: number;
  halfAngle: number;
  /** Wall top height (absolute y), past the hard stop. */
  top: number;
  /** Pass floor width (cliff foot to wall), varying along it. */
  widthBase: number;
  widthSway: number;
  widthWaves: number;
  widthPhase: number;
  /** Flat wall top thickness. */
  thick: number;
  /** Tunnel stretch, as angles from the pass's middle, and its roof height above the floor. */
  roofFrom: number;
  roofTo: number;
  roofHeight: number;
}

export interface SidePassParams {
  lengthMin: number;
  lengthMax: number;
  /** Floor width between the cliff foot and the wall. */
  widthMin: number;
  widthMax: number;
  /** Wall height above the hard stop. */
  overMin: number;
  overMax: number;
  /** Flat top thickness of the wall. */
  thickMin: number;
  thickMax: number;
  /** Horizontal run of the wall's pass-side face (one grid cell: as steep as the ground gets). */
  wallRun: number;
  /** Run of the wall's outer (river-side) slope, stepped in ledges. */
  outerRun: number;
  /** Run over which the wall slopes down at both ends: the ways in. */
  endRun: number;
  terraceStep: number;
  /** Tunnel stretch length and its roof height above the floor. */
  roofMin: number;
  roofMax: number;
  roofHeightMin: number;
  roofHeightMax: number;
}

export const DEFAULT_SIDE_PASS_PARAMS: SidePassParams = {
  lengthMin: 220,
  lengthMax: 340,
  widthMin: 26,
  widthMax: 40,
  overMin: 20,
  overMax: 50,
  thickMin: 18,
  thickMax: 30,
  wallRun: 8,
  outerRun: 30,
  endRun: 60,
  terraceStep: 14,
  roofMin: 60,
  roofMax: 100,
  roofHeightMin: 55,
  roofHeightMax: 85,
};

/** Signed angle from b to a, in -π..π. */
const angleBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * Chooses the stretch of boundary (of a few random ones, away from the spawn's
 * direction) where the cliff foot is straightest.
 */
export function placeSidePass(
  /** Boundary cliffs' foot distance from the center, by direction. */
  boundaryAt: (theta: number) => number,
  seed: number,
  /** Ceiling height: the wall rises past its hard stop (ceiling + hardStop). */
  ceiling: number,
  hardStop: number,
  /** Direction of the spawn point from the center: the pass keeps away from it. */
  spawnTheta: number,
  p: SidePassParams = DEFAULT_SIDE_PASS_PARAMS,
): SidePass {
  const random = mulberry32(seed + 500);
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const length = between(p.lengthMin, p.lengthMax);

  let best = 0, bendiest = Infinity, halfAngle = 0;
  for (let k = 0; k < 12; k++) {
    const theta = random() * 2 * Math.PI;
    const half = length / 2 / boundaryAt(theta);
    // Away from the spawn's direction, ends included.
    if (Math.abs(angleBetween(theta, spawnTheta)) < half + p.endRun / boundaryAt(theta) + 0.35) continue;
    // Bend: how far the middle of the cliff foot strays from the chord between the ends.
    const at = (t: number) => ({ x: Math.cos(t) * boundaryAt(t), z: Math.sin(t) * boundaryAt(t) });
    const a = at(theta - half), b = at(theta + half), m = at(theta);
    const bend = Math.hypot(m.x - (a.x + b.x) / 2, m.z - (a.z + b.z) / 2);
    if (bend < bendiest) { bendiest = bend; best = theta; halfAngle = half; }
  }

  const widthBase = between(p.widthMin, p.widthMax);
  const widthSway = Math.min(widthBase - p.widthMin, p.widthMax - widthBase) * between(0.5, 1);
  const roofHalf = between(p.roofMin, p.roofMax) / 2 / boundaryAt(best);
  const roofMid = between(-0.4, 0.4) * Math.max(0, halfAngle - roofHalf);
  return {
    theta: best,
    halfAngle,
    top: ceiling + hardStop + between(p.overMin, p.overMax),
    widthBase,
    widthSway,
    widthWaves: between(1.5, 3),
    widthPhase: between(0, 2 * Math.PI),
    thick: between(p.thickMin, p.thickMax),
    roofFrom: roofMid - roofHalf,
    roofTo: roofMid + roofHalf,
    roofHeight: between(p.roofHeightMin, p.roofHeightMax),
  };
}

/** Pass floor width at angle `u` from the pass's middle. */
export function passWidth(pass: SidePass, u: number): number {
  const t = (u + pass.halfAngle) / (2 * pass.halfAngle);
  return pass.widthBase + pass.widthSway * Math.sin(t * pass.widthWaves * 2 * Math.PI + pass.widthPhase);
}

/**
 * Where (x, z) sits relative to the pass: `u` = angle from its middle, `inside` =
 * distance in from the cliff foot (negative = up the cliff), corrected where the
 * boundary runs slantwise to the radius (same as the riverbed's distance).
 */
function locate(pass: SidePass, boundaryAt: (theta: number) => number, x: number, z: number) {
  const theta = Math.atan2(z, x);
  const b = boundaryAt(theta);
  const slope = (boundaryAt(theta + 1e-3) - boundaryAt(theta - 1e-3)) / 2e-3 / b;
  return { u: angleBetween(theta, pass.theta), inside: (b - Math.hypot(x, z)) / Math.sqrt(1 + slope * slope), b };
}

/** Wall height at (x, z), -Infinity where there's no wall (the pass floor, the cliffs, elsewhere). Combine with the ground by max. */
export function sidePassHeight(pass: SidePass, boundaryAt: (theta: number) => number, x: number, z: number, p: SidePassParams = DEFAULT_SIDE_PASS_PARAMS): number {
  const { u, inside, b } = locate(pass, boundaryAt, x, z);
  const endAngle = p.endRun / b;
  if (Math.abs(u) > pass.halfAngle + endAngle) return -Infinity;
  const w = passWidth(pass, Math.max(-pass.halfAngle, Math.min(pass.halfAngle, u)));
  const face = inside - w; // past the pass floor, into the wall
  if (face <= 0 || face > p.wallRun + pass.thick + p.outerRun) return -Infinity;
  const across = face < p.wallRun + pass.thick
    ? smoothstep01(face / p.wallRun)
    : 1 - smoothstep01((face - p.wallRun - pass.thick) / p.outerRun);
  const along = 1 - smoothstep01(clamp01((Math.abs(u) - pass.halfAngle) / endAngle));
  const h = pass.top * across * along;
  return h >= pass.top - 0.5 ? pass.top : terrace(h, p.terraceStep);
}

/**
 * How much of the ground's badlands relief to keep at (x, z): 0 on the pass floor
 * (a clean corridor, like the riverbed), easing back to 1 under the wall.
 */
export function sidePassReliefMask(pass: SidePass, boundaryAt: (theta: number) => number, x: number, z: number, p: SidePassParams = DEFAULT_SIDE_PASS_PARAMS): number {
  const { u, inside, b } = locate(pass, boundaryAt, x, z);
  const endAngle = p.endRun / b;
  if (Math.abs(u) > pass.halfAngle + endAngle) return 1;
  const w = passWidth(pass, Math.max(-pass.halfAngle, Math.min(pass.halfAngle, u)));
  const across = smoothstep01((inside - w) / p.wallRun); // 0 on the floor, 1 into the wall
  const along = smoothstep01(clamp01((Math.abs(u) - pass.halfAngle) / endAngle)); // 1 past the ends
  return Math.max(across, along);
}

/**
 * The tunnel roof: crosswise bands of rock, one every 4 units along the pass, from
 * inside the wall to inside the cliff, `roofHeight` above the floor. Overlapping, so
 * no gaps. Plain arch parts, so the usual mesh and collider handle them.
 */
export function sidePassRoof(pass: SidePass, boundaryAt: (theta: number) => number, field: HeightField, seed: number, cliffRun: number, p: SidePassParams = DEFAULT_SIDE_PASS_PARAMS): ArchPart[] {
  const random = mulberry32(seed + 600);
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const parts: ArchPart[] = [];
  const b0 = boundaryAt(pass.theta + (pass.roofFrom + pass.roofTo) / 2);
  const count = Math.max(1, Math.round(((pass.roofTo - pass.roofFrom) * b0) / 4));
  for (let i = 0; i <= count; i++) {
    const u = pass.roofFrom + ((pass.roofTo - pass.roofFrom) * i) / count;
    const theta = pass.theta + u, b = boundaryAt(theta), w = passWidth(pass, u);
    const cx = Math.cos(theta), cz = Math.sin(theta);
    // The pass's widths are measured square to the cliff foot; along the radius (how the
    // bands run) they're longer where the boundary runs slantwise.
    const slope = (boundaryAt(theta + 1e-3) - boundaryAt(theta - 1e-3)) / 2e-3 / b;
    const k = Math.sqrt(1 + slope * slope);
    const floorY = sampleHeight(field, cx * (b - (w / 2) * k), cz * (b - (w / 2) * k));
    const y = floorY + pass.roofHeight;
    const r = between(5, 7);
    // From inside the wall (past its face) to inside the cliff (high enough up its slope).
    const rIn = b - (w + p.wallRun + 6) * k, rOut = b + cliffRun * 0.6;
    const points: ArchPart['points'] = [], radii: number[] = [];
    for (let k = 0; k <= 8; k++) {
      const rr = rIn + ((rOut - rIn) * k) / 8;
      points.push({ x: cx * rr, y: y - 3 * Math.sin((Math.PI * k) / 8), z: cz * rr }); // sagging a little
      radii.push(r * (k === 0 || k === 8 ? 1.3 : 1));
    }
    for (const k of [0, 8]) points[k].y = Math.min(points[k].y, sampleHeight(field, points[k].x, points[k].z) - 1);
    parts.push({ style: 'roof', gateway: false, onRoute: false, points, radii, seed: Math.floor(random() * 1e9) });
  }
  return parts;
}

/** Ground the pass takes, as circles along it (for keeping mesas and obstacles off). */
export function sidePassFootprint(pass: SidePass, boundaryAt: (theta: number) => number, p: SidePassParams = DEFAULT_SIDE_PASS_PARAMS): { x: number; z: number; radius: number }[] {
  const depth = p.widthMax + p.wallRun + p.thickMax + p.outerRun; // cliff foot to the wall's outer foot
  const out: { x: number; z: number; radius: number }[] = [];
  const b0 = boundaryAt(pass.theta);
  const ends = p.endRun / b0;
  const steps = Math.ceil(((2 * (pass.halfAngle + ends)) * b0) / 30);
  for (let i = 0; i <= steps; i++) {
    const theta = pass.theta - pass.halfAngle - ends + (2 * (pass.halfAngle + ends) * i) / steps;
    const r = boundaryAt(theta) - depth / 2;
    out.push({ x: Math.cos(theta) * r, z: Math.sin(theta) * r, radius: depth / 2 + 10 });
  }
  return out;
}
