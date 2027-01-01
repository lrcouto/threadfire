import * as THREE from 'three';
import { AimCamera } from '../camera/AimCamera';
import { BoltLauncher } from '../combat/BoltLauncher';
import { AimAssist } from '../combat/AimAssist';
import { newLeadSolution, solveLead } from '../combat/lead';
import { RamAttack } from '../combat/RamAttack';
import { RamDash } from '../combat/RamDash';
import { AltitudeHaze } from '../effects/AltitudeHaze';
import { DashEffects } from '../effects/DashEffects';
import { ActionsHud } from '../debug/ActionsHud';
import { TuningPanel } from '../debug/TuningPanel';
import { Dragon } from '../entities/Dragon';
import { DummyFlyer, findClearCircle } from '../entities/DummyFlyer';
import { HeadAim } from '../entities/HeadAim';
import { FlightModel } from '../flight/FlightModel';
import { Reticle } from '../hud/Reticle';
import { TargetHealthBar } from '../hud/TargetHealthBar';
import { CombinedInput } from '../input/CombinedInput';
import { GamepadInput } from '../input/GamepadInput';
import { KeyboardInput } from '../input/KeyboardInput';
import { MouseInput } from '../input/MouseInput';
import type { Collider } from '../world/colliders';
import { HeightFieldCollider, SphereCollider } from '../world/colliders';
import { type Course, generateCourse, sampleHeight } from '../world/course';
import { createObstacles } from '../world/obstacleMeshes';
import { createTerrainMesh } from '../world/terrainMesh';
import { createTestArena } from '../world/testArena';

/** Fixed for now; seeds in the URL and a "new course" button come later in M2. */
const COURSE_SEED = 1;

/** Midday sky; also the fog color in clear air, so distant land fades into blue. */
const SKY_COLOR = 0x6fa8dc;
/** Pale blue haze near the ceiling: the atmosphere tone over the land seen from high up. */
const HAZE_COLOR = 0x9bafc1;

/** Target dummy colors: blue-teal scales, dark membranes, so it stands out against the orange player and the sandstone. */
const DUMMY_COLOR = 0x2fa3b5;
const DUMMY_ACCENT = 0x1c3d5a;

/** With no target to lead, how far along the line of sight the head's aim and the reticle meet. */
const AIM_RANGE = 300;

/**
 * Owns the renderer, scene, camera and frame loop.
 * Each frame: update(dt) advances the game state, then render() draws it.
 */
export class Game {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  private readonly timer = new THREE.Timer();
  private readonly aimCamera: AimCamera;
  private readonly dragon = new Dragon();
  private readonly flight = new FlightModel();
  private readonly headAim = new HeadAim();
  private readonly aimPoint = new THREE.Vector3();
  private readonly reticle: Reticle;
  private readonly lead = newLeadSolution();
  private readonly muzzle = new THREE.Vector3();
  private readonly targetMiddle = new THREE.Vector3();
  private readonly assist = new AimAssist();
  /** Which device aimed last: gamepad (stronger assist) or mouse. */
  private usingPad = false;
  private seenMouseMoves = 0;
  private readonly headForward = new THREE.Vector3();
  private readonly colliders: Collider[];
  private readonly contactNormal = new THREE.Vector3();
  private readonly sphereCenter = new THREE.Vector3();
  private readonly keyboard = new KeyboardInput();
  private readonly gamepad = new GamepadInput();
  private readonly input: CombinedInput; // keyboard + mouse buttons + gamepad
  private readonly ram = new RamDash();
  private readonly bolts: BoltLauncher;
  private readonly dashEffects: DashEffects;
  private readonly hud: ActionsHud;
  private readonly skyLight = new THREE.HemisphereLight(0xbcd7f2, 0xb08a64, 1.2);
  private readonly sun = new THREE.DirectionalLight(0xfff4e2, 2);
  /** Course only: fog closes in near the ceiling. */
  private readonly haze?: AltitudeHaze;
  /** Target dragon circling the course (none in the test arena, or if no clear circle was found). */
  private readonly dummy?: DummyFlyer;
  private readonly dummyBar?: TargetHealthBar;
  private readonly ramAttack = new RamAttack();
  private readonly dashToward = new THREE.Vector3();
  private readonly ramTargets: DummyFlyer[] = [];
  /** The dummy's body, to bump into (it moves: live sphere centers). */
  private readonly dummyColliders: SphereCollider[] = [];

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 3000);

    const sky = SKY_COLOR;
    this.scene.background = new THREE.Color(sky);
    // Fog fades distant things into the sky color: depth cue, and very PS1/N64.
    const fog = new THREE.Fog(sky, 300, 1500);
    this.scene.fog = fog;
    this.addLights();
    // World: the procedural course, or the M1 pillar arena with ?arena=test.
    let spawnYaw = 0;
    let routeLine: THREE.Line | undefined;
    if (new URLSearchParams(window.location.search).get('arena') === 'test') {
      const arena = createTestArena();
      this.scene.add(arena.root);
      this.colliders = arena.colliders;
      this.addDebugHelpers();
      this.dragon.root.position.set(0, 20, 0);
    } else {
      const course = generateCourse(COURSE_SEED);
      this.scene.add(createTerrainMesh(course.field, course.seed, course.params.cliffHeight * 0.5));
      const obstacles = createObstacles(course.obstacles);
      this.scene.add(obstacles.root);
      this.colliders = [new HeightFieldCollider(course.field), ...obstacles.colliders];
      routeLine = createRouteLine(course);
      this.scene.add(routeLine);
      this.flight.params.minAltitude = -Infinity; // the terrain collides now
      this.flight.params.ceiling = course.ceiling;
      this.haze = new AltitudeHaze(this.scene, fog, HAZE_COLOR, { full: course.ceiling });
      const { spawn } = course;
      this.dragon.root.position.set(spawn.x, spawn.y, spawn.z);
      spawnYaw = Math.atan2(-spawn.dirX, -spawn.dirZ); // forward is -Z
      this.dragon.root.rotation.y = spawnYaw;
      // A target dragon circling somewhere clear ahead of the spawn.
      const circle = findClearCircle(spawn, this.colliders, (x, z) => sampleHeight(course.field, x, z), course.ceiling);
      if (circle) {
        const body = new Dragon({ color: DUMMY_COLOR, accentColor: DUMMY_ACCENT });
        this.scene.add(body.root);
        this.dummy = new DummyFlyer(body, circle, (x, z) => sampleHeight(course.field, x, z));
        this.ramTargets.push(this.dummy);
        this.dummyColliders.push(...this.dummy.hitSpheres.map((s) => new SphereCollider(s.center, s.radius)));
        this.dummyBar = new TargetHealthBar(container);
      }
    }

    this.dragon.root.add(new THREE.AxesHelper(1.5)); // child, so it shows the dragon's local axes
    this.dragon.head.add(breathLine()); // debug: where the head points
    this.bolts = new BoltLauncher(this.scene);
    this.scene.add(this.dragon.root);
    this.flight.launch(this.dragon.root);

    this.aimCamera = new AimCamera(this.camera, this.renderer.domElement);
    this.aimCamera.yaw = spawnYaw; // start looking where the dragon faces
    this.input = new CombinedInput([this.keyboard, new MouseInput(this.renderer.domElement), this.gamepad]);

    this.dashEffects = new DashEffects(this.camera, container);
    this.hud = new ActionsHud(container);
    new TuningPanel({
      flight: this.flight,
      head: this.headAim,
      camera: this.aimCamera,
      keyboard: this.keyboard,
      ram: this.ram,
      bolts: this.bolts,
      dashEffects: this.dashEffects,
      gamepad: this.gamepad,
      routeLine,
      haze: this.haze,
      dummy: this.dummy,
      assist: this.assist,
      ramAttack: this.ramAttack,
      lights: { sky: this.skyLight, sun: this.sun },
    });
    this.reticle = new Reticle(container);

    window.addEventListener('resize', this.onResize);
  }

  start(): void {
    this.renderer.setAnimationLoop((timestamp) => this.frame(timestamp));
  }

  private frame(timestamp: number): void {
    this.timer.update(timestamp);
    // Seconds since last frame, capped: after a stall or a background tab, one huge
    // step would teleport the dragon.
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.update(dt);
    this.render();
  }

  private update(dt: number): void {
    this.input.update(dt);
    const a = this.input.actions;
    this.aimCamera.addStickLook(this.gamepad.look.x, this.gamepad.look.y, dt);

    const d = this.dragon.root;
    this.dummy?.update(dt); // first, so its spheres are where it is this frame
    if (this.ram.update(dt, a.ram)) {
      // Toward the aim point (last frame's: the camera hasn't moved yet this frame).
      const toward = this.dashToward.subVectors(this.aimPoint, d.position).normalize();
      this.flight.dash(d, this.ram.dashSpeed, this.ram.dashDuration, toward, this.ram.maxTurn);
      this.ramAttack.startDash(this.ram.dashDuration);
    }
    this.ramAttack.steer(dt, d, this.flight, this.ramTargets);
    this.flight.update(dt, a, d);
    // Horns before bodies: a ram connects before the bodies would bump.
    const ramHit = this.ramAttack.update(dt, d, this.flight, this.ramTargets);
    if (ramHit) {
      this.bolts.spawnPuff(ramHit.point, 2.5);
      this.dashEffects.shake(0.6);
    }
    this.collide();
    if (this.flight.sinceBump === 0) this.ramAttack.cancel(); // hit rock (or a body): the ram is spent
    this.aimCamera.update(d.position); // after the dragon moved, so the camera doesn't lag a frame
    this.haze?.update(this.camera.position.y);
    this.dashEffects.update(dt, this.flight.dashing);

    // Aim assist: aim at the dragon itself. Near it, looking slows (sticky aim) and a
    // bolt fired goes along the lead, so it hits without aiming ahead. No lead is drawn.
    const target = this.dummy?.hittable ? this.dummy : undefined;
    const targetMiddle = target ? target.predict(0, this.targetMiddle) : null;
    if (this.gamepad.active) this.usingPad = true;
    if (this.aimCamera.mouseMoves !== this.seenMouseMoves) {
      this.seenMouseMoves = this.aimCamera.mouseMoves;
      this.usingPad = false;
    }
    this.assist.update(this.camera.position, this.aimCamera.aimDirection, targetMiddle, this.usingPad);
    this.aimCamera.lookScale = this.assist.lookScale; // applies to the next look input
    // The head aims along the line of sight at the target's distance (or AIM_RANGE), so
    // bolts cross the reticle there despite the head sitting below the camera.
    const range = targetMiddle ? this.camera.position.distanceTo(targetMiddle) : AIM_RANGE;
    this.aimPoint.copy(this.camera.position).addScaledVector(this.aimCamera.aimDirection, range);
    this.headAim.update(dt, this.aimPoint, this.dragon);
    let fireDirection: THREE.Vector3 | null = null;
    if (target && this.assist.onTarget && this.headAim.inReach) {
      const lead = solveLead(this.bolts.muzzlePosition(this.dragon.head, this.muzzle), this.flight.velocity, this.bolts.muzzleSpeed, target.predict, this.bolts.lifetime, this.lead);
      this.dragon.head.getWorldDirection(this.headForward).negate(); // the head faces its local -Z
      if (lead && lead.direction.angleTo(this.headForward) <= this.assist.bendLimit) fireDirection = lead.direction;
    }
    this.reticle.update(fireDirection !== null, this.headAim.inReach);
    // After the head is aimed, so bolts leave along this frame's aim.
    this.bolts.update(dt, a.fire, this.dragon.head, this.flight.velocity, this.colliders, target ? [target] : [], fireDirection);
    if (this.dummy && this.dummyBar)
      this.dummyBar.update(this.camera, this.dummy.position, this.dummy.health / this.dummy.maxHealth, window.innerWidth, window.innerHeight);

    this.hud.show(a, {
      speed:
        this.flight.speed.toFixed(1) +
        (this.flight.hovering ? '  HOVER' : '') +
        (this.flight.sinceBump < 0.4 ? '  BUMP' : ''),
      altitude: d.position.y.toFixed(1),
      bank: `${deg(this.flight.bank)}°`,
      head: `${deg(this.headAim.yaw)}° / ${deg(this.headAim.pitch)}°`,
      bolt: this.bolts.cooldownLeft > 0 ? `${this.bolts.cooldownLeft.toFixed(1)}s` : 'ready',
      ...(this.dummy && { dummy: `${this.dummy.health}/${this.dummy.maxHealth}${this.dummy.hittable ? '' : '  DOWN'}` }),
      dash: this.ram.cooldownLeft > 0 ? `${this.ram.cooldownLeft.toFixed(1)}s` : 'ready',
      mouse: this.aimCamera.locked ? 'captured (Esc releases)' : 'click to capture',
      pad: this.gamepad.connected ? this.gamepad.connected.slice(0, 28) : 'press a button to connect',
    });
  }

  /** Test the dragon's body spheres against every obstacle; bumps push it out and slow it. */
  private collide(): void {
    this.collideWith(this.colliders);
    if (this.dummy?.hittable) this.collideWith(this.dummyColliders); // its body: a bump, no damage
  }

  private collideWith(colliders: readonly Collider[]): void {
    const d = this.dragon.root;
    for (const sphere of this.dragon.collisionSpheres) {
      for (const collider of colliders) {
        // Recomputed per collider: a bump moves and turns the dragon.
        const center = this.sphereCenter.copy(sphere.offset).applyQuaternion(d.quaternion).add(d.position);
        const depth = collider.resolveSphere(center, sphere.radius, this.contactNormal);
        if (depth > 0) this.flight.bump(d, this.contactNormal, depth);
      }
    }
  }


  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  // Arrow function so `this` stays bound when used as an event listener.
  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  /**
   * Midday light: a hemisphere light (blue from the sky above, warm bounce from the
   * sand below) instead of flat ambient, plus the sun.
   */
  private addLights(): void {
    this.scene.add(this.skyLight, this.sun);
    this.sun.position.set(3, 4, 5);
  }

  private addDebugHelpers(): void {
    // Y-up, right-handed; axes are X red, Y green, Z blue.
    this.scene.add(new THREE.GridHelper(2000, 200)); // 10-unit cells: enough to feel speed
    this.scene.add(new THREE.AxesHelper(5));
  }
}

const deg = (rad: number) => THREE.MathUtils.radToDeg(rad).toFixed(0);

/** Debug: a line from the snout straight ahead of the head, standing in for the breath weapon. */
function breathLine(): THREE.Line {
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, -0.05, -0.95),
    new THREE.Vector3(0, -0.05, -AIM_RANGE),
  ]);
  return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffd060 }));
}

/** Debug: the course route as a line a little above the ground. Hidden until toggled in the panel. */
function createRouteLine(course: Course): THREE.Line {
  const points = [...course.route, course.route[0]].map(
    (p) => new THREE.Vector3(p.x, sampleHeight(course.field, p.x, p.z) + 3, p.z),
  );
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x40e0ff }));
  line.visible = false;
  return line;
}
