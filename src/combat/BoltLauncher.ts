import * as THREE from 'three';
import type { Collider } from '../world/colliders';

interface Bolt {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  age: number;
}

interface Puff {
  mesh: THREE.Mesh;
  age: number;
}

const BOLT_RADIUS = 0.4; // for collision
const PUFF_DURATION = 0.25;
const MUZZLE = new THREE.Vector3(0, -0.05, -1.0); // snout tip, in the head's local frame

/**
 * Breath weapon, bolt type: small glowing projectiles fired from the head along its
 * aim. A magazine of `maxCharges` bolts refills completely `rechargeDelay` seconds
 * after the last shot. Bolts vanish after `lifetime`, or with a puff when they hit
 * an obstacle or the ground. Meshes are pooled: nothing is created or destroyed
 * while flying.
 */
export class BoltLauncher {
  maxCharges = 3;
  /** Seconds after the last shot before the magazine refills. */
  rechargeDelay = 3;
  /** Minimum seconds between bolts while the button is held. */
  fireInterval = 0.2;
  /** Launch speed relative to the dragon (units/s); the dragon's own velocity is added. */
  muzzleSpeed = 250;
  /** Seconds a bolt flies before disappearing. */
  lifetime = 2;

  charges = this.maxCharges;

  private sinceShot = Infinity;
  private readonly scene: THREE.Scene;
  private readonly boltGeometry = new THREE.OctahedronGeometry(0.35).scale(1, 1, 3); // stretched diamond
  private readonly boltMaterial = new THREE.MeshBasicMaterial({ color: 0xffa040 }); // unlit: reads as glowing
  private readonly puffGeometry = new THREE.IcosahedronGeometry(1, 0);
  private readonly puffMaterial = new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true });
  private readonly active: Bolt[] = [];
  private readonly spareBolts: Bolt[] = [];
  private readonly puffs: Puff[] = [];
  private readonly sparePuffs: Puff[] = [];
  private readonly normal = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /** Seconds until the magazine refills (0 when full). */
  get rechargeLeft(): number {
    return this.charges === this.maxCharges ? 0 : Math.max(0, this.rechargeDelay - this.sinceShot);
  }

  /**
   * @param wantFire fire button held
   * @param head the object bolts come out of, pointing along its local -Z
   * @param carrierVelocity velocity of the dragon, added to each bolt
   */
  update(dt: number, wantFire: boolean, head: THREE.Object3D, carrierVelocity: THREE.Vector3, colliders: readonly Collider[]): void {
    this.sinceShot += dt;
    if (this.sinceShot >= this.rechargeDelay) this.charges = this.maxCharges;
    this.charges = Math.min(this.charges, this.maxCharges); // in case maxCharges was lowered while tuning

    if (wantFire && this.charges > 0 && this.sinceShot >= this.fireInterval) {
      this.launch(head, carrierVelocity);
      this.charges--;
      this.sinceShot = 0;
    }

    this.updateBolts(dt, colliders);
    this.updatePuffs(dt);
  }

  private launch(head: THREE.Object3D, carrierVelocity: THREE.Vector3): void {
    head.updateWorldMatrix(true, false); // the head was just re-aimed this frame
    const bolt = this.spareBolts.pop() ?? this.newBolt();
    head.localToWorld(bolt.mesh.position.copy(MUZZLE));
    head.getWorldQuaternion(bolt.mesh.quaternion);
    this.direction.set(0, 0, -1).applyQuaternion(bolt.mesh.quaternion);
    bolt.velocity.copy(this.direction).multiplyScalar(this.muzzleSpeed).add(carrierVelocity);
    bolt.age = 0;
    this.scene.add(bolt.mesh);
    this.active.push(bolt);
  }

  private updateBolts(dt: number, colliders: readonly Collider[]): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const bolt = this.active[i];
      bolt.age += dt;
      const p = bolt.mesh.position.addScaledVector(bolt.velocity, dt);

      let hit = p.y < 0;
      for (let c = 0; !hit && c < colliders.length; c++) {
        hit = colliders[c].resolveSphere(p, BOLT_RADIUS, this.normal) > 0;
      }

      if (hit || bolt.age > this.lifetime) {
        if (hit) this.spawnPuff(p);
        this.scene.remove(bolt.mesh);
        this.active.splice(i, 1);
        this.spareBolts.push(bolt);
      }
    }
  }

  private spawnPuff(at: THREE.Vector3): void {
    const puff = this.sparePuffs.pop() ?? { mesh: new THREE.Mesh(this.puffGeometry, this.puffMaterial.clone()), age: 0 };
    puff.mesh.position.copy(at);
    puff.age = 0;
    this.scene.add(puff.mesh);
    this.puffs.push(puff);
  }

  private updatePuffs(dt: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const puff = this.puffs[i];
      puff.age += dt;
      const t = puff.age / PUFF_DURATION; // 0 → 1
      puff.mesh.scale.setScalar(0.5 + 3 * t);
      (puff.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      if (t >= 1) {
        this.scene.remove(puff.mesh);
        this.puffs.splice(i, 1);
        this.sparePuffs.push(puff);
      }
    }
  }

  private newBolt(): Bolt {
    return { mesh: new THREE.Mesh(this.boltGeometry, this.boltMaterial), velocity: new THREE.Vector3(), age: 0 };
  }
}
