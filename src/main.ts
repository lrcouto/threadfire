import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import './style.css';

// 1. Scene: the container for everything that gets drawn.
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202025);

// 2. Camera: field of view (degrees), aspect ratio, near and far clipping planes.
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(2, 2, 4);

// 3. Renderer: draws the scene from the camera's point of view onto a <canvas>.
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

// 4. Mesh = geometry (the shape) + material (how its surface looks).
const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0xff7a3d }),
);
cube.position.y = 0.5; // sit on the grid instead of straddling it
scene.add(cube);

// Debug helpers. Three.js is Y-up and right-handed; the axes are X red, Y green, Z blue.
scene.add(new THREE.GridHelper(10, 10)); // 10x10 units on the XZ plane, 1-unit cells
scene.add(new THREE.AxesHelper(2));

// Camera controls: left-drag orbits, right-drag pans, wheel zooms.
// OrbitControls owns the camera's orientation (it calls lookAt on its target
// every update), so set the target here instead of calling camera.lookAt.
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(cube.position);
controls.enableDamping = true; // inertia; needs controls.update() every frame
controls.update();

// 5. Lights: MeshStandardMaterial is black without them.
scene.add(new THREE.AmbientLight(0xffffff, 0.4)); // soft light from everywhere
const sun = new THREE.DirectionalLight(0xffffff, 2); // parallel rays, like sunlight
sun.position.set(3, 4, 5);
scene.add(sun);

// Keep the aspect ratio right when the window changes size.
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// 6. Animation loop: runs once per frame. The timer gives seconds since the
// last frame, so the spin speed doesn't depend on the monitor's refresh rate.
const timer = new THREE.Timer();

renderer.setAnimationLoop((timestamp) => {
  timer.update(timestamp);
  const dt = timer.getDelta();

  cube.rotation.x += 0.5 * dt; // radians per second
  cube.rotation.y += 1.0 * dt;

  controls.update();
  renderer.render(scene, camera);
});
