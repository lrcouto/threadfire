import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COURSE_PARAMS as P, generateCourse, sampleHeight } from '../src/world/course';
import { createObstacles } from '../src/world/obstacleMeshes';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const distanceToRoute = (route: { x: number; z: number }[], x: number, z: number) =>
  Math.min(...route.map((p) => Math.hypot(p.x - x, p.z - z)));

describe('obstacle layout', () => {
  it('is the same for the same seed', () => {
    expect(generateCourse(4).obstacles).toEqual(generateCourse(4).obstacles);
  });

  it('uses every kind of feature across seeds', () => {
    const kinds = new Set(SEEDS.flatMap((s) => generateCourse(s).obstacles.features.map((f) => f.kind)));
    expect([...kinds].sort()).toEqual(['arch', 'bridge', 'forest', 'gate', 'gateRun', 'mesa', 'scatter', 'sidePass', 'weave']);
  });

  it.each(SEEDS)('seed %i: features never overlap', (seed) => {
    const { features } = generateCourse(seed).obstacles;
    for (let a = 0; a < features.length; a++)
      for (let b = a + 1; b < features.length; b++) {
        const fa = features[a], fb = features[b];
        if (fa.kind === 'sidePass' && fb.kind === 'sidePass') continue; // the pass's own chain of circles
        expect(Math.hypot(fa.x - fb.x, fa.z - fb.z)).toBeGreaterThan(fa.radius + fb.radius);
      }
  });

  it.each(SEEDS)('seed %i: the route itself is always flyable (nothing blocks its center line)', (seed) => {
    const course = generateCourse(seed);
    const { colliders } = createObstacles(course.obstacles);
    const c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const p of course.route) {
      c.set(p.x, sampleHeight(course.field, p.x, p.z) + 15, p.z);
      for (const col of colliders) expect(col.resolveSphere(c, 1, n)).toBeLessThanOrEqual(0);
    }
  });

  it.each(SEEDS)('seed %i: thick rocks keep clear of the route; all stand on open ground', (seed) => {
    const { obstacles, route, field } = generateCourse(seed);
    for (const p of obstacles.rocks) {
      const widest = p.radius * Math.max(...p.profile);
      if (p.shape !== 'spire') expect(distanceToRoute(route, p.x, p.z) - widest).toBeGreaterThan(3); // weave spires sit on the lane edge; gate posts flank the route
      expect(p.baseY).toBeLessThanOrEqual(sampleHeight(field, p.x, p.z)); // sunk into the ground, no floating
      expect(Math.abs(sampleHeight(field, p.x, p.z))).toBeLessThan(P.hills + P.roughness + P.ridges + 1); // not on the cliffs (ridges are fine)
    }
  });

  it.each(SEEDS)('seed %i: nothing near the spawn point', (seed) => {
    const { obstacles, spawn } = generateCourse(seed);
    for (const p of obstacles.rocks) expect(Math.hypot(p.x - spawn.x, p.z - spawn.z)).toBeGreaterThan(30);
    for (const b of obstacles.boxes) expect(Math.hypot(b.x - spawn.x, b.z - spawn.z)).toBeGreaterThan(30);
  });

  it.each(SEEDS)('seed %i: some towers rise past the ceiling\'s hard stop, so you can\'t fly over everything', (seed) => {
    const { obstacles, ceiling } = generateCourse(seed);
    const hardStop = ceiling + 20; // FlightModel ceilingSoftness default
    const towers = obstacles.rocks.filter((p) => p.baseY + p.height > hardStop);
    expect(towers.length).toBeGreaterThanOrEqual(3);
    // …but most rocks stay below the ceiling.
    expect(towers.length / obstacles.rocks.length).toBeLessThan(0.3);
  });

  it('tracks the tallest obstacle', () => {
    const { obstacles } = generateCourse(6);
    const tops = [
      ...obstacles.rocks.map((p) => p.baseY + p.height),
      ...obstacles.arches.flatMap((a) => a.points.map((q, i) => q.y + a.radii[i])),
      ...obstacles.boxes.map((b) => b.y + b.sizeY / 2),
    ];
    expect(Math.max(...tops)).toBeCloseTo(obstacles.tallest, 6);
  });

  it.each(SEEDS)('seed %i: arches stand on the ground; route arches open over the route, scenery ones keep off it', (seed) => {
    const { obstacles, field, route } = generateCourse(seed);
    for (const a of obstacles.arches) {
      const first = a.points[0], last = a.points[a.points.length - 1];
      // Ends are sunk: into the ground (arch feet) or inside a rock (bridge ends).
      for (const end of [first, last]) {
        const sunkInGround = end.y <= sampleHeight(field, end.x, end.z);
        const inRock = obstacles.rocks.some((r) => Math.hypot(r.x - end.x, r.z - end.z) < r.radius * 0.5 && end.y < r.baseY + r.height);
        expect(sunkInGround || inRock).toBe(true);
      }
      // The band's lowest point between the ends clears the route: a rock band, not a wall.
      const mid = a.points[Math.floor(a.points.length / 2)];
      const ground = sampleHeight(field, mid.x, mid.z);
      expect(mid.y - a.radii[Math.floor(a.points.length / 2)] - ground).toBeGreaterThan(a.onRoute ? 40 : 20);
      // Midway between the ends: the band's middle point can sit off center (crown skew, thick band).
      const cx = (first.x + last.x) / 2, cz = (first.z + last.z) / 2;
      if (a.onRoute) expect(distanceToRoute(route, cx, cz)).toBeLessThan(25);
      else expect(distanceToRoute(route, mid.x, mid.z)).toBeGreaterThan(P.obstacles.routeClearance);
    }
  });

  it('places a few arches and bridges per course, spread around the loop', () => {
    const courses = SEEDS.map((s) => generateCourse(s));
    const count = (kind: string) => courses.reduce((n, c) => n + c.obstacles.features.filter((f) => f.kind === kind).length, 0) / SEEDS.length;
    expect(count('arch')).toBeGreaterThan(1.5);
    expect(count('arch')).toBeLessThan(6);
    expect(count('bridge')).toBeGreaterThan(1);
    expect(count('bridge')).toBeLessThan(5);
    // Across seeds they turn up in every quarter of the loop, not bunched near the start.
    const quarters = new Set(courses.flatMap((c) => c.obstacles.features
      .filter((f) => f.kind === 'arch' || f.kind === 'bridge')
      .map((f) => Math.floor((4 * f.routeIndex) / c.route.length))));
    expect([...quarters].sort()).toEqual([0, 1, 2, 3]);
  });

  it('makes every arch style, on and off the route', () => {
    const arches = SEEDS.flatMap((s) => generateCourse(s).obstacles.arches);
    const kinds = new Set(arches.map((a) => `${a.style} ${a.onRoute ? 'route' : 'scenery'}`));
    expect([...kinds].sort()).toEqual(['bridge route', 'lintel route', 'open route', 'open scenery', 'roof scenery', 'window route', 'window scenery']);
  });

  it.each(SEEDS)('seed %i: one or two gateways per course', (seed) => {
    const lintels = generateCourse(seed).obstacles.arches.filter((a) => a.style === 'lintel').length;
    expect(lintels).toBeGreaterThanOrEqual(1);
    expect(lintels).toBeLessThanOrEqual(2);
  });

  it('gateways are arches (bridges stay plain), a lintel over each', () => {
    const all = SEEDS.flatMap((s) => generateCourse(s).obstacles.arches);
    const lower = all.filter((a) => a.gateway && a.style !== 'lintel');
    expect(lower.every((a) => a.style === 'open' || a.style === 'window')).toBe(true);
    expect(all.filter((a) => a.style === 'lintel').length).toBe(lower.length);
  });

  it.each(SEEDS)('seed %i: a gateway can\'t be flown over, but both its holes can be flown through', (seed) => {
    const course = generateCourse(seed);
    const { colliders } = createObstacles(course.obstacles);
    const c = new THREE.Vector3(), n = new THREE.Vector3();
    const hits = () => colliders.some((col) => col.resolveSphere(c, 2, n) > 0);
    const { arches } = course.obstacles;
    for (const lintel of arches.filter((a) => a.style === 'lintel')) {
      const k = Math.floor(lintel.points.length / 2), mid = lintel.points[k];
      // Its gateway's lower part: the gateway arch or bridge nearest the lintel's middle.
      const below = arches
        .filter((a) => a.gateway && a.style !== 'lintel')
        .reduce((best, a) => {
          const m = a.points[Math.floor(a.points.length / 2)], d = Math.hypot(m.x - mid.x, m.z - mid.z);
          return d < best.d ? { a, d } : best;
        }, { a: arches[0], d: Infinity }).a;
      const lowMid = below.points[Math.floor(below.points.length / 2)];
      const lowTop = Math.max(...below.points.slice(4, 13).map((p, i) => p.y + below.radii[i + 4]));
      // At the hard stop, right over the middle: blocked.
      c.set(mid.x, course.ceiling + 20 - 1, mid.z);
      expect(hits()).toBe(true);
      // Square to the line between the lintel's ends: the way through.
      const first = lintel.points[0], last = lintel.points[lintel.points.length - 1];
      const len = Math.hypot(last.x - first.x, last.z - first.z);
      const fx = -(last.z - first.z) / len, fz = (last.x - first.x) / len;
      const sweep = (x: number, y: number, z: number) => {
        for (let d = -40; d <= 40; d += 2) {
          c.set(x + fx * d, y, z + fz * d);
          expect(hits()).toBe(false);
        }
      };
      // The high slot: between the lower part's top and the lintel's underside. Narrow, but open.
      const slot = mid.y - lintel.radii[k] - lowTop;
      expect(slot).toBeGreaterThan(35);
      expect(slot).toBeLessThan(75);
      sweep(mid.x, (lowTop + mid.y - lintel.radii[k]) / 2, mid.z);
      // The low hole: midway between the lower part's feet (the band's middle point can sit
      // off center: crown skew, thick band), a third of the way up to its underside.
      const lf = below.points[0], ll = below.points[below.points.length - 1];
      const hx = (lf.x + ll.x) / 2, hz = (lf.z + ll.z) / 2;
      const ground = sampleHeight(course.field, hx, hz);
      sweep(hx, ground + (lowMid.y - below.radii[Math.floor(below.points.length / 2)] - ground) / 3, hz);
    }
  });

  it('arch feet differ in thickness', () => {
    const arches = SEEDS.flatMap((s) => generateCourse(s).obstacles.arches).filter((a) => a.style === 'open');
    const ratios = arches.map((a) => {
      const ends = [a.radii[0], a.radii[a.radii.length - 1]];
      return Math.max(...ends) / Math.min(...ends);
    });
    expect(Math.max(...ratios)).toBeGreaterThan(1.3);
  });

  it.each(SEEDS)('seed %i: a window arch\'s opening is clear right through', (seed) => {
    const course = generateCourse(seed);
    const { colliders } = createObstacles(course.obstacles);
    const c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const a of course.obstacles.arches.filter((q) => q.style === 'window')) {
      const first = a.points[0], last = a.points[a.points.length - 1];
      // Opening center: midway between the feet, halfway up the underside at the middle.
      const mx = (first.x + last.x) / 2, mz = (first.z + last.z) / 2;
      const mid = a.points[Math.floor(a.points.length / 2)];
      const ground = sampleHeight(course.field, mx, mz);
      const under = mid.y - a.radii[Math.floor(a.points.length / 2)];
      // Through the hole, square to the line between the feet.
      const sx = last.x - first.x, sz = last.z - first.z, len = Math.hypot(sx, sz);
      const fx = -sz / len, fz = sx / len;
      for (let d = -40; d <= 40; d += 2) {
        c.set(mx + fx * d, ground + (under - ground) / 2, mz + fz * d);
        for (const col of colliders) expect(col.resolveSphere(c, 2, n)).toBeLessThanOrEqual(0);
      }
    }
  });

  it.each(SEEDS)('seed %i: the center (inside the loop) is much more crowded than the ground outside it', (seed) => {
    const { obstacles, route, mesas, ceiling } = generateCourse(seed);
    const n = route.length;
    // Route samples are evenly spaced in angle: radius by direction is a lookup.
    const routeR = (theta: number) => {
      const q = route[((Math.round((theta / (2 * Math.PI)) * n) % n) + n) % n];
      return Math.hypot(q.x, q.z);
    };
    // Areas, by summing thin wedges: inside the loop, and between it and the cliffs' foot.
    let inArea = 0, outArea = 0;
    for (let s = 0; s < n; s++) {
      const r = routeR((s / n) * 2 * Math.PI), b = r + P.boundaryMargin;
      inArea += (r * r * Math.PI) / n;
      outArea += ((b * b - r * r) * Math.PI) / n;
    }
    let inside = 0, outside = 0, towersInside = 0;
    for (const rock of obstacles.rocks) {
      if (distanceToRoute(route, rock.x, rock.z) < P.washWidth + 20) continue; // route features: neither
      const isIn = Math.hypot(rock.x, rock.z) < routeR(Math.atan2(rock.z, rock.x));
      if (isIn) inside++;
      else outside++;
      if (isIn && rock.baseY + rock.height > ceiling + 20) towersInside++;
    }
    expect(inside / inArea).toBeGreaterThan(2 * (outside / outArea));
    expect(towersInside).toBeGreaterThanOrEqual(3);
    // Center mesas too.
    expect(mesas.filter((m) => !m.onRoute).every((m) => Math.hypot(m.x, m.z) < routeR(Math.atan2(m.z, m.x)))).toBe(true);
  });

  it('uses every rock shape', () => {
    const shapes = new Set(SEEDS.flatMap((s) => generateCourse(s).obstacles.rocks.map((r) => r.shape)));
    expect([...shapes].sort()).toEqual(['butte', 'column', 'hoodoo', 'spire']);
  });
});

describe('createObstacles', () => {
  const course = generateCourse(8);
  const { root, colliders } = createObstacles(course.obstacles);

  it('makes one merged rock mesh, one mesh per box, and one collider per part', () => {
    const { rocks, arches, boxes } = course.obstacles;
    expect(root.children.length).toBe(1 + boxes.length);
    expect(colliders.length).toBe(rocks.length + arches.length + boxes.length);
  });

  it('rock faces point outward (visible from outside) and the top faces up', () => {
    const rocks = root.getObjectByName('rocks') as THREE.Mesh;
    const pos = rocks.geometry.getAttribute('position');
    const nrm = rocks.geometry.getAttribute('normal');
    const rock = course.obstacles.rocks[0];
    // The first rock's triangles come first: check every one of them points away from its axis.
    const sideTris = (rock.profile.length - 1) * 2 * 9; // at most 9 sides
    const v = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let t = 0; t < sideTris && t * 3 < pos.count; t++) {
      v.fromBufferAttribute(pos, t * 3);
      if (Math.hypot(v.x - rock.x, v.z - rock.z) > rock.radius * 2) break; // into the next rock
      nn.fromBufferAttribute(nrm, t * 3);
      const outward = new THREE.Vector3(v.x - rock.x, 0, v.z - rock.z);
      if (outward.lengthSq() < 1e-6) { expect(nn.y).toBeGreaterThan(0); continue; } // top fan center
      expect(nn.dot(outward.normalize()) + nn.y).toBeGreaterThan(0);
    }
  });

  it('rock meshes stay close to their colliders (what you see is what you hit)', () => {
    const rocks = root.getObjectByName('rocks') as THREE.Mesh;
    const pos = rocks.geometry.getAttribute('position');
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    let inside = 0, total = 0;
    for (let i = 0; i < pos.count; i += 7) {
      v.fromBufferAttribute(pos, i);
      // A vertex on the surface should be touching a collider: a small sphere there overlaps one.
      total++;
      if (colliders.some((c) => c.resolveSphere(v, 0.6, n) > 0)) inside++;
    }
    expect(inside / total).toBeGreaterThan(0.97);
  });

  it('arch faces point outward, away from the center line', () => {
    for (const arch of course.obstacles.arches) {
      const only = createObstacles({ rocks: [], arches: [arch], boxes: [], features: [], tallest: 0 });
      const mesh = only.root.getObjectByName('rocks') as THREE.Mesh;
      const pos = mesh.geometry.getAttribute('position');
      const nrm = mesh.geometry.getAttribute('normal');
      const line = arch.points.map((q) => new THREE.Vector3(q.x, q.y, q.z));
      const seg = new THREE.Line3(), closest = new THREE.Vector3(), centroid = new THREE.Vector3(), v = new THREE.Vector3(), nn = new THREE.Vector3();
      // Band triangles come first, then 2 caps of `sides` triangles: total = 2 · points · sides.
      const sides = pos.count / 3 / (2 * line.length);
      for (let t = 0; t < pos.count / 3 - 2 * sides; t++) {
        centroid.set(0, 0, 0);
        for (let k = 0; k < 3; k++) centroid.add(v.fromBufferAttribute(pos, t * 3 + k));
        centroid.divideScalar(3);
        let best = Infinity, out = new THREE.Vector3();
        for (let i = 0; i < line.length - 1; i++) {
          seg.set(line[i], line[i + 1]).closestPointToPoint(centroid, true, closest);
          const d = closest.distanceTo(centroid);
          if (d < best) { best = d; out = centroid.clone().sub(closest); }
        }
        nn.fromBufferAttribute(nrm, t * 3);
        expect(nn.dot(out)).toBeGreaterThan(0);
      }
    }
  });

  it('box colliders sit where their meshes are, turned the same way', () => {
    const b = course.obstacles.boxes[0];
    const col = colliders[course.obstacles.rocks.length + course.obstacles.arches.length]; // boxes come after rocks and arches
    const n = new THREE.Vector3();
    // A point just inside the box's end along its local Z (turned by yaw) is inside; just past it is not.
    const along = new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw));
    const inside = new THREE.Vector3(b.x, b.y, b.z).addScaledVector(along, b.sizeZ / 2 - 0.5);
    const outside = new THREE.Vector3(b.x, b.y, b.z).addScaledVector(along, b.sizeZ / 2 + 1.5);
    expect(col.resolveSphere(inside, 0.1, n)).toBeGreaterThan(0);
    expect(col.resolveSphere(outside, 0.1, n)).toBeLessThanOrEqual(0);
  });
});
