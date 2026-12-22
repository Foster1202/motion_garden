import { BERRY_CONFIG as C, footInTrunk, type BerrySide, type FootPoint, type TreeTrunkHitZone } from './berryConfig';
export type BerryState = 'READY' | 'MOVING' | 'LEG_EXTENDING' | 'TREE_HIT' | 'BERRIES_FALLING' | 'RECOVERY' | 'COMPLETE';
export interface BerryRoundInput {
  left: number; right: number; feet: Record<BerrySide, FootPoint>; reliable: boolean; rootX: number;
  legReliable?: Record<BerrySide, boolean>;
}
export interface BerryContact {
  kind: 'harvest' | 'wrong-tree' | 'practice-hit' | 'practised';
  side: BerrySide;
}
export class BerryKickRound {
  readonly counts = { left: 0, right: 0 };
  private readonly armed = { left: false, right: false };
  private readonly nextHit = { left: 0, right: 0 };
  private clock = 0;
  private practiceState: 'reach' | 'retract' | null;
  get practice() { return this.practiceState; }
  get untimed() { return this.durationMs === Infinity; }
  private lastHitAt = -Infinity;
  private isPaused = false;
  private currentTarget: BerrySide;
  private targetStreak = 1;
  readonly durationMs: number;
  state: BerryState = 'READY';
  constructor(readonly zones: Record<BerrySide, TreeTrunkHitZone>, durationSeconds: number | 'free' = C.defaultDurationSeconds,
    private readonly random: () => number = Math.random, practice = false) {
    const duration = C.durationOptions.find(option => option === durationSeconds) ?? C.defaultDurationSeconds;
    this.durationMs = durationSeconds === 'free' ? Infinity : duration * 1000;
    this.practiceState = practice ? 'reach' : null;
    this.currentTarget = this.random() < .5 ? 'left' : 'right';
  }
  get needsRetraction() { return !this.armed[this.target]; }
  get target() { return this.currentTarget; }
  get score() { return (this.counts.left + this.counts.right) * C.berriesPerHit; }
  get animationMs() { return this.clock; }
  get elapsedMs() { return this.practice ? 0 : this.clock; }
  get remainingMs() { return this.durationMs - this.elapsedMs; }
  get complete() { return this.state === 'COMPLETE'; }
  endPractice() {
    if (!this.practice) return;
    this.practiceState = null;
    this.clock = 0;
    this.lastHitAt = -Infinity;
    this.nextHit.left = this.nextHit.right = 0;
    this.armed.left = this.armed.right = false;
    this.state = 'READY';
  }
  finish() {
    this.state = 'COMPLETE';
    this.armed.left = this.armed.right = false;
  }
  get paused() { return this.isPaused; }
  set paused(value: boolean) {
    if (this.complete || this.isPaused === value) return;
    this.isPaused = value;
    this.armed.left = this.armed.right = false;
  }
  update(deltaMs: number, input: BerryRoundInput): BerryContact | undefined {
    if (this.paused || this.complete) return undefined;
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
      this.armed.left = this.armed.right = false; return undefined;
    }
    this.clock = this.practice ? this.clock + deltaMs : Math.min(this.durationMs, this.clock + deltaMs);
    if (this.remainingMs === 0) {
      this.finish();
      return undefined;
    }
    if (![input.left, input.right, input.rootX].every(Number.isFinite)
      || input.left < 0 || input.left > 1 || input.right < 0 || input.right > 1) {
      this.armed.left = this.armed.right = false; return undefined;
    }
    if (!input.reliable) { this.armed.left = this.armed.right = false; return undefined; }
    if (input.legReliable?.left === false) this.armed.left = false;
    if (input.legReliable?.right === false) this.armed.right = false;
    if (this.practice === 'retract') {
      if (input.legReliable?.[this.target] !== false && input[this.target] <= C.retractThreshold
        && this.clock - this.lastHitAt >= 1700) {
        this.endPractice();
        return { kind: 'practised', side: this.target };
      }
      return;
    }
    for (const side of ['left', 'right'] as const) {
      if (input.legReliable?.[side] === false) continue;
      if (input[side] <= C.retractThreshold) this.armed[side] = true;
      const correctPosition = side === 'left' ? input.rootX < 720 : input.rootX > 880;
      if (this.armed[side] && input[side] >= C.extensionThreshold
        && this.clock >= this.nextHit[side] && correctPosition && footInTrunk(input.feet[side], this.zones[side])) {
        this.armed[side] = false; this.nextHit[side] = this.clock + C.cooldownMs;
        if (side !== this.target) {
          this.state = 'RECOVERY';
          return { kind: 'wrong-tree', side };
        }
        this.lastHitAt = this.clock; this.state = 'TREE_HIT';
        if (this.practice) {
          this.practiceState = 'retract';
          return { kind: 'practice-hit', side };
        }
        this.counts[side]++;
        this.advanceTarget();
        return { kind: 'harvest', side };
      }
    }
    const elapsed = this.clock - this.lastHitAt;
    this.state = elapsed < 900 ? 'BERRIES_FALLING' : elapsed < 1100 ? 'RECOVERY'
      : Math.max(input.left, input.right) > C.retractThreshold ? 'LEG_EXTENDING'
        : Math.abs(input.rootX - 800) > 30 ? 'MOVING' : 'READY';
    return undefined;
  }
  private advanceTarget() {
    let next: BerrySide;
    if (this.targetStreak >= C.maxTargetStreak) next = this.target === 'left' ? 'right' : 'left';
    else next = this.random() < .5 ? 'left' : 'right';
    this.targetStreak = next === this.target ? this.targetStreak + 1 : 1;
    this.currentTarget = next;
  }
  snapshot() { return { score: this.score, counts: { ...this.counts }, state: this.state, paused: this.paused,
    armed: { ...this.armed }, practice: this.practice, untimed: this.untimed, clock: this.elapsedMs, durationMs: this.durationMs, elapsedMs: this.elapsedMs,
    remainingMs: this.remainingMs, complete: this.complete, target: this.target }; }
}
