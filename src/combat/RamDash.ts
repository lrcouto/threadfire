/**
 * Ram ability: a forward burst of speed on the ram button, then a cooldown.
 * Only decides *when* to dash; the flight model applies it, toward the aim point.
 * Hits are `RamAttack`'s.
 */
export class RamDash {
  /** Seconds between dashes. */
  cooldown = 3;
  /** Extra speed during a dash (units/s). */
  dashSpeed = 80;
  /** Seconds the extra speed is held before it eases off: longer = the dash goes further. */
  dashDuration = 0.3;
  /** The dash heads toward the aim point, turning the body by at most this (radians). */
  maxTurn = Math.PI / 2;

  private remaining = 0;
  private wasHeld = false;

  /** Seconds until the next dash is possible (0 = ready). */
  get cooldownLeft(): number {
    return this.remaining;
  }

  /** Call every frame with the ram button state. Returns true on the frame a dash starts. */
  update(dt: number, held: boolean): boolean {
    this.remaining = Math.max(0, this.remaining - dt);
    const pressed = held && !this.wasHeld; // one dash per press, not per frame held
    this.wasHeld = held;
    if (!pressed || this.remaining > 0) return false;
    this.remaining = this.cooldown;
    return true;
  }
}
