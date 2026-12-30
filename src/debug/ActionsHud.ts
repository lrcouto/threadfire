import type { FlightActions } from '../input/actions';

/**
 * Debug overlay in the top-left corner: the current FlightActions plus any
 * extra labelled values (speed, altitude...).
 */
export class ActionsHud {
  private readonly el: HTMLPreElement;

  constructor(container: HTMLElement) {
    this.el = document.createElement('pre');
    this.el.className = 'debug-hud';
    container.appendChild(this.el);
  }

  show(a: FlightActions, extra: Record<string, string> = {}): void {
    const n = (v: number) => (v >= 0 ? ' ' : '') + v.toFixed(2);
    let text =
      `pitch    ${n(a.pitch)}\n` +
      `roll     ${n(a.roll)}\n` +
      `yaw      ${n(a.yaw)}\n` +
      `throttle ${n(a.throttle)}\n` +
      `fire     ${a.fire ? 'YES' : ' no'}\n` +
      `ram      ${a.ram ? 'YES' : ' no'}`;
    for (const [label, value] of Object.entries(extra)) {
      text += `\n${label.padEnd(8)} ${value}`;
    }
    this.el.textContent = text;
  }
}
