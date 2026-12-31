import type { RoutePoint } from './course';
import { type HeightField, sampleHeight } from './heightField';
import { mulberry32 } from './random';

/**
 * Obstacle layout for a course, as plain data: what goes where, not how it looks.
 * Features (gates, gate runs, weave poles, rock forests) are placed along the
 * route, each facing along it; single rocks and small clusters are scattered over
 * the open ground away from the route. Everything is built from three parts:
 * eroded rock columns, arches (a thick rock band along a curve) and oriented
 * boxes (gate crossbars).
 */

/** Eroded rock shapes. */
export type RockShape = 'column' | 'hoodoo' | 'spire' | 'butte';

/**
 * Vertical rock with a height profile: `profile[k]` is the radius (as a multiple of
 * `radius`) at height k / (profile.length - 1) of the way up. Base sunk slightly
 * into the ground. The mesh adds jagged facets on top; the collider uses the profile.
 */
export interface RockPart {
  shape: RockShape;
  x: number;
  z: number;
  baseY: number;
  radius: number;
  height: number;
  profile: number[];
  /** Seed for the mesh's facet jitter and twist (looks only, no effect on collision). */
  seed: number;
}

/**
 * Rock arch or bridge: a thick band of rock swept along a curve. `points` is the
 * center line (foot to foot, or rock to rock for a bridge) and `radii` the band's
 * radius at each point. Round in cross-section; the mesh adds jagged facets.
 */
export interface ArchPart {
  /** `open`: a band with its feet on the ground; `window`: a thick band walled in by rocks, like a hole through a rock wall; `bridge`: a band between two rock tops; `lintel`: a gateway's top band, at the ceiling's hard stop; `roof`: one of the crosswise bands roofing the side pass's tunnel. */
  style: ArchStyle;
  /** Part of a gateway: towers past the hard stop either side, a lintel on top, so you can't fly over. */
  gateway: boolean;
  /** Across the route (fly through), or scenery on the open ground. */
  onRoute: boolean;
  points: { x: number; y: number; z: number }[];
  radii: number[];
  /** Seed for the mesh's facet jitter (looks only, no effect on collision). */
  seed: number;
}

export type ArchStyle = 'open' | 'window' | 'bridge' | 'lintel' | 'roof';

/** Box with its center at (x, y, z), turned by `yaw` about the vertical axis. */
export interface BoxPart {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

export type FeatureKind = 'gate' | 'gateRun' | 'weave' | 'forest' | 'arch' | 'bridge' | 'scatter' | 'mesa' | 'sidePass';
/** Feature kinds picked by weight while walking the route. */
type RouteKind = Exclude<FeatureKind, 'scatter' | 'mesa' | 'sidePass'>;

/** One placed obstacle, for spacing checks, debugging and tests. */
export interface Feature {
  kind: FeatureKind;
  /** Center and radius of the ground area it covers. */
  x: number;
  z: number;
  radius: number;
  /** Route sample index it was placed at (-1 for scatter). */
  routeIndex: number;
}

export interface ObstacleLayout {
  rocks: RockPart[];
  arches: ArchPart[];
  boxes: BoxPart[];
  features: Feature[];
  /** Highest point of any obstacle. */
  tallest: number;
}

export interface ObstacleParams {
  /** Distance along the route between one feature and the next. */
  spacingMin: number;
  spacingMax: number;
  /** Relative chance of each feature type along the route. */
  weights: Record<RouteKind, number>;
  /** Attempts at scattered rocks/clusters off the route. */
  scatterTries: number;
  /** Scattered rocks keep at least this far from the route. */
  routeClearance: number;
  /** No features within this distance along the route ahead of the spawn point (and a quarter of it behind). */
  spawnClearance: number;
  /** Chance that a forest or scattered rock is a tower reaching past the ceiling. */
  towerChance: number;
  /** Chance that a scattered rock is a wide, squat butte. */
  butteChance: number;
  /** Chance that an arch along the route is a window (a hole through a rock wall). */
  windowChance: number;
  /** Chance that a scatter attempt is a small arch, as scenery off the route. */
  scatterArchChance: number;
  /** Extra scatter attempts inside the route's loop, and their mix: denser, taller rock in the center. */
  centerTries: number;
  centerMix: ScatterMix;
  /** Chance that a route arch is a gateway (towers + lintel at the hard stop: fly through, not over). The first one always is; at most two per course. */
  gatewayChance: number;
}

export const DEFAULT_OBSTACLE_PARAMS: ObstacleParams = {
  spacingMin: 90,
  spacingMax: 170,
  weights: { gate: 2, gateRun: 1.5, weave: 1.5, forest: 3, arch: 3, bridge: 3 },
  scatterTries: 250,
  routeClearance: 40,
  spawnClearance: 150,
  towerChance: 0.15,
  butteChance: 0.15,
  windowChance: 0.3,
  scatterArchChance: 0.12,
  gatewayChance: 0.25,
  centerTries: 900,
  centerMix: { towerChance: 0.18, butteChance: 0.1, clusterChance: 0.6, clusterMin: 3, clusterMax: 6, spreadMin: 18, spreadMax: 30, gap: 8 },
};

const ROUTE_SPACING = 4; // must match course.ts
const FEATURE_GAP = 20; // free ground kept between features
const RETRY_STEP = 30; // how far along the route to try again when a feature doesn't fit
const RETRIES = 3;
const MAX_GATEWAYS = 2;
const HARD_STOP = 20; // above the ceiling: FlightModel's default ceilingSoftness, the highest anyone gets
const SINK = 2; // how far rocks go into the ground
const PROFILE_RINGS = 8; // profile has this many segments (one more value)
const ARCH_SEGMENTS = 16; // arch center line has this many segments

export function placeObstacles(
  route: RoutePoint[],
  field: HeightField,
  seed: number,
  /** Boundary cliffs' foot distance from the center, by direction. */
  boundaryAt: (theta: number) => number,
  /** Soft ceiling height: towers are made to reach past its hard stop. */
  ceiling: number,
  params: ObstacleParams = DEFAULT_OBSTACLE_PARAMS,
  /** Ground already taken (mesas, the side pass): kept free, and listed first in `features`. */
  reserved: Feature[] = [],
): ObstacleLayout {
  const p = params;
  const random = mulberry32(seed + 100);
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const layout: ObstacleLayout = { rocks: [], arches: [], boxes: [], features: [...reserved], tallest: 0 };
  const n = route.length;

  const groundUnder = (x: number, z: number, radius: number) => {
    let low = sampleHeight(field, x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * 2 * Math.PI;
      low = Math.min(low, sampleHeight(field, x + Math.cos(a) * radius, z + Math.sin(a) * radius));
    }
    return low - SINK;
  };
  const addRock = (shape: RockShape, x: number, z: number, radius: number, height: number) => {
    const profile = rockProfile(shape, random);
    const widest = Math.max(...profile);
    const baseY = groundUnder(x, z, radius * widest);
    layout.rocks.push({ shape, x, z, baseY, radius, height: height + SINK, profile, seed: Math.floor(random() * 1e9) });
    layout.tallest = Math.max(layout.tallest, baseY + height + SINK);
    return baseY + height + SINK; // top
  };
  const addBox = (b: BoxPart) => {
    layout.boxes.push(b);
    layout.tallest = Math.max(layout.tallest, b.y + b.sizeY / 2);
  };
  /** A tall rock reaching past the ceiling's hard stop: fly around it, not over. */
  const towerHeight = () => ceiling + between(40, 90);
  /** Ordinary rock heights: mostly medium, a few tall, all below the ceiling. */
  const rockHeight = (lo: number, hi: number) => lo + random() ** 2 * (hi - lo);

  // Route features go between `start` and `end`, keeping the stretch around the spawn point clear.
  const start = Math.ceil(p.spawnClearance / ROUTE_SPACING);
  const end = n - Math.ceil(p.spawnClearance / 4 / ROUTE_SPACING);
  const spawn = route[0];
  const fits = (x: number, z: number, radius: number, gap = FEATURE_GAP) =>
    Math.hypot(x - spawn.x, z - spawn.z) > radius + p.spawnClearance / 4 &&
    layout.features.every((f) => Math.hypot(f.x - x, f.z - z) > f.radius + radius + gap);
  const distanceToRoute = (x: number, z: number) => {
    let best = Infinity;
    for (let s = 0; s < n; s += 2) best = Math.min(best, Math.hypot(route[s].x - x, route[s].z - z));
    return best;
  };

  // A frame at route sample s: point, forward (along the route) and side (to the left).
  const frame = (s: number): Frame => {
    const a = route[(s - 1 + n) % n], b = route[(s + 1) % n], c = route[s % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const fx = (b.x - a.x) / len, fz = (b.z - a.z) / len;
    return { x: c.x, z: c.z, fx, fz, sx: fz, sz: -fx };
  };

  // A gate: two rock posts across the route with a crossbar on top. Opening faces along the route.
  const addGate = (s: number, offset: number, width: number, height: number) => {
    const f = frame(s);
    const cx = f.x + f.sx * offset, cz = f.z + f.sz * offset;
    const postRadius = between(2.5, 4);
    const yaw = Math.atan2(f.sx, f.sz); // box local +Z along the side direction
    let top = -Infinity;
    for (const side of [-1, 1]) {
      // Posts stand a little wider than half the opening, so their bulges don't narrow it.
      const d = side * (width / 2 + postRadius * 1.2);
      top = Math.max(top, addRock('column', cx + f.sx * d, cz + f.sz * d, postRadius, height));
    }
    const bar = between(4, 6);
    const span = width + 2 * postRadius * 2.4;
    addBox({ x: cx, y: top + bar / 2 - 1, z: cz, yaw, sizeX: postRadius * 1.6, sizeY: bar, sizeZ: span });
  };

  /** Store an arch center line, keeping `tallest` up to date. */
  const addArchPart = (style: ArchStyle, onRoute: boolean, points: ArchPart['points'], radii: number[], gateway = false) => {
    layout.arches.push({ style, gateway, onRoute, points, radii, seed: Math.floor(random() * 1e9) });
    for (let i = 0; i < points.length; i++) layout.tallest = Math.max(layout.tallest, points[i].y + radii[i]);
  };

  /**
   * Sideways wobble for an arch center line, zero at both ends: a slow lean plus
   * a gentle S-bend, so the band isn't a flat curve in one plane.
   */
  const wobbler = (amount: number) => {
    const lean = between(-1, 1) * amount, bend = between(-0.5, 0.5) * amount, phase = between(0, 2 * Math.PI);
    return (t: number) => Math.sin(Math.PI * t) * (lean + bend * Math.sin(3 * Math.PI * t + phase));
  };

  /**
   * A nearly straight band of rock from a to b (ends inside rocks), arching up by
   * `rise` in the middle (negative sags), leaning a little along f's forward
   * direction. Thicker at the ends, where it meets the rocks.
   */
  const addSpan = (f: Frame, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number },
    bandR: number, rise: number, style: ArchStyle, gateway: boolean) => {
    const wobble = wobbler(Math.hypot(b.x - a.x, b.z - a.z) * 0.06);
    const points: ArchPart['points'] = [], radii: number[] = [];
    for (let i = 0; i <= ARCH_SEGMENTS; i++) {
      const t = i / ARCH_SEGMENTS;
      const w = wobble(t);
      points.push({
        x: a.x + (b.x - a.x) * t + f.fx * w,
        y: a.y + (b.y - a.y) * t + rise * Math.sin(Math.PI * t),
        z: a.z + (b.z - a.z) * t + f.fz * w,
      });
      radii.push(bandR * (1 + 0.6 * (1 - Math.sin(Math.PI * t)) ** 2) * between(0.92, 1.08));
    }
    addArchPart(style, true, points, radii, gateway);
  };

  /**
   * A gateway's shape, decided before its parts: the lintel sits on the hard stop
   * (the highest a dragon can fly runs into it), and the arch below is built up to
   * leave a slot of `slot` under the lintel: wide (tower to tower) but short.
   */
  const gatewayPlan = () => {
    const lintelY = ceiling + HARD_STOP, lintelR = between(6, 9), slot = between(45, 65);
    return { lintelY, lintelR, lowTop: lintelY - lintelR - slot };
  };
  type GatewayPlan = ReturnType<typeof gatewayPlan>;

  /** A gateway's top: a straight band across the tower tops, centered on the hard stop. */
  const addLintel = (f: Frame, a: { x: number; z: number; top: number }, b: { x: number; z: number; top: number }, plan: GatewayPlan) => {
    const end = (t: { x: number; z: number; top: number }) => ({ x: t.x, y: Math.min(plan.lintelY + between(-2, 2), t.top - 6), z: t.z });
    addSpan(f, end(a), end(b), plan.lintelR, between(-3, 1), 'lintel', true);
  };

  /**
   * A natural arch standing across `f` (the opening faces along f's forward
   * direction): feet on the ground either side, an opening `width` wide at the
   * ground and `height` tall at the center. Thick at the feet (each foot its own
   * size), thinner at the crown, crown a little off center, leaning.
   *
   * A `window` arch has a massive crown and rocks walled up against both legs to
   * near its top, so it reads as a hole worn through a rock wall.
   */
  const addArch = (f: Frame, width: number, openingHeight: number, style: 'open' | 'window', onRoute: boolean, gateway = false) => {
    const isWindow = style === 'window';
    // A gateway's arch is a massive, evenly thick band filling the space up to the slot,
    // over a tall, narrow opening (like a hole through a rock wall). Even thickness
    // matters: a band thickening fast from thin feet to a fat crown folds its rings.
    const plan = gateway ? gatewayPlan() : null;
    const crownR = plan ? between(18, 26) : isWindow ? between(10, 16) : between(3.5, 6.5);
    const footA = plan ? crownR * between(0.95, 1.1) : between(8, 13);
    const footB = plan ? crownR * between(0.95, 1.1) : between(8, 13);
    const height = plan ? plan.lowTop - 2 * crownR - sampleHeight(field, f.x, f.z) : openingHeight;
    const halfA = width / 2 + footA, halfB = width / 2 + footB;
    const ax = f.x - f.sx * halfA, az = f.z - f.sz * halfA;
    const bx = f.x + f.sx * halfB, bz = f.z + f.sz * halfB;
    const ay = groundUnder(ax, az, footA), by = groundUnder(bx, bz, footB);
    const underY = sampleHeight(field, f.x, f.z) + height; // top of the opening
    const round = between(0.55, 0.85); // < 1: steep legs; lower = squarer shoulders
    const skew = between(0.8, 1.25); // moves the crown off center
    const wobble = wobbler(height * (isWindow ? 0.06 : 0.12));
    // The curve is the edge of the opening (u across, v up), from one foot's inner
    // side to the other's. The band's center line sits one band radius outside it,
    // so the band's inner surface follows the opening and doesn't fold over itself.
    // A thick band still can't turn a sharp crown between two samples without its
    // rings crossing, so a gateway's (thick band, tall narrow opening) is a doorway:
    // straight sides and a half-circle top, which any band can follow.
    const hw = width / 2, spring = underY - hw; // doorway: where the half-circle starts
    const legA = Math.max(spring - ay, 0), legB = Math.max(spring - by, 0), arc = Math.PI * hw;
    const opening = (t: number) => {
      const tc = Math.min(1, Math.max(0, t));
      if (plan) {
        // Evenly along the doorway's outline: up the left side, over the top, down the right.
        const d = tc * (legA + arc + legB);
        if (d < legA) return { u: -hw, v: ay + d };
        if (d < legA + arc) {
          const a = Math.PI - (d - legA) / hw;
          return { u: hw * Math.cos(a), v: spring + hw * Math.sin(a) };
        }
        return { u: hw, v: spring - (d - legA - arc) };
      }
      const tt = tc ** skew;
      return {
        u: -width / 2 + width * tt,
        v: ay + (by - ay) * tt + (underY - (ay + by) / 2) * Math.sin(Math.PI * tt) ** round,
      };
    };
    const points: ArchPart['points'] = [], radii: number[] = [];
    for (let i = 0; i <= ARCH_SEGMENTS; i++) {
      const t = i / ARCH_SEGMENTS;
      const o = opening(t);
      // Outward normal of the opening edge, from a small step either side (one-sided at the ends).
      const e = 1e-3, before = opening(t - e), after = opening(t + e);
      const du = after.u - before.u, dv = after.v - before.v, len = Math.hypot(du, dv);
      const nu = -dv / len, nv = du / len;
      const tt = t ** skew;
      const footR = footA + (footB - footA) * tt;
      const r = (crownR + (footR - crownR) * (1 - Math.sin(Math.PI * tt)) ** 1.2) * between(0.92, 1.08);
      const u = o.u + nu * r, w = wobble(tt);
      points.push({ x: f.x + f.sx * u + f.fx * w, y: o.v + nv * r, z: f.z + f.sz * u + f.fz * w });
      radii.push(r);
    }
    // Sink both ends against the ground where they actually ended up (lumps and
    // wobble move them a little off the spot measured above; ridges can step there).
    for (const k of [0, points.length - 1]) points[k].y = Math.min(points[k].y, groundUnder(points[k].x, points[k].z, radii[k]));
    addArchPart(style, onRoute, points, radii, gateway);

    const footRock = (side: number, footR: number, half: number, size: number, rockHeight: number) => {
      const out = half + footR * 0.6;
      const x = f.x + f.sx * side * out, z = f.z + f.sz * side * out;
      return { x, z, top: addRock(random() < 0.5 ? 'butte' : 'column', x, z, footR * size, rockHeight) };
    };
    if (gateway) {
      // Towers against both legs, past the hard stop, with a lintel across their tops.
      const a = footRock(-1, footA, halfA, between(14, 20) / footA, towerHeight());
      const b = footRock(1, footB, halfB, between(14, 20) / footB, towerHeight());
      if (plan) addLintel(f, a, b, plan);
    } else if (isWindow) {
      // Walls against both legs, up to just below the crown, so only the opening shows through.
      footRock(-1, footA, halfA, between(1.3, 1.7), (height + crownR) * between(0.85, 1));
      footRock(1, footB, halfB, between(1.3, 1.7), (height + crownR) * between(0.85, 1));
    } else if (random() < 0.6) {
      // Often a rock mass at one foot, so the arch grows out of something.
      if (random() < 0.5) footRock(-1, footA, halfA, between(1, 1.4), height * between(0.3, 0.6));
      else footRock(1, footB, halfB, between(1, 1.4), height * between(0.3, 0.6));
    }
  };

  /**
   * A rock bridge across the route at sample s: a nearly flat band between the
   * tops of two big rocks standing either side, `deck` above the route's ground.
   */
  const addBridge = (s: number, span: number, deck: number) => {
    const f = frame(s);
    const rockR = between(10, 16), deckR = between(4.5, 7.5), rise = between(3, 10);
    const half = span / 2;
    const deckY = sampleHeight(field, f.x, f.z) + deck;
    const ends = [-1, 1].map((side) => {
      const x = f.x + f.sx * side * half, z = f.z + f.sz * side * half;
      const rockHeight = deckY + between(4, 20) - sampleHeight(field, x, z);
      const top = addRock(random() < 0.6 ? 'butte' : 'column', x, z, rockR, rockHeight);
      // The rock sinks to the lowest ground under it, so its real top can come out lower: stay inside it.
      return { x, y: Math.min(deckY + between(-3, 3), top - 4), z, top };
    });
    addSpan(f, ends[0], ends[1], deckR, rise, 'bridge', false);
  };

  /** One or two gateways per course: the first arch placed (before the route walk) always is, then by chance, at most two. */
  const isGateway = () => {
    const count = layout.arches.filter((a) => a.style === 'lintel').length;
    return count === 0 || (count < MAX_GATEWAYS && random() < p.gatewayChance);
  };

  const features: Record<RouteKind, (s: number) => Feature | null> = {
    arch: (s) => {
      const f = frame(s);
      const gateway = isGateway();
      const style = random() < p.windowChance ? 'window' : 'open';
      const width = gateway ? between(30, 45) : style === 'window' ? between(30, 55) : between(40, 90);
      const height = style === 'window' ? between(45, 110) : between(50, 150); // a gateway's comes from its plan
      const radius = archReach(gateway ? 'gateway' : style, width);
      if (!fits(f.x, f.z, radius)) return null;
      addArch(f, width, height, style, true, gateway);
      return { kind: 'arch', x: f.x, z: f.z, radius, routeIndex: s };
    },
    bridge: (s) => {
      const f = frame(s);
      const span = between(70, 120);
      const radius = span / 2 + 16 * 1.3 + 10; // end rocks' widest reach
      if (!fits(f.x, f.z, radius)) return null;
      addBridge(s, span, between(60, 140));
      return { kind: 'bridge', x: f.x, z: f.z, radius, routeIndex: s };
    },
    gate: (s) => {
      const f = frame(s);
      const width = between(25, 60), height = between(40, 150);
      const radius = width / 2 + 12;
      if (!fits(f.x, f.z, radius)) return null;
      addGate(s, 0, width, height);
      return { kind: 'gate', x: f.x, z: f.z, radius, routeIndex: s };
    },
    gateRun: (s) => {
      // 2–3 gates in a row along the route, a little offset side to side, like hurdles.
      const count = 2 + Math.floor(random() * 2);
      const step = Math.round(between(35, 50) / ROUTE_SPACING);
      if (s + (count - 1) * step >= end) return null; // would run into the spawn stretch
      const width = between(25, 45), height = between(40, 110);
      const mid = frame(s + Math.floor(((count - 1) * step) / 2));
      const radius = ((count - 1) * step * ROUTE_SPACING) / 2 + width / 2 + 14;
      if (!fits(mid.x, mid.z, radius)) return null;
      for (let g = 0; g < count; g++) addGate(s + g * step, between(-6, 6), width * between(0.9, 1.1), height * between(0.85, 1.15));
      return { kind: 'gateRun', x: mid.x, z: mid.z, radius, routeIndex: s };
    },
    weave: (s) => {
      // A line of thin spires along the route, alternating side to side: slalom.
      const count = 4 + Math.floor(random() * 5);
      const step = Math.round(between(18, 30) / ROUTE_SPACING);
      if (s + (count - 1) * step >= end) return null; // would run into the spawn stretch
      const swing = between(5, 10);
      const mid = frame(s + Math.floor(((count - 1) * step) / 2));
      const radius = ((count - 1) * step * ROUTE_SPACING) / 2 + swing + 10;
      if (!fits(mid.x, mid.z, radius)) return null;
      const height = between(50, 110);
      for (let k = 0; k < count; k++) {
        const f = frame(s + k * step);
        const side = (k % 2 === 0 ? 1 : -1) * swing;
        addRock('spire', f.x + f.sx * side, f.z + f.sz * side, between(1.5, 2.5), height * between(0.85, 1.15));
      }
      return { kind: 'weave', x: mid.x, z: mid.z, radius, routeIndex: s };
    },
    forest: (s) => {
      // A cluster of mixed rocks around the route, keeping a lane free along it.
      const f = frame(s);
      const area = between(50, 90);
      const radius = area + 22; // the thickest rocks near the edge reach up to ~22 past `area`
      if (!fits(f.x, f.z, radius)) return null;
      const lane = between(12, 20);
      const placed: { x: number; z: number; r: number }[] = [];
      const want = 6 + Math.floor(random() * 10);
      for (let tries = 0; tries < want * 20 && placed.length < want; tries++) {
        const a = random() * 2 * Math.PI, d = Math.sqrt(random()) * area;
        const x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
        const tower = random() < p.towerChance;
        const r = tower ? between(6, 14) : 2.5 + random() ** 1.8 * 15; // mostly slim, a few very thick
        const reach = r * 1.3; // widest a profile gets (hoodoo caps)
        if (distanceToRoute(x, z) < lane + reach) continue;
        if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + reach + 6)) continue;
        placed.push({ x, z, r: reach });
        const shape: RockShape = tower ? (random() < 0.5 ? 'column' : 'hoodoo') : pickShape(random);
        addRock(shape, x, z, r, tower ? towerHeight() : rockHeight(40, 190));
      }
      return { kind: 'forest', x: f.x, z: f.z, radius, routeIndex: s };
    },
  };

  // Walk the route.
  const kinds = Object.keys(p.weights) as (keyof typeof p.weights)[];
  const totalWeight = kinds.reduce((sum, k) => sum + p.weights[k], 0);
  const pick = () => {
    let r = random() * totalWeight;
    for (const k of kinds) {
      r -= p.weights[k];
      if (r < 0) return k;
    }
    return kinds[kinds.length - 1];
  };
  // The guaranteed gateway goes first, while the route is still open (it's big): scan
  // along from a random point until one fits. Its arch() call sees no lintel yet, so it's a gateway.
  {
    const span = end - start, from = Math.floor(random() * span), step = Math.round(RETRY_STEP / ROUTE_SPACING);
    for (let k = 0; k < span && !layout.arches.some((a) => a.style === 'lintel'); k += step) {
      const feature = features.arch(start + ((from + k) % span));
      if (feature) layout.features.push(feature);
    }
  }

  for (let s = start; s < end; ) {
    // The same kind gets a few tries a little further on when it doesn't fit (a mesa
    // or a neighbour in the way), so big features aren't crowded out by small ones.
    const kind = pick();
    let feature: Feature | null = null;
    for (let tryAt = 0; tryAt < RETRIES && !feature && s < end; tryAt++) {
      feature = features[kind](s);
      if (!feature) s += Math.round(RETRY_STEP / ROUTE_SPACING);
    }
    if (feature) layout.features.push(feature);
    s += Math.round(between(p.spacingMin, p.spacingMax) / ROUTE_SPACING);
  }

  /** The whole of a scattered feature (not just its center) stays short of the cliffs' foot. */
  const insideCliffs = (x: number, z: number, radius: number) => Math.hypot(x, z) + radius < boundaryAt(Math.atan2(z, x)) - 10;

  /** One scatter pass: rocks, clusters, buttes, towers and scenery arches at points from `where`, off the route. */
  const scatter = (tries: number, where: () => { x: number; z: number }, mix: ScatterMix) => {
    for (let t = 0; t < tries; t++) {
      const { x, z } = where();
      if (random() < p.scatterArchChance) {
        // A small arch as scenery, turned any way: fly through it if you like.
        const style = random() < p.windowChance ? 'window' : 'open';
        const width = between(25, 60), height = between(30, 90);
        const radius = archReach(style, width);
        if (!insideCliffs(x, z, radius)) continue;
        if (Math.hypot(x - spawn.x, z - spawn.z) < p.spawnClearance / 2 + radius) continue;
        if (distanceToRoute(x, z) < p.routeClearance + radius) continue;
        if (!fits(x, z, radius)) continue;
        const a = random() * 2 * Math.PI;
        addArch({ x, z, fx: Math.cos(a), fz: Math.sin(a), sx: Math.sin(a), sz: -Math.cos(a) }, width, height, style, false);
        layout.features.push({ kind: 'scatter', x, z, radius, routeIndex: -1 });
        continue;
      }
      const roll = random();
      const butte = roll < mix.butteChance;
      const tower = !butte && roll < mix.butteChance + mix.towerChance;
      const cluster = !butte && !tower && random() < mix.clusterChance
        ? mix.clusterMin + Math.floor(random() * (mix.clusterMax - mix.clusterMin + 1)) : 1;
      const spread = cluster > 1 ? between(mix.spreadMin, mix.spreadMax) : 0;
      const r = butte ? between(15, 28) : tower ? between(7, 15) : between(3, 12);
      const radius = spread + Math.max(r, 9) * 1.3 + 4;
      if (!insideCliffs(x, z, radius)) continue;
      if (Math.hypot(x - spawn.x, z - spawn.z) < p.spawnClearance / 2 + radius) continue;
      if (distanceToRoute(x, z) < p.routeClearance + radius) continue;
      if (!fits(x, z, radius, mix.gap)) continue;
      for (let k = 0; k < cluster; k++) {
        const a = (k / cluster) * 2 * Math.PI + random();
        const off = k ? spread : 0;
        const rk = k ? between(3, 9) : r;
        if (butte) addRock('butte', x, z, r, between(35, 110));
        else if (tower) addRock(random() < 0.5 ? 'column' : 'hoodoo', x, z, r, towerHeight());
        else if (k && random() < mix.towerChance / 2) addRock(random() < 0.5 ? 'column' : 'hoodoo', x + Math.cos(a) * off, z + Math.sin(a) * off, rk, towerHeight());
        else addRock(pickShape(random), x + Math.cos(a) * off, z + Math.sin(a) * off, rk, rockHeight(30, 180));
      }
      layout.features.push({ kind: 'scatter', x, z, radius, routeIndex: -1 });
    }
  };

  // The center (inside the loop) first, so it gets its pick of the ground: dense, with
  // many towers, for anyone cutting across instead of following the riverbed.
  // Route samples are evenly spaced in angle, so the route's radius at θ is a lookup.
  const routeRadiusAt = (theta: number) => {
    const q = route[((Math.round((theta / (2 * Math.PI)) * n) % n) + n) % n];
    return Math.hypot(q.x, q.z);
  };
  scatter(p.centerTries, () => {
    const theta = random() * 2 * Math.PI;
    const d = Math.sqrt(random()) * routeRadiusAt(theta);
    return { x: Math.cos(theta) * d, z: Math.sin(theta) * d };
  }, p.centerMix);

  // Then single rocks, small clusters and the odd butte anywhere on the open ground.
  scatter(p.scatterTries, () => {
    const theta = random() * 2 * Math.PI;
    const d = Math.sqrt(random()) * (boundaryAt(theta) - 40);
    return { x: Math.cos(theta) * d, z: Math.sin(theta) * d };
  }, { towerChance: p.towerChance, butteChance: p.butteChance, clusterChance: 0.3, clusterMin: 2, clusterMax: 4, spreadMin: 30, spreadMax: 30, gap: FEATURE_GAP });

  return layout;
}

/** What a scatter pass places: chances per attempt, and cluster size and spread. */
export interface ScatterMix {
  /** Towers (past the ceiling's hard stop); in clusters, half this is the chance per extra rock. */
  towerChance: number;
  butteChance: number;
  /** Chance that an ordinary rock comes with neighbours, and how many rocks in all. */
  clusterChance: number;
  clusterMin: number;
  clusterMax: number;
  /** How far the neighbours stand from the first rock. */
  spreadMin: number;
  spreadMax: number;
  /** Free ground kept between this pass's features and everything else. */
  gap: number;
}

/** A point with a forward direction (fx, fz) and the side direction to its left (sx, sz), unit length. */
interface Frame {
  x: number;
  z: number;
  fx: number;
  fz: number;
  sx: number;
  sz: number;
}

/**
 * How far an arch's parts can reach from its center, for spacing: half the opening,
 * the widest foot, and the foot rocks (pushed out 0.6 foot radii, widest profile 1.3).
 */
function archReach(style: 'open' | 'window' | 'gateway', width: number): number {
  if (style === 'gateway') return width / 2 + 26 * 1.1 * 1.6 + 20 * 1.3 + 4; // thick feet (crown-sized), towers r ≤ 20
  const foot = 13, rock = style === 'window' ? 1.7 : 1.4; // largest foot radius, largest foot-rock size
  return width / 2 + foot * 1.6 + foot * rock * 1.3 + 4;
}

/** Everyday rock shapes, by chance. Buttes and towers are chosen deliberately. */
function pickShape(random: () => number): RockShape {
  const r = random();
  return r < 0.45 ? 'column' : r < 0.75 ? 'hoodoo' : 'spire';
}

/**
 * Radius multipliers from base (index 0) to top, for an eroded silhouette.
 * Values stay within 0.1–1.3 so footprint and clearance estimates hold.
 */
export function rockProfile(shape: RockShape, random: () => number): number[] {
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const out: number[] = [];
  const waistAt = between(0.55, 0.75), waist = between(0.45, 0.65), cap = between(0.9, 1.15);
  for (let k = 0; k <= PROFILE_RINGS; k++) {
    const t = k / PROFILE_RINGS;
    let m: number;
    switch (shape) {
      case 'column': // gently tapering, with lumps
        m = 1 - 0.3 * t + between(-0.12, 0.12);
        break;
      case 'spire': // tapers to a near point
        m = Math.max(0.12, 1 - 0.85 * t ** 1.2 + between(-0.08, 0.08));
        break;
      case 'hoodoo': { // eroded waist under a wider cap rock
        const toWaist = Math.min(t / waistAt, 1);
        m = t < waistAt ? 1 - (1 - waist) * toWaist ** 1.5 : waist + (cap - waist) * Math.min((t - waistAt) / 0.12, 1);
        if (k === PROFILE_RINGS) m *= 0.85; // rounded top edge
        m += between(-0.05, 0.05);
        break;
      }
      case 'butte': // near-vertical sides with stepped ledges, flat top
        m = 1 - 0.12 * t - (k % 2) * 0.07 + between(-0.03, 0.03);
        break;
    }
    out.push(Math.min(1.3, Math.max(0.1, m)));
  }
  return out;
}
