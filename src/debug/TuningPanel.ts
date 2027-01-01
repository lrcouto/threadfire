import GUI from 'lil-gui';
import * as THREE from 'three';
import type { AimCamera } from '../camera/AimCamera';
import type { BoltLauncher } from '../combat/BoltLauncher';
import type { RamAttack } from '../combat/RamAttack';
import type { RamDash } from '../combat/RamDash';
import type { AltitudeHaze } from '../effects/AltitudeHaze';
import type { AimAssist } from '../combat/AimAssist';
import type { DashEffects } from '../effects/DashEffects';
import type { DummyFlyer } from '../entities/DummyFlyer';
import type { GamepadInput } from '../input/GamepadInput';
import type { HeadAim } from '../entities/HeadAim';
import type { FlightModel } from '../flight/FlightModel';
import type { KeyboardInput } from '../input/KeyboardInput';

export interface Tunables {
  flight: FlightModel;
  head: HeadAim;
  camera: AimCamera;
  keyboard: KeyboardInput;
  ram: RamDash;
  bolts: BoltLauncher;
  dashEffects: DashEffects;
  gamepad: GamepadInput;
  /** Debug line along the course route, when the course is loaded. */
  routeLine?: THREE.Object3D;
  /** Fog closing in near the ceiling, when the course is loaded. */
  haze?: AltitudeHaze;
  /** Target dragon circling the course, when the course is loaded. */
  dummy?: DummyFlyer;
  assist: AimAssist;
  ramAttack: RamAttack;
  lights: { sky: THREE.HemisphereLight; sun: THREE.DirectionalLight };
}

/** A hex-string view of a THREE.Color for lil-gui's picker (THREE.Color holds linear values). */
function hexProxy(color: THREE.Color) {
  return {
    get hex() { return `#${color.getHexString()}`; },
    set hex(v: string) { color.set(v); },
  };
}

/** Key that shows/hides the panel: the one left of 1 (`). */
const TOGGLE_KEY = 'Backquote';

/**
 * Live sliders for every feel parameter. Changes apply immediately because the
 * sliders write straight into the objects the game reads each frame.
 * Toggle with ` (releases the mouse so the sliders can be dragged).
 */
export class TuningPanel {
  private readonly gui = new GUI({ title: 'Tuning  ( ` to hide )' });

  constructor(t: Tunables) {
    const p = t.flight.params;

    const turning = this.gui.addFolder('Turning (rad/s, 1/s)');
    turning.add(p, 'maxPitchRate', 0, 5, 0.05).name('pitch rate');
    turning.add(p, 'maxRollRate', 0, 8, 0.05).name('roll rate');
    turning.add(p, 'maxYawRate', 0, 4, 0.05).name('yaw rate');
    turning.add(p, 'rateResponse', 0.5, 30, 0.5).name('rate response');
    turning.add(p, 'bankTurnRate', 0, 4, 0.05).name('bank → turn');
    turning.add(p, 'autoLevel', 0, 6, 0.1).name('auto-level (0 = off)');
    turning.add(p, 'autoLevelDelay', 0, 2, 0.05).name('auto-level delay (s)');

    const speed = this.gui.addFolder('Speed (units/s)');
    speed.add(p, 'cruiseSpeed', 5, 80, 1).name('cruise');
    speed.add(p, 'boostSpeed', 5, 150, 1).name('boost');
    speed.add(p, 'brakeSpeed', 0, 60, 1).name('brake');
    speed.add(p, 'speedResponse', 0.1, 10, 0.1).name('speed response');
    speed.add(p, 'gravityEffect', 0, 60, 1).name('dive/climb effect');
    speed.add(p, 'grip', 0.5, 20, 0.5).name('grip');
    speed.add(p, 'hoverDelay', 0, 3, 0.05).name('hover delay (s)');

    const bump = this.gui.addFolder('Bumps');
    bump.add(p, 'bumpSpeedLoss', 0, 1, 0.05).name('speed loss head-on');
    bump.add(p, 'bumpBounce', 0, 1.5, 0.05).name('bounce');

    // HeadAim stores radians; show degrees through a small getter/setter proxy.
    const head = this.gui.addFolder('Head aim');
    const degrees = {
      get maxYaw() { return Math.round(THREE.MathUtils.radToDeg(t.head.maxYaw)); },
      set maxYaw(v: number) { t.head.maxYaw = THREE.MathUtils.degToRad(v); },
      get maxPitch() { return Math.round(THREE.MathUtils.radToDeg(t.head.maxPitch)); },
      set maxPitch(v: number) { t.head.maxPitch = THREE.MathUtils.degToRad(v); },
    };
    head.add(degrees, 'maxYaw', 0, 180, 1).name('reach left/right °');
    head.add(degrees, 'maxPitch', 0, 90, 1).name('reach up/down °');
    head.add(t.head, 'response', 1, 40, 0.5).name('turn response');

    const controls = this.gui.addFolder('Controls & camera');
    controls.add(t.keyboard, 'rampPerSecond', 1, 30, 0.5).name('key ramp (1/s)');
    controls.add(t.camera, 'sensitivity', 0.0005, 0.01, 0.0001).name('mouse sensitivity');
    controls.add(t.camera, 'wheelZoom').name('mouse wheel zoom');
    controls.add(t.camera, 'distance', t.camera.minDistance, t.camera.maxDistance, 0.5).name('camera distance').listen();
    controls.add(t.camera, 'height', 0, 10, 0.1).name('camera height');

    if (t.routeLine) {
      const course = this.gui.addFolder('Course');
      course.add(t.routeLine, 'visible').name('show route');
    }

    if (t.haze) {
      const haze = this.gui.addFolder('Ceiling haze');
      const h = t.haze.params;
      haze.add(h, 'enabled').name('haze on');
      haze.addColor(hexProxy(t.haze.clearColor), 'hex').name('sky / clear fog color');
      haze.addColor(hexProxy(t.haze.hazeColor), 'hex').name('haze color');
      haze.add(h, 'start', 0, 250, 5).name('starts at altitude');
      haze.add(h, 'full', 0, 250, 5).name('thickest at altitude');
      haze.add(h, 'hazeNear', 0, 300, 5).name('fog near when thick');
      haze.add(h, 'hazeFar', 50, 1500, 10).name('fog far when thick');
    }

    const a = t.assist.params;
    const inDegrees = (key: 'magnetMouse' | 'magnetPad' | 'stickyMouse' | 'stickyPad' | 'maxBend') => ({
      get v() { return Math.round(THREE.MathUtils.radToDeg(a[key]) * 10) / 10; },
      set v(x: number) { a[key] = THREE.MathUtils.degToRad(x); },
    });
    const assist = this.gui.addFolder('Aim assist');
    assist.add(a, 'enabled').name('aim assist');
    assist.add(inDegrees('magnetMouse'), 'v', 0, 10, 0.1).name('magnet, mouse (°)');
    assist.add(inDegrees('magnetPad'), 'v', 0, 15, 0.1).name('magnet, pad (°)');
    assist.add(inDegrees('stickyMouse'), 'v', 0, 15, 0.1).name('sticky cone, mouse (°)');
    assist.add(inDegrees('stickyPad'), 'v', 0, 25, 0.1).name('sticky cone, pad (°)');
    assist.add(a, 'slowMouse', 0.1, 1, 0.05).name('sticky look speed, mouse');
    assist.add(a, 'slowPad', 0.1, 1, 0.05).name('sticky look speed, pad');
    assist.add(inDegrees('maxBend'), 'v', 0, 30, 0.5).name('max bolt bend (°)');
    assist.add(a, 'nearDistance', 0, 300, 5).name('full assist within');
    assist.add(a, 'farDistance', 50, 600, 5).name('no assist beyond');
    assist.close();

    if (t.dummy) {
      const dummy = this.gui.addFolder('Dummy');
      dummy.add(t.dummy, 'paused');
      dummy.add(t.dummy, 'speed', 0, 150, 1);
      dummy.add(t.dummy, 'maxHealth', 10, 500, 10).name('max health');
      dummy.add(t.dummy, 'respawnDelay', 0.5, 15, 0.5).name('respawn (s)');
      dummy.add(t.dummy.path, 'radius', 30, 200, 1);
      dummy.add(t.dummy.path, 'y', 0, 260, 1).name('height (absolute)');
      dummy.add(t.dummy.path, 'direction', { anticlockwise: 1, clockwise: -1 });
      dummy.close();
    }

    const light = this.gui.addFolder('Lighting');
    light.add(t.lights.sky, 'intensity', 0, 4, 0.05).name('sky light');
    light.addColor(hexProxy(t.lights.sky.color), 'hex').name('sky light color (from above)');
    light.addColor(hexProxy(t.lights.sky.groundColor), 'hex').name('ground bounce color (from below)');
    light.add(t.lights.sun, 'intensity', 0, 6, 0.05).name('sun');
    light.addColor(hexProxy(t.lights.sun.color), 'hex').name('sun color');

    const pad = this.gui.addFolder('Gamepad');
    pad.add(t.gamepad, 'deadzone', 0, 0.5, 0.01).name('stick deadzone');
    pad.add(t.gamepad, 'curve', 1, 3, 0.05).name('stick curve');
    pad.add(t.gamepad, 'rollRamp', 1, 30, 0.5).name('roll button ramp');
    pad.add(t.camera, 'stickYawSpeed', 0.5, 8, 0.1).name('look speed ↔ (rad/s)');
    pad.add(t.camera, 'stickPitchSpeed', 0.5, 8, 0.1).name('look speed ↕ (rad/s)');

    const combat = this.gui.addFolder('Combat');
    combat.add(t.ram, 'cooldown', 0, 10, 0.1).name('ram cooldown (s)');
    combat.add(t.ram, 'dashSpeed', 0, 200, 5).name('dash extra speed');
    combat.add(t.ram, 'dashDuration', 0, 2, 0.05).name('dash hold (s)');
    const dashTurn = {
      get v() { return Math.round(THREE.MathUtils.radToDeg(t.ram.maxTurn)); },
      set v(x: number) { t.ram.maxTurn = THREE.MathUtils.degToRad(x); },
    };
    combat.add(dashTurn, 'v', 0, 180, 1).name('dash max turn to aim (°)');
    combat.add(t.ramAttack, 'damage', 0, 100, 1).name('ram damage');
    combat.add(t.ramAttack, 'hornRadius', 0.3, 4, 0.05).name('horn reach');
    combat.add(t.ramAttack, 'knockback', 0, 80, 1).name('ram knockback');
    combat.add(t.ramAttack, 'impactSpeedLoss', 0, 1, 0.05).name('ram speed loss');
    combat.add(t.ramAttack, 'assist').name('ram assist');
    const ramCone = {
      get v() { return Math.round(THREE.MathUtils.radToDeg(t.ramAttack.assistCone)); },
      set v(x: number) { t.ramAttack.assistCone = THREE.MathUtils.degToRad(x); },
    };
    combat.add(ramCone, 'v', 0, 30, 1).name('ram assist cone (°)');
    combat.add(t.ramAttack, 'assistRate', 0, 3, 0.05).name('ram assist turn (rad/s)');
    combat.add(t.bolts, 'cooldown', 0.05, 2, 0.05).name('bolt cooldown (s)');
    combat.add(t.bolts, 'damage', 1, 100, 1).name('bolt damage');
    combat.add(t.bolts, 'muzzleSpeed', 50, 1000, 10).name('bolt speed');
    combat.add(t.bolts, 'lifetime', 0.2, 5, 0.1).name('bolt lifetime (s)');
    combat.add(t.dashEffects, 'fovChange', -30, 30, 1).name('dash FOV change °');
    combat.add(t.dashEffects, 'vignetteStrength', 0, 1, 0.05).name('dash tunnel vision');
    combat.add(t.dashEffects, 'attack', 1, 60, 1).name('dash effects in (1/s)');
    combat.add(t.dashEffects, 'release', 0.5, 20, 0.5).name('dash effects out (1/s)');

    const actions = {
      copyFlightParams: () => this.copyFlightParams(t.flight),
      resetAll: () => this.gui.reset(), // back to the values the sliders started with
    };
    this.gui.add(actions, 'copyFlightParams').name('📋 copy flight params');
    this.gui.add(actions, 'resetAll').name('↺ reset to defaults');

    this.gui.hide();
    window.addEventListener('keydown', this.onKeyDown);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.gui.destroy();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code !== TOGGLE_KEY) return;
    const show = this.gui._hidden;
    this.gui.show(show);
    if (show) document.exitPointerLock(); // the sliders need a cursor
  };

  /** Copy the flight params as a TS object literal, ready to paste over DEFAULT_FLIGHT_PARAMS. */
  private copyFlightParams(flight: FlightModel): void {
    const lines = Object.entries(flight.params).map(([k, v]) => `  ${k}: ${+v.toFixed(3)},`);
    const text = `{\n${lines.join('\n')}\n}`;
    console.log(text);
    void navigator.clipboard.writeText(text);
  }
}
