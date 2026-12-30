import * as THREE from 'three';
import { FlightModel } from '../src/flight/FlightModel';
import { neutralActions, type FlightActions } from '../src/input/actions';

export const DT = 1 / 60;

/** A launched flight model on a bare object, high enough that the floor never matters. */
export function launch(altitude = 200): { fm: FlightModel; obj: THREE.Object3D } {
  const obj = new THREE.Object3D();
  obj.position.set(0, altitude, 0);
  const fm = new FlightModel();
  fm.launch(obj);
  return { fm, obj };
}

/** Fly for `seconds` holding the given actions. */
export function fly(fm: FlightModel, obj: THREE.Object3D, seconds: number, actions: Partial<FlightActions> = {}): void {
  const a = { ...neutralActions(), ...actions };
  for (let i = 0; i < Math.round(seconds / DT); i++) fm.update(DT, a, obj);
}

export function forwardOf(obj: THREE.Object3D): THREE.Vector3 {
  return new THREE.Vector3(0, 0, -1).applyQuaternion(obj.quaternion);
}

export const deg = THREE.MathUtils.radToDeg;
