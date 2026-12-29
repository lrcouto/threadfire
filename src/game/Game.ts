import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ActionsHud } from '../debug/ActionsHud';
import { Dragon } from '../entities/Dragon';
import { KeyboardInput } from '../input/KeyboardInput';

/**
 * Owns the renderer, scene, camera and frame loop.
 * Each frame: update(dt) advances the game state, then render() draws it.
 */
export class Game {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  private readonly timer = new THREE.Timer();
  private readonly controls: OrbitControls; // debug camera; replaced by a follow camera in task 1.5
  private readonly dragon = new Dragon();
  private readonly input = new KeyboardInput();
  private readonly hud: ActionsHud;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 100);
    this.camera.position.set(5, 4, 7);

    this.scene.background = new THREE.Color(0x202025);
    this.addLights();
    this.addDebugHelpers();

    this.dragon.root.position.y = 2;
    this.dragon.root.add(new THREE.AxesHelper(1.5)); // child, so it shows the dragon's local axes
    this.scene.add(this.dragon.root);

    // OrbitControls owns the camera's orientation: aim it through controls.target.
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.dragon.root.position);
    this.controls.enableDamping = true; // needs controls.update() every frame
    this.controls.update();

    this.hud = new ActionsHud(container);

    window.addEventListener('resize', this.onResize);
  }

  start(): void {
    this.renderer.setAnimationLoop((timestamp) => this.frame(timestamp));
  }

  private frame(timestamp: number): void {
    this.timer.update(timestamp);
    const dt = this.timer.getDelta(); // seconds since last frame
    this.update(dt);
    this.render();
  }

  private update(dt: number): void {
    this.input.update(dt);
    const a = this.input.actions;
    this.hud.show(a);

    // Temporary until the flight model (task 1.4): turn the dragon in place.
    // rotateX/Y/Z turn around the object's own (local) axes. Forward is -Z, so:
    // +X rotation = nose up, -Z rotation = roll right, -Y rotation = yaw right.
    const turnRate = 2; // radians per second at full input
    const d = this.dragon.root;
    d.rotateX(a.pitch * turnRate * dt);
    d.rotateZ(-a.roll * turnRate * dt);
    d.rotateY(-a.yaw * turnRate * dt);

    this.controls.update();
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

  private addLights(): void {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(3, 4, 5);
    this.scene.add(sun);
  }

  private addDebugHelpers(): void {
    // Y-up, right-handed; axes are X red, Y green, Z blue.
    this.scene.add(new THREE.GridHelper(10, 10));
    this.scene.add(new THREE.AxesHelper(2));
  }
}
