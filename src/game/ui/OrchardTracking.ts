import type { AudioManager } from '../systems/AudioManager';
import { tryVoiceCue } from '../systems/voiceCue';
import { CameraCountdown } from './CameraCountdown';

type TrackingCue = 'trackingLost' | 'wrist' | 'knees';

const GRACE_MS = 1500;
const HELP_MS = 10000;

export class OrchardTracking {
  private readonly countdown: CameraCountdown;
  private readonly help = document.createElement('div');
  private readonly actions: HTMLElement;
  private missingMs = 0;
  private cueIssued?: TrackingCue;

  constructor(host: HTMLElement, private readonly audio: AudioManager, restart: () => void, home: () => void) {
    this.countdown = new CameraCountdown(host);
    this.help.className = 'camera-help';
    this.help.innerHTML = `<p role="status">遊戲已暫停，請面向鏡頭企穩。</p>
      <div class="dialog-actions" hidden>
        <button class="button primary" data-action="reopen-camera">重新開啟鏡頭</button>
        <button class="button quiet" data-action="tracking-home">返回主頁</button>
      </div>`;
    this.actions = this.help.querySelector('.dialog-actions')!;
    this.help.querySelector('[data-action=reopen-camera]')!.addEventListener('click', restart);
    this.help.querySelector('[data-action=tracking-home]')!.addEventListener('click', home);
    this.help.hidden = true;
    host.append(this.help);
  }

  get frozen() { return this.missingMs >= GRACE_MS; }

  ready(delta: number, reliable: boolean) {
    return this.countdown.ready(delta, reliable);
  }

  // The camera keeps sampling while gameplay and its effects are frozen.
  advance(delta: number, reliable: boolean, cue: TrackingCue = 'trackingLost') {
    if (!reliable) {
      const allowed = Math.max(0, Math.min(delta, GRACE_MS - this.missingMs));
      this.missingMs += delta;
      if (this.frozen) {
        this.countdown.reset();
        this.help.hidden = false;
        this.actions.hidden = this.missingMs < HELP_MS;
        if (!this.cueIssued && tryVoiceCue(this.audio, cue, { cooldownMs: 15000, interrupt: true })) {
          this.cueIssued = cue;
        }
      }
      return allowed;
    }
    if (this.frozen) {
      this.help.hidden = true;
      this.stopCue();
      if (!this.countdown.ready(delta, true, '即將繼續')) return 0;
      this.missingMs = 0;
      return 0;
    }
    this.missingMs = 0;
    return delta;
  }

  hide() {
    this.help.hidden = true;
    this.countdown.reset();
  }

  reset() {
    this.hide();
    this.missingMs = 0;
    this.stopCue();
  }

  private stopCue() {
    if (this.cueIssued) this.audio.stopVoice(this.cueIssued);
    this.cueIssued = undefined;
  }
}
