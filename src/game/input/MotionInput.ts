import type { TrackingMode } from '../vision/trackingMode';

export interface MotionSample {
  bending: boolean;
  standing: boolean;
}

export type CameraTrackingState = 'CAMERA_INITIALIZING' | 'WAITING_FOR_PERSON' | 'PERSON_DETECTED'
  | 'TRACKING_UNSTABLE' | 'TRACKING_LOST' | 'TRACKING_READY';

export interface MotionInputStatus {
  mode: 'camera' | null;
  ready: boolean;
  suspended: boolean;
  requestPause: boolean;
  message: string;
  cameraStatus?: 'initializing' | 'running' | 'paused' | 'stopped';
  trackingState?: CameraTrackingState;
  trackingMode?: TrackingMode;
  personDetected?: boolean;
  poseFps?: number;
  framesReceived?: number;
  lastFrameTimestampMs?: number;
  keyboardActive?: boolean;
}

export interface MotionInput {
  sample(): MotionSample;
  reset(): void;
  destroy(): void;
  pause?(): void;
  resume?(): void;
  getStatus?(): MotionInputStatus;
}
