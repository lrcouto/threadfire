/**
 * The aim reticle at the screen center (where the camera looks, so where bolts go).
 * States: `on-target` (aim assist has the target: a bolt fired now goes to it) and
 * `out-of-reach` (the neck can't turn far enough to fire where you're looking).
 */
export class Reticle {
  private readonly ring: HTMLDivElement;

  constructor(container: HTMLElement) {
    this.ring = document.createElement('div');
    this.ring.className = 'reticle';
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const bracket = document.createElement('i');
      bracket.className = corner;
      this.ring.appendChild(bracket);
    }
    container.appendChild(this.ring);
  }

  update(onTarget: boolean, inReach: boolean): void {
    this.ring.classList.toggle('on-target', onTarget && inReach);
    this.ring.classList.toggle('out-of-reach', !inReach);
  }
}
