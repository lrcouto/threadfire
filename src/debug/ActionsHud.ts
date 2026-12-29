import type { FlightActions } from '../input/actions';

/** Debug overlay that prints the current FlightActions in the top-left corner. */
export class ActionsHud {
  private readonly el: HTMLPreElement;

  constructor(container: HTMLElement) {
    this.el = document.createElement('pre');
    this.el.className = 'debug-hud';
    container.appendChild(this.el);
  }

  show(a: FlightActions): void {
    const n = (v: number) => (v >= 0 ? ' ' : '') + v.toFixed(2);
    this.el.textContent =
      `pitch    ${n(a.pitch)}\n` +
      `roll     ${n(a.roll)}\n` +
      `yaw      ${n(a.yaw)}\n` +
      `throttle ${n(a.throttle)}\n` +
      `fire     ${a.fire ? 'YES' : ' no'}`;
  }
}
