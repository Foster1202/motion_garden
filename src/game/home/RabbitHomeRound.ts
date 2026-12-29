import type { GameSettings } from '../settings/gameSettings';

export type HomeFoot = 'left' | 'right';
export type HomeLane = -1 | 0 | 1;

export const HOME_END = 120;
export const HOME_STEP_GAP_MS = 200;
const LANTERN_PERCENTAGES = [15, 40, 65, 90] as const;
const HOME_STAGES = [
  { start: 0, name: '森林小徑' },
  { start: 40, name: '小溪與木橋' },
  { start: 82, name: '星光歸途' },
] as const;

export interface HomeGate {
  at: number;
  lane: -1 | 1;
}

export const HOME_GATES: readonly HomeGate[] = [{ at: 50, lane: -1 }, { at: 74, lane: 1 }];

export interface HomeStep {
  lantern: boolean;
  crossing: boolean;
  newStage: boolean;
  arrived: boolean;
}

export class RabbitHomeRound {
  private progress = 0;
  private path: HomeLane = 0;
  private lightCount = 0;
  private acceptedFoot: HomeFoot | null = null;
  private acceptedAt = -Infinity;
  private acceptedInputAt = -Infinity;
  private elapsed = 0;
  private waitingAtGate = false;

  readonly lanternSteps: number[];
  readonly stages: { start: number; name: string }[];
  readonly gates: HomeGate[];

  constructor(readonly end: GameSettings['homeSteps'] = HOME_END) {
    const scale = end / HOME_END;
    this.lanternSteps = LANTERN_PERCENTAGES.map(percent => Math.round(end * percent / 100));
    this.stages = HOME_STAGES.map(({ name, start }) => ({ name, start: Math.round(start * scale) }));
    this.gates = HOME_GATES.map(({ lane, at }) => ({ lane, at: Math.round(at * scale) }));
  }

  get distance() { return this.progress; }
  get lane() { return this.path; }
  get lanterns() { return this.lightCount; }
  get lastFoot() { return this.acceptedFoot; }
  get timeMs() { return this.elapsed; }
  get sinceStepMs() { return this.elapsed - this.acceptedAt; }
  get arrived() { return this.progress === this.end; }
  get blocked() { return this.waitingAtGate; }
  get stageIndex() { return this.progress >= this.stages[2].start ? 2 : this.progress >= this.stages[1].start ? 1 : 0; }
  get nextGate() { return this.gates.find(gate => gate.at > this.progress) ?? null; }

  get approachingGate() {
    const gate = this.nextGate;
    return gate && gate.at - this.progress <= 8 ? gate : null;
  }
  get resting() { return this.progress > 0 && !this.arrived && this.sinceStepMs >= 3000; }

  advanceTime(deltaMs: number): void {
    if (Number.isFinite(deltaMs) && deltaMs > 0) this.elapsed += deltaMs;
  }

  selectLane(lane: HomeLane): void {
    if (this.arrived) return;
    this.path = lane;
    if (lane === this.nextGate?.lane) this.waitingAtGate = false;
  }

  takeStep(foot: HomeFoot, inputTimeMs = this.elapsed): HomeStep | null {
    if (this.arrived || this.acceptedFoot === foot || !Number.isFinite(inputTimeMs)
      || inputTimeMs - this.acceptedInputAt < HOME_STEP_GAP_MS) return null;
    const nextDistance = this.progress + 1;
    const gate = this.nextGate;
    const crossing = nextDistance === gate?.at;
    if (crossing && this.path !== gate.lane) {
      this.waitingAtGate = true;
      return null;
    }
    const oldStage = this.stageIndex;
    this.progress = nextDistance;
    this.acceptedFoot = foot;
    this.acceptedAt = this.elapsed;
    this.acceptedInputAt = inputTimeMs;
    const lantern = this.lanternSteps.includes(this.progress);
    if (lantern) this.lightCount++;
    return { lantern, crossing, newStage: this.stageIndex !== oldStage, arrived: this.arrived };
  }
}
