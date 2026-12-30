import { neutralActions, type ActionSource, type FlightActions } from './actions';

/** MouseEvent.button values. */
const LEFT = 0;
const RIGHT = 2;

/**
 * Mouse buttons → FlightActions: left = fire, right = ram.
 * Buttons only count while the mouse is captured (pointer lock on `element`), so the
 * click that captures the mouse doesn't fire. Mouse movement is handled by AimCamera.
 */
export class MouseInput implements ActionSource {
  readonly actions: FlightActions = neutralActions();

  private readonly element: HTMLElement;
  private readonly held = new Set<number>();

  constructor(element: HTMLElement) {
    this.element = element;
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('pointerlockchange', this.onLockChange);
    // Right button is ram, so the browser's context menu must not open.
    element.addEventListener('contextmenu', this.onContextMenu);
  }

  update(): void {
    this.actions.fire = this.held.has(LEFT);
    this.actions.ram = this.held.has(RIGHT);
  }

  dispose(): void {
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    this.element.removeEventListener('contextmenu', this.onContextMenu);
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.element;
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (this.locked) this.held.add(e.button);
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.held.delete(e.button);
  };

  // Releasing the mouse (Esc) mid-press would otherwise leave the button "held".
  private onLockChange = (): void => {
    if (!this.locked) this.held.clear();
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };
}
