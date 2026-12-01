import type { AudioManager } from '../systems/AudioManager';
import { bgmUrl } from '../systems/bgmCatalog';
import type { HomeStep } from './RabbitHomeRound';

const JOURNEY = 'starlit-journey';
const ARRIVAL = 'starlit-arrival';
const LANTERN = 'starlit-lantern';
const BRIDGE = 'starlit-bridge';
const REST_MS = 1600;

type MusicControl = Pick<AudioManager, 'registerBgm' | 'registerMusicCue' | 'playBgm' | 'playMusicCue' | 'setBgmLayer'>;

export class RabbitHomeMusic {
  private streak = 0;
  private walking = false;

  constructor(private readonly audio: MusicControl) {
    void audio.registerBgm(JOURNEY, {
      url: bgmUrl(JOURNEY), beatsPerLoop: 64,
      layers: { steps: bgmUrl('starlit-steps'), brook: bgmUrl('starlit-brook'), home: bgmUrl('starlit-home') },
    });
    void audio.registerBgm(ARRIVAL, { url: bgmUrl(ARRIVAL), loop: false });
    void audio.registerMusicCue(LANTERN, bgmUrl(LANTERN));
    void audio.registerMusicCue(BRIDGE, bgmUrl(BRIDGE));
    audio.playBgm(JOURNEY);
  }

  update(sinceStepMs: number): void {
    if (sinceStepMs < REST_MS || this.streak === 0) return;
    this.streak = 0;
    if (this.walking) {
      this.walking = false;
      this.audio.setBgmLayer('steps', 0);
    }
  }

  step(step: HomeStep, stage: number): void {
    if (step.arrived) {
      this.audio.playBgm(ARRIVAL);
      return;
    }
    if (this.streak < 3 && ++this.streak === 3) {
      this.walking = true;
      this.audio.setBgmLayer('steps', 1);
    }
    if (step.lantern) this.audio.playMusicCue(LANTERN);
    if (step.crossing) this.audio.playMusicCue(BRIDGE);
    if (step.newStage) {
      this.audio.setBgmLayer('brook', stage === 1 ? 1 : 0);
      this.audio.setBgmLayer('home', stage === 2 ? 1 : 0);
    }
  }
}
