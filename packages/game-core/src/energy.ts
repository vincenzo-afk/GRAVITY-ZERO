import type { GravityConfig } from '@gz/config';

/** The regenerating resource and lockout that limit gravity shifts. */
export class GravityEnergy {
  value: number;
  cooldown = 0;
  constructor(
    private cfg: GravityConfig,
    private regenScale = 1,
    public infinite = false,
  ) {
    this.value = cfg.energyCapacity;
  }
  get fraction() {
    return this.value / this.cfg.energyCapacity;
  }
  get ready() {
    return this.cooldown <= 0 && (this.infinite || this.value >= this.cfg.shiftEnergyCost);
  }
  spend(): boolean {
    if (!this.ready) return false;
    if (!this.infinite) this.value -= this.cfg.shiftEnergyCost;
    this.cooldown = this.cfg.shiftCooldownMs / 1000;
    return true;
  }
  add(amount: number) {
    this.value = Math.min(this.cfg.energyCapacity, this.value + amount);
  }
  update(dt: number, shifting: boolean) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!shifting) this.add(this.cfg.energyRegenerationRate * this.regenScale * dt);
  }
}
