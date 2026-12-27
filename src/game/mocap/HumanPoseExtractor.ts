import { MathUtils, Vector3 } from 'three';
import { LegExtensionDetector, type BerryMotionSample } from './LegExtensionDetector';
import { validateMotionRange } from '../settings/motionRange';
import type { CalibrationProfile } from '../calibration/calibrationTypes';
import { calculateAngle, imagePoint, landmarkConfidence } from '../vision/poseMath';
import { observePartialBend } from '../vision/partialBend';
import type { PoseFrame, PoseLandmark, PoseSnapshot } from '../vision/poseTypes';
import { MOCAP_CONFIG as CONFIG } from './mocapConfig';

/** Raw camera coordinates before CSS mirroring, with optional qualitative monocular depth. */
export interface HumanPose {
  leftArmElevation?: number;
  rightArmElevation?: number;
  leftArmPlane?: number;
  rightArmPlane?: number;
  leftElbowBend?: number;
  rightElbowBend?: number;
  leftArmProjectedElevation?: number;
  rightArmProjectedElevation?: number;
  leftElbowProjectedBend?: number;
  rightElbowProjectedBend?: number;
  leftArmProjectedLength?: number;
  rightArmProjectedLength?: number;
  leftArmConfidence: number;
  rightArmConfidence: number;
  torsoLean: number;
  torsoForward?: number;
  headYaw?: number;
  headPitch?: number;
  activeKneeAngle?: number;
  rawKneeAngle?: number;
  estimatedBendAmount?: number;
  centerX: number;
  bodyScale: number;
  torsoScale?: number;
  trackingConfidence: number;
  timestampMs: number;
}

export interface ArmReachPose {
  leftRaise: number | null;
  rightRaise: number | null;
  centerX: number;
  shoulderWidth: number;
  torsoHeight: number;
  torsoLean: number;
  orientation: number;
  trackingConfidence: number;
  timestampMs: number;
}

export class HumanPoseExtractor {
  private readonly legDetector = new LegExtensionDetector();
  private rejection?: string;
  get lastRejection(): string | undefined { return this.rejection; }
  private reject(reason: string): undefined { this.rejection = reason; return undefined; }
  constructor(private readonly allowInwardArms = false, private readonly shoulderOnly = false) {}

  extractLegMotion(frame: PoseFrame): BerryMotionSample { return this.legDetector.update(frame); }
  resetLegMotion(): void { this.legDetector.reset('camera-start'); }
  suspendLegMotion(reason: 'paused' | 'stale'): BerryMotionSample { return this.legDetector.interrupt(reason); }
  get hasLegMotionReference() { return this.legDetector.hasReference; }
  legMotionSnapshot() { return this.legDetector.snapshot(); }

  /** Projected torso and wrist heights for reaching games with rigid arms. */
  extractArmReach(frame: PoseFrame, threshold: number = CONFIG.confidenceThreshold): ArmReachPose | undefined {
    const { landmarks: points, timestampMs } = frame;
    const width = frame.imageWidth ?? 1;
    const height = frame.imageHeight ?? 1;
    if (!points || !Number.isFinite(timestampMs) || timestampMs < 0 || !(threshold > 0 && threshold <= 1)
      || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return;

    const confidence = Math.min(...[11, 12, 23, 24].map(index => landmarkConfidence(points[index])));
    if (confidence < threshold) return;
    const [leftShoulder, rightShoulder, leftHip, rightHip] = [11, 12, 23, 24].map(index => points[index]);
    const aspect = width / height;
    const shoulderX = (leftShoulder.x + rightShoulder.x) / 2;
    const hipX = (leftHip.x + rightHip.x) / 2;
    const shoulderSpan = leftShoulder.x - rightShoulder.x;
    const hipSpan = leftHip.x - rightHip.x;
    const torsoHeight = (leftHip.y + rightHip.y - leftShoulder.y - rightShoulder.y) / 2;
    const torsoLean = MathUtils.radToDeg(Math.atan2((shoulderX - hipX) * aspect, torsoHeight));
    if (torsoHeight < .055 || Math.abs(torsoLean) > 45 || Math.sign(shoulderSpan) !== Math.sign(hipSpan)
      || Math.abs(shoulderSpan) * aspect < torsoHeight * .20 || Math.abs(hipSpan) * aspect < torsoHeight * .12) return;

    const wristRaise = (shoulder: PoseLandmark, wrist: PoseLandmark | undefined): number | null => {
      if (!wrist || landmarkConfidence(wrist) < threshold) return null;
      const drop = (wrist.y - shoulder.y) / torsoHeight;
      const lateral = (wrist.x - shoulder.x) * aspect / torsoHeight;
      if (Math.hypot(drop, lateral) > 2.2) return null;
      return MathUtils.clamp(1 - drop * 1.7, 0, 1);
    };
    return {
      leftRaise: wristRaise(leftShoulder, points[15]), rightRaise: wristRaise(rightShoulder, points[16]),
      centerX: (hipX * 3 + shoulderX) / 4, shoulderWidth: Math.abs(shoulderSpan), torsoHeight, torsoLean,
      orientation: Math.sign(shoulderSpan), trackingConfidence: confidence, timestampMs,
    };
  }

  extract(frame: PoseFrame, pose: PoseSnapshot, profile: CalibrationProfile): HumanPose | undefined {
    this.rejection = undefined;
    if (!validateMotionRange(profile)) return this.reject('invalid-calibration');
    if (!Number.isFinite(frame.timestampMs) || frame.timestampMs < 0) return this.reject('invalid-frame-timestamp');
    if (pose.timestampMs !== frame.timestampMs) return this.reject('mismatched-pose-timestamp');
    if (pose.state === 'TRACKING_LOST' || pose.state === 'UNKNOWN') {
      return this.reject(`classifier-${pose.state}${pose.reason ? ` (${pose.reason})` : ''}`);
    }
    if (!Number.isFinite(pose.confidence) || pose.confidence < CONFIG.confidenceThreshold) {
      return this.reject(`pose-confidence ${pose.confidence} < ${CONFIG.confidenceThreshold}`);
    }
    const points = frame.landmarks;
    const width = frame.imageWidth ?? 1;
    const height = frame.imageHeight ?? 1;
    if (!points || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return this.reject('missing-landmarks-or-image-size');
    const confidence = (indices: readonly number[]) => Math.min(...indices.map(i => landmarkConfidence(points[i])));
    const torsoConfidence = confidence([11, 12, 23, 24]);
    if (torsoConfidence < CONFIG.confidenceThreshold) return this.reject(`torso-confidence ${torsoConfidence} < ${CONFIG.confidenceThreshold}`);
    let kneeConfidence: number;
    let knee: number | undefined;
    let rawKneeAngle: number | undefined;
    let estimatedBendAmount: number | undefined;
    if (pose.trackingMode === 'partial') {
      kneeConfidence = observePartialBend(points, width, height)?.confidence ?? 0;
      estimatedBendAmount = pose.estimatedBendAmount;
      if (!profile.partial || kneeConfidence < CONFIG.confidenceThreshold
        || typeof estimatedBendAmount !== 'number' || !Number.isFinite(estimatedBendAmount)
        || estimatedBendAmount < 0 || estimatedBendAmount > 1) return this.reject('partial-bend-unreliable');
    } else {
      if (profile.metric === 'partial') return this.reject('partial-profile-requires-estimate');
      const selected = profile.reliableSide === 'left' ? ['left'] as const
        : profile.reliableSide === 'right' ? ['right'] as const
          : profile.reliableSide === 'both' ? ['left', 'right'] as const
            : (['left', 'right'] as const).filter(side => (side === 'left' ? pose.leftKneeAngle : pose.rightKneeAngle) !== undefined);
      if (!selected.length || pose.reliableSides !== selected.length) return this.reject('calibrated-leg-cohort-unreliable');
      let smoothedSum = 0;
      let rawSum = 0;
      let confidenceMin = 1;
      for (const side of selected) {
        const indices = side === 'left' ? [23, 25, 27] : [24, 26, 28];
        const value = side === 'left' ? pose.leftKneeAngle : pose.rightKneeAngle;
        const currentConfidence = confidence(indices);
        if (currentConfidence < CONFIG.confidenceThreshold || value === undefined || !Number.isFinite(value)
          || value < 0 || value > 180) return this.reject(`${side}-knee-confidence ${currentConfidence} (min ${CONFIG.confidenceThreshold}), angle ${value}`);
        const raw = calculateAngle(imagePoint(points[indices[0]], width, height), imagePoint(points[indices[1]], width, height),
          imagePoint(points[indices[2]], width, height));
        if (raw === undefined) return this.reject(`${side}-knee-degenerate-geometry`);
        rawSum += raw;
        smoothedSum += value;
        confidenceMin = Math.min(confidenceMin, currentConfidence);
      }
      knee = pose.activeKneeAngle;
      rawKneeAngle = rawSum / selected.length;
      const cohortMean = smoothedSum / selected.length;
      if (knee === undefined || !Number.isFinite(knee) || Math.abs(knee - cohortMean) > 1e-5) return this.reject('fused-knee-cohort-mismatch');
      kneeConfidence = confidenceMin;
    }
    const mean = (a: PoseLandmark, b: PoseLandmark) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const shoulders = mean(points[11], points[12]);
    const hips = mean(points[23], points[24]);
    const depthAvailable = [11, 12, 23, 24].every(index => Number.isFinite(points[index].z));
    const torsoDown = new Vector3((hips.x - shoulders.x) * width, (hips.y - shoulders.y) * height,
      depthAvailable ? ((points[23].z! + points[24].z!) - (points[11].z! + points[12].z!)) * width / 2 : 0);
    const torsoLength = torsoDown.length();
    const down = torsoDown.clone().normalize();
    const sideways = new Vector3(down.y, -down.x, 0).normalize();
    const forward = down.clone().cross(sideways).normalize();
    const shoulderWidth = Math.hypot((points[11].x - points[12].x) * width,
      (points[11].y - points[12].y) * height);
    const projectedTorsoLength = Math.hypot(torsoDown.x, torsoDown.y);
    if (torsoDown.y <= 0 || projectedTorsoLength < height * 0.02 || shoulderWidth < width * 0.025) return this.reject('torso-degenerate-geometry');
    const projectedDown = new Vector3(torsoDown.x, torsoDown.y, 0).normalize();
    const arm = (shoulderIndex: number, elbowIndex: number, wristIndex: number) => {
      const requiredIndices = this.shoulderOnly ? [shoulderIndex, elbowIndex] : [shoulderIndex, elbowIndex, wristIndex];
      const armConfidence = confidence(requiredIndices);
      if (armConfidence < CONFIG.confidenceThreshold) return { confidence: 0 };
      const useDepth = depthAvailable && requiredIndices.every(index => Number.isFinite(points[index].z));
      const point = (index: number) => new Vector3(points[index].x * width, points[index].y * height,
        useDepth ? points[index].z! * width : 0);
      const upper = point(elbowIndex).sub(point(shoulderIndex));
      const lower = this.shoulderOnly ? undefined : point(wristIndex).sub(point(elbowIndex));
      if (upper.length() < torsoLength * 0.05 || (lower && lower.length() < torsoLength * 0.05)) return { confidence: 0 };
      const armDown = useDepth ? down : new Vector3(torsoDown.x, torsoDown.y, 0).normalize();
      const elevation = MathUtils.radToDeg(upper.angleTo(armDown));
      // Normalized landmark z uses image-width scale, and is only a bounded visual cue.
      const forwardReach = useDepth ? Math.max(0, upper.dot(forward)) : 0;
      let plane = forwardReach > torsoLength * 0.03
        ? MathUtils.radToDeg(Math.atan2(forwardReach, Math.abs(upper.dot(sideways)))) : 0;
      if (this.allowInwardArms && !this.shoulderOnly) {
        const shoulderSide = new Vector3((points[shoulderIndex].x - shoulders.x) * width,
          (points[shoulderIndex].y - shoulders.y) * height, 0).dot(sideways);
        const outward = upper.dot(sideways) * Math.sign(shoulderSide);
        // Preserve anatomical identity while retaining the sign of inward movement.
        plane = MathUtils.radToDeg(Math.atan2(forwardReach, outward));
      }
      const projectedUpper = new Vector3(upper.x, upper.y, 0);
      const projectedLower = lower && new Vector3(lower.x, lower.y, 0);
      const projectedLength = projectedUpper.length() / projectedTorsoLength;
      const projectedElevation = projectedLength >= .05
        ? MathUtils.radToDeg(projectedUpper.angleTo(projectedDown)) : undefined;
      const projectedBend = this.shoulderOnly ? 0
        : projectedLength >= .05 && projectedLower && projectedLower.length() >= projectedTorsoLength * .05
          ? MathUtils.radToDeg(projectedUpper.angleTo(projectedLower)) : undefined;
      return { elevation, plane, bend: lower ? MathUtils.radToDeg(upper.angleTo(lower)) : 0, confidence: armConfidence,
        projectedElevation, projectedBend, projectedLength };
    };
    // Anatomical IDs remain unchanged by the mirrored webcam element.
    const left = arm(11, 13, 15);
    const right = arm(12, 14, 16);
    const faceReliable = confidence([0, 7, 8]) >= CONFIG.confidenceThreshold;
    const earX = faceReliable ? (points[7].x + points[8].x) / 2 : 0;
    const earY = faceReliable ? (points[7].y + points[8].y) / 2 : 0;
    return {
      leftArmElevation: left.elevation, rightArmElevation: right.elevation,
      leftElbowBend: left.bend, rightElbowBend: right.bend,
      leftArmPlane: left.plane, rightArmPlane: right.plane,
      leftArmConfidence: left.confidence, rightArmConfidence: right.confidence,
      leftArmProjectedElevation: left.projectedElevation, rightArmProjectedElevation: right.projectedElevation,
      leftElbowProjectedBend: left.projectedBend, rightElbowProjectedBend: right.projectedBend,
      leftArmProjectedLength: left.projectedLength, rightArmProjectedLength: right.projectedLength,
      torsoLean: Math.atan2(-torsoDown.x, torsoDown.y) * 180 / Math.PI,
      torsoForward: depthAvailable ? MathUtils.radToDeg(Math.atan2(torsoDown.z, torsoDown.y)) : undefined,
      headYaw: faceReliable ? MathUtils.radToDeg(Math.atan2(-(points[0].x - earX) * width, shoulderWidth / 2)) : undefined,
      headPitch: faceReliable ? MathUtils.radToDeg(Math.atan2((points[0].y - earY) * height, shoulderWidth / 2)) : undefined,
      activeKneeAngle: knee, rawKneeAngle, estimatedBendAmount, centerX: hips.x, bodyScale: shoulderWidth / width,
      torsoScale: projectedTorsoLength / height,
      trackingConfidence: Math.min(torsoConfidence, kneeConfidence, pose.confidence), timestampMs: frame.timestampMs,
    };
  }
}
