import type { PoseSnapshot } from '../vision/poseTypes';
import { CALIBRATION_CONFIG as CONFIG } from './calibrationConfig';
import { calibrationThresholds, interquartileRange, isPlausibleAngle, isStable, median, partialMotionRange, quantile, validateCalibration, validatePartialMotionRange } from './calibrationMath';
import { copyCalibrationProfile, type KneeCalibrationProfile, type CalibrationProfile, type CalibrationSide,
  type CalibrationSnapshot, type CalibrationState } from './calibrationTypes';
import { PARTIAL_BEND_CONFIG as PARTIAL } from '../vision/partialBend';

interface CalibrationSample { time: number; active: number; left?: number; right?: number; partial?: number }
interface Baseline { active: number; left?: number; right?: number; iqr: number; partial?: number }
const REQUIRED_LANDMARKS = '請讓鏡頭睇到肩膊、腰部同膝頭。';

export class CalibrationController {
  private state: CalibrationState = 'IDLE';
  private message = '準備設定你舒服嘅活動幅度。';
  private samples: CalibrationSample[] = [];
  private readySamples: CalibrationSample[] = [];
  private frontalSamples: CalibrationSample[] = [];
  private sampleStarted: number | undefined;
  private stepStarted = 0;
  private lastTimestamp: number | undefined;
  private lastUpdate: number | undefined;
  private side: CalibrationSide | undefined;
  private standing: Baseline | undefined;
  private profile: CalibrationProfile | undefined;
  private failureReason: string | undefined;
  private failedStep: 'standing' | 'bend' = 'standing';
  private bendArmed = false;
  private pausedAt: number | undefined;
  private activeAngle: number | undefined;
  private partialBendSignal: number | undefined;
  private metric?: 'knee-angle' | 'partial';
  private destroyed = false;

  begin(nowMs: number): CalibrationSnapshot { return this.restart(nowMs); }

  update(pose: PoseSnapshot, nowMs: number): CalibrationSnapshot {
    this.tick(nowMs);
    if (!this.isActive() || this.pausedAt !== undefined || this.destroyed) return this.getSnapshot();
    const timestamp = pose.timestampMs;
    if (!Number.isFinite(nowMs) || !Number.isFinite(timestamp) || timestamp > nowMs
      || nowMs - timestamp > CONFIG.maxDataAgeMs
      || (this.lastTimestamp !== undefined && timestamp <= this.lastTimestamp)) {
      this.interrupt(REQUIRED_LANDMARKS);
      return this.getSnapshot();
    }
    if (this.lastTimestamp !== undefined && timestamp - this.lastTimestamp > CONFIG.maxFrameGapMs) this.interrupt();
    this.lastTimestamp = timestamp;
    this.lastUpdate = nowMs;
    if (!Number.isFinite(pose.confidence) || pose.confidence < CONFIG.confidenceThreshold
      || pose.state === 'UNKNOWN' || pose.state === 'TRACKING_LOST') {
      this.interrupt(REQUIRED_LANDMARKS);
      return this.getSnapshot();
    }
    const available = this.availableSide(pose);
    const partial = pose.partialBendSignal;
    const hasPartial = partial !== undefined && Number.isFinite(partial);
    if (!this.metric) this.metric = available ? 'knee-angle' : hasPartial ? 'partial' : undefined;
    if (this.metric === 'knee-angle' && available) this.side ??= available;
    let sample: CalibrationSample | undefined = this.metric === 'knee-angle' && available ? this.angleSample(pose, nowMs) : undefined;
    if (this.metric === 'knee-angle' && !sample && hasPartial) {
      if (this.standing?.partial !== undefined) this.standing = { ...this.standing, active: -this.standing.partial };
      else if (this.standing) {
        this.standing = undefined;
        this.bendArmed = false;
        this.stepStarted = nowMs;
      }
      this.metric = 'partial';
      this.side = undefined;
      this.interrupt();
    }
    if (this.metric === 'partial' && hasPartial) sample = { time: nowMs, active: -partial, partial };
    if (!sample) {
      this.interrupt(REQUIRED_LANDMARKS);
      return this.getSnapshot();
    }
    // Frontal flexion can shorten both projected thighs without changing the 2D knee angle.
    const frontalCandidate = this.metric === 'knee-angle' && this.bendArmed
      && this.standing?.partial !== undefined && sample.partial !== undefined
      && this.standing.active - sample.active < CONFIG.bendTriggerDrop
      && sample.partial - this.standing.partial >= PARTIAL.minimumRange;
    if (frontalCandidate) {
      this.frontalSamples.push(sample);
      if (this.frontalSamples.length > CONFIG.maximumSamples) this.frontalSamples.shift();
      const values = this.frontalSamples.map(value => value.partial!);
      if (Math.max(...values) - Math.min(...values) > PARTIAL.readySpread) this.frontalSamples = [sample];
      if (nowMs - this.frontalSamples[0].time >= CONFIG.stableReadyMs) {
        this.standing = { active: -this.standing!.partial!, partial: this.standing!.partial, iqr: 0 };
        this.metric = 'partial';
        this.side = undefined;
        this.interrupt();
        sample = { time: nowMs, active: -partial!, partial };
      }
    } else this.frontalSamples = [];
    this.activeAngle = this.metric === 'knee-angle' ? sample.active : undefined;
    this.partialBendSignal = sample.partial;
    const bending = this.standing !== undefined;
    if (bending && !this.bendArmed) {
      this.message = '去到你覺得舒服嘅位置就得，唔使蹲低。';
      return this.getSnapshot();
    }
    if (bending && this.standing!.active - sample.active < (this.metric === 'partial' ? PARTIAL.bendTrigger : CONFIG.bendTriggerDrop)) {
      this.clearWindow(false);
      this.state = 'BEND_INSTRUCTIONS';
      this.message = '慢慢屈膝，去到你覺得舒服嘅位置就得。';
      return this.getSnapshot();
    }
    if (this.state === 'STANDING_INSTRUCTIONS' || this.state === 'BEND_INSTRUCTIONS') {
      this.readySamples.push(sample);
      if (this.readySamples.length > CONFIG.maximumSamples) this.readySamples.shift();
      const values = this.readySamples.map(value => value.active);
      if (Math.max(...values) - Math.min(...values) > (this.metric === 'partial' ? PARTIAL.readySpread : CONFIG.readyMaximumSpread)) {
        this.readySamples = [sample];
        this.message = bending ? '去到舒服嘅位置，再保持一下。' : '企穩少少，再試一次。';
        return this.getSnapshot();
      }
      if (nowMs - this.readySamples[0].time < CONFIG.stableReadyMs) {
        this.message = bending ? '好，就保持呢個位置一下。' : '放鬆企好，唔使刻意用力。';
        return this.getSnapshot();
      }
      this.state = bending ? 'BEND_SAMPLING' : 'STANDING_SAMPLING';
      this.sampleStarted = nowMs;
      this.readySamples = [];
    }
    this.samples.push(sample);
    if (this.samples.length > CONFIG.maximumSamples) this.samples.shift();
    this.message = bending ? '好，就保持呢個位置一下。' : '保持一下…';
    if (this.samples.length >= CONFIG.minimumSamples && nowMs - this.sampleStarted! >= CONFIG.sampleDurationMs) this.finishWindow(nowMs);
    return this.getSnapshot();
  }

  tick(nowMs: number): CalibrationSnapshot {
    if (this.destroyed || this.pausedAt !== undefined || !this.isActive() || !Number.isFinite(nowMs)) return this.getSnapshot();
    if (nowMs - this.stepStarted >= CONFIG.stepTimeoutMs) {
      this.fail('timeout', '未設定到，我哋再試一次。');
    } else if (this.lastUpdate !== undefined && nowMs - this.lastUpdate > CONFIG.maxDataAgeMs) {
      this.interrupt(REQUIRED_LANDMARKS);
    }
    return this.getSnapshot();
  }

  startBending(nowMs: number): CalibrationSnapshot {
    if (!this.destroyed && this.state === 'BEND_INSTRUCTIONS' && this.standing && !this.bendArmed) {
      this.bendArmed = true;
      this.stepStarted = nowMs;
      this.clearWindow();
      this.message = '慢慢屈膝，去到你覺得舒服嘅位置就得。';
    }
    return this.getSnapshot();
  }

  retry(nowMs: number): CalibrationSnapshot {
    if (this.state !== 'FAILED' || this.destroyed) return this.getSnapshot();
    if (this.failedStep === 'standing') return this.restart(nowMs);
    this.state = 'BEND_INSTRUCTIONS';
    this.message = '去到你覺得舒服嘅位置就得，唔使蹲低。';
    this.failureReason = undefined;
    this.bendArmed = false;
    this.profile = undefined;
    this.stepStarted = nowMs;
    this.lastTimestamp = undefined;
    this.lastUpdate = undefined;
    this.clearWindow();
    return this.getSnapshot();
  }

  restart(nowMs: number): CalibrationSnapshot {
    if (this.destroyed) return this.getSnapshot();
    this.state = 'STANDING_INSTRUCTIONS';
    this.message = '放鬆企好，唔使刻意用力。';
    this.clearWindow();
    this.standing = undefined;
    this.side = undefined;
    this.metric = undefined;
    this.profile = undefined;
    this.failureReason = undefined;
    this.activeAngle = undefined;
    this.partialBendSignal = undefined;
    this.bendArmed = false;
    this.pausedAt = undefined;
    this.lastTimestamp = undefined;
    this.lastUpdate = undefined;
    this.stepStarted = nowMs;
    return this.getSnapshot();
  }

  pause(nowMs: number): CalibrationSnapshot {
    if (this.destroyed || this.pausedAt !== undefined) return this.getSnapshot();
    this.pausedAt = nowMs;
    if (this.isActive()) this.interrupt();
    return this.getSnapshot();
  }

  resume(nowMs: number): CalibrationSnapshot {
    if (this.destroyed || this.pausedAt === undefined) return this.getSnapshot();
    this.stepStarted += Math.max(0, nowMs - this.pausedAt);
    this.pausedAt = undefined;
    this.lastTimestamp = undefined;
    this.lastUpdate = undefined;
    return this.getSnapshot();
  }

  destroy(): void {
    this.clearWindow();
    this.standing = undefined;
    this.profile = undefined;
    this.side = undefined;
    this.activeAngle = undefined;
    this.partialBendSignal = undefined;
    this.state = 'IDLE';
    this.pausedAt = undefined;
    this.destroyed = true;
  }

  getSnapshot(): CalibrationSnapshot {
    const timeProgress = this.samples.length > 0
      ? (this.samples[this.samples.length - 1].time - this.sampleStarted!) / CONFIG.sampleDurationMs : 0;
    return {
      state: this.state,
      progress: this.state === 'COMPLETE' ? 1 : Math.max(0, Math.min(1, timeProgress, this.samples.length / CONFIG.minimumSamples)),
      message: this.message,
      profile: this.profile ? copyCalibrationProfile(this.profile) : undefined,
      failureReason: this.failureReason,
      sampleCount: this.samples.length,
      activeAngle: this.activeAngle, partialBendSignal: this.partialBendSignal, metric: this.metric,
      paused: this.pausedAt !== undefined,
      samplingSide: this.side,
      bendStarted: this.bendArmed,
    };
  }

  private isActive(): boolean {
    return ['STANDING_INSTRUCTIONS', 'STANDING_SAMPLING', 'BEND_INSTRUCTIONS', 'BEND_SAMPLING'].includes(this.state);
  }
  private availableSide(pose: PoseSnapshot): CalibrationSide | undefined {
    if (pose.trackingMode === 'partial' || !isPlausibleAngle(pose.activeKneeAngle)) return undefined;
    const left = isPlausibleAngle(pose.leftKneeAngle);
    const right = isPlausibleAngle(pose.rightKneeAngle);
    if (pose.reliableSides < 1) return undefined;
    if (left && right && pose.reliableSides < 2) return undefined;
    return left && right ? 'both' : left ? 'left' : right ? 'right' : undefined;
  }
  private angleSample(pose: PoseSnapshot, nowMs: number): CalibrationSample | undefined {
    const left = this.side !== 'right' && isPlausibleAngle(pose.leftKneeAngle) ? pose.leftKneeAngle : undefined;
    const right = this.side !== 'left' && isPlausibleAngle(pose.rightKneeAngle) ? pose.rightKneeAngle : undefined;
    if ((this.side === 'both' && (left === undefined || right === undefined))
      || (this.side === 'left' && left === undefined) || (this.side === 'right' && right === undefined)) return undefined;
    const active = left !== undefined && right !== undefined ? (left + right) / 2 : (left ?? right);
    return active === undefined || pose.trackingMode === 'partial'
      ? undefined : { time: nowMs, active, left, right, partial: pose.partialBendSignal };
  }
  private clearWindow(clearFrontal = true): void {
    this.samples = [];
    this.readySamples = [];
    if (clearFrontal) this.frontalSamples = [];
    this.sampleStarted = undefined;
  }
  private interrupt(message?: string): void {
    this.clearWindow();
    this.activeAngle = undefined;
    this.partialBendSignal = undefined;
    if (!this.isActive()) return;
    this.state = this.standing ? 'BEND_INSTRUCTIONS' : 'STANDING_INSTRUCTIONS';
    if (!this.standing) {
      this.side = undefined;
      if (this.metric === 'knee-angle') this.metric = undefined;
    }
    this.message = message ?? (this.standing ? '去到舒服嘅位置，再保持一下。' : '放鬆企好，唔使刻意用力。');
  }
  private stats(samples: CalibrationSample[]): Baseline {
    const left = samples.flatMap(sample => sample.left === undefined ? [] : [sample.left]);
    const right = samples.flatMap(sample => sample.right === undefined ? [] : [sample.right]);
    const active = samples.map(sample => sample.active);
    const partial = samples.flatMap(sample => sample.partial === undefined ? [] : [sample.partial]);
    return { active: median(active), left: left.length ? median(left) : undefined,
      right: right.length ? median(right) : undefined, iqr: interquartileRange(active),
      partial: partial.length >= CONFIG.minimumSamples && stablePartial(partial) ? median(partial) : undefined };
  }
  private finishWindow(nowMs: number): void {
    const stable = ['active', 'left', 'right'].every(key => {
      const values = this.samples.flatMap(sample => sample[key as 'active' | 'left' | 'right'] === undefined
        ? [] : [sample[key as 'active' | 'left' | 'right']!]);
      return !values.length || (this.metric === 'partial' ? stablePartial(values) : isStable(values));
    });
    if (!stable) {
      this.interrupt(this.standing ? '去到舒服嘅位置，再保持一下。' : '企穩少少，再試一次。');
      return;
    }
    const baseline = this.stats(this.samples);
    this.clearWindow();
    if (!this.standing) {
      this.standing = baseline;
      this.state = 'BEND_INSTRUCTIONS';
      this.bendArmed = false;
      this.stepStarted = nowMs;
      this.message = '去到你覺得舒服嘅位置就得，唔使蹲低。';
      return;
    }
    this.state = 'VALIDATING';
    const standing = this.standing;
    const partial = standing.partial !== undefined && baseline.partial !== undefined
      ? partialMotionRange(standing.partial, baseline.partial) : undefined;
    if (this.metric === 'partial') {
      if (!validatePartialMotionRange(partial)) {
        this.fail('partial-range-too-small', '未能分辨企直同屈膝。請用舒服幅度重試，或者使用鍵盤。');
      } else this.complete({ metric: 'partial', partial, timestamp: nowMs });
      return;
    }
    const thresholds = calibrationThresholds(standing.active, baseline.active);
    const profile: KneeCalibrationProfile = {
      ...(validatePartialMotionRange(partial) ? { partial } : {}),
      standingAngle: standing.active, bendingAngle: baseline.active, ...thresholds, timestamp: nowMs,
      leftStanding: standing.left, rightStanding: standing.right,
      leftBending: baseline.left, rightBending: baseline.right,
      leftRange: standing.left !== undefined && baseline.left !== undefined ? standing.left - baseline.left : undefined,
      rightRange: standing.right !== undefined && baseline.right !== undefined ? standing.right - baseline.right : undefined,
      standingIqr: standing.iqr, bendingIqr: baseline.iqr, reliableSide: this.side,
    };
    if (thresholds.range < CONFIG.minimumRange - CONFIG.numericAngleEpsilon && validatePartialMotionRange(partial)) {
      this.complete({ metric: 'partial', partial, timestamp: nowMs });
    } else if (thresholds.range < CONFIG.minimumRange - CONFIG.numericAngleEpsilon) {
      this.fail('range-too-small', '暫時未能穩定辨識呢個幅度，可以按舒服幅度重試或使用鍵盤，唔使勉強。');
    } else if (!validateCalibration(profile)) {
      this.fail('invalid-profile', '未設定到，我哋再試一次。');
    } else this.complete(profile);
  }
  private complete(profile: CalibrationProfile): void {
    this.profile = profile;
    this.state = 'COMPLETE';
    this.message = '之後阿兔會跟住你舒服嘅活動幅度。';
  }
  private fail(reason: string, message: string): void {
    this.failedStep = this.standing ? 'bend' : 'standing';
    this.clearWindow();
    this.profile = undefined;
    this.state = 'FAILED';
    this.failureReason = reason;
    this.message = message;
  }
}

function stablePartial(values: readonly number[]): boolean {
  return interquartileRange(values) <= PARTIAL.maximumIqr
    && quantile(values, .9) - quantile(values, .1) <= PARTIAL.maximumSpread;
}
