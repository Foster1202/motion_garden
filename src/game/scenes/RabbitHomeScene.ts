import Phaser from 'phaser';
import { createHomeIntroDemo } from '../home/HomeIntroDemo';
import { HomeJourneyView } from '../home/HomeJourneyView';
import { RabbitHomeInput } from '../home/RabbitHomeInput';
import { RabbitHomeRound, type HomeStep } from '../home/RabbitHomeRound';
import { getGameSettings } from '../settings/gameSettings';
import { AudioManager } from '../systems/AudioManager';
import { RabbitHomeMusic } from '../home/RabbitHomeMusic';
import { tryVoiceCue } from '../systems/voiceCue';
import { GameIntroLayout } from '../ui/GameIntroLayout';
import { Overlay } from '../ui/Overlay';
import { CAMERA_STATUS } from '../vision/trackingMode';
import '../home/rabbitHome.css';

type HomePhase = 'intro' | 'camera-starting' | 'camera-ready' | 'playing' | 'paused' | 'restart'
  | 'disconnected' | 'arrival' | 'result';

type JourneyPrompt = 'left' | 'right' | 'bridge' | 'step' | 'comfort' | 'ground';

const ARRIVAL_REVEAL_MS = 4000;

export class RabbitHomeScene extends Phaser.Scene {
  private ui!: Overlay;
  private started = false;
  private usingKeys = false;
  private round!: RabbitHomeRound;
  private source!: RabbitHomeInput;
  private audio!: AudioManager;
  private music!: RabbitHomeMusic;
  private view!: HomeJourneyView;
  private phase: HomePhase = 'intro';
  private pauseButton!: HTMLButtonElement;
  private journeyProgress!: HTMLProgressElement;
  private trackingBadge!: HTMLElement;
  private stageDots!: HTMLElement[];
  private lanternIcons!: HTMLElement[];
  private praise!: HTMLElement;
  private praiseAt = -Infinity;
  private arrivalAt = 0;
  private counting = false;
  private lanternAt = -Infinity;
  private lostAt?: number;
  private lostCue = false;
  private standingCue = false;
  private kneesAt = Infinity;
  private introCue = false;
  private arrowCue = false;
  private prompt?: JourneyPrompt;
  private promptAt = 0;
  private skipDelta = false;
  private dead = false;
  private hudKey = '';

  constructor() { super('RabbitHome'); }

  create() {
    this.dead = this.skipDelta = this.lostCue = this.standingCue = false;
    this.introCue = this.arrowCue = false;
    this.prompt = undefined;
    this.lostAt = undefined;
    this.hudKey = '';
    this.arrivalAt = 0;
    this.lanternAt = -Infinity;
    this.praiseAt = -Infinity;
    this.round = new RabbitHomeRound(getGameSettings().homeSteps);
    this.ui = new Overlay();
    this.ui.root.classList.add('rabbit-home-ui');
    this.audio = new AudioManager('home');
    this.music = new RabbitHomeMusic(this.audio);
    this.source = new RabbitHomeInput(() => this.togglePause(), (message, disconnected) => this.cameraFailed(message, disconnected));
    this.view = new HomeJourneyView(this, this.round);
    this.renderHud();
    this.started = this.usingKeys = false;
    this.view.update();
    this.showIntro();
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
  }

  private renderHud() {
    this.ui.render(`
      <header class="rabbit-home-hud">
        <h1>阿兔回家</h1>
        <div class="home-progress">
          <div class="home-progress-label">
            <strong data-home-stage></strong><span><b data-home-distance>0</b> ／ ${this.round.end} 步</span>
          </div>
          <div class="home-progress-track">
            <progress aria-label="回家路程" max="${this.round.end}" value="0"></progress>
            ${this.round.stages.slice(1).map(stage => `<i style="--marker:${stage.start / this.round.end * 100}%"></i>`).join('')}
          </div>
          <div class="home-progress-stages" aria-hidden="true">
            ${this.round.stages.map(stage => `<span data-home-stage-dot>${stage.name}</span>`).join('')}
          </div>
        </div>
        <div class="rabbit-home-actions">
          <button class="button secondary" data-action="pause">暫停</button>
          <button class="button quiet" data-action="home">主頁</button>
        </div>
      </header>
      <p class="home-praise" role="status" hidden></p>
      <div class="home-lantern-count">
        ${this.round.lanternSteps.map(() => '<span aria-hidden="true" class="home-lantern-icon"></span>').join('')}
        <span>燈籠 <b data-home-lanterns>0</b> ／ ${this.round.lanternSteps.length}</span>
      </div>
      <div class="home-instructions">
        <div class="home-footprints" aria-hidden="true">
          <span data-home-foot="left">左</span><span data-home-foot="right">右</span>
        </div>
        <p data-home-hint role="status"></p>
      </div>
      <small class="person-status home-tracking" data-home-tracking role="status" hidden></small>`);
    this.ui.keyboardHelp([['Q E', '左右腳交替踏步'], ['← →', '左右換路']]);
    this.pauseButton = this.ui.root.querySelector('[data-action="pause"]')!;
    this.journeyProgress = this.ui.root.querySelector('progress')!;
    this.trackingBadge = this.ui.root.querySelector('[data-home-tracking]')!;
    this.praise = this.ui.root.querySelector('.home-praise')!;
    this.lanternIcons = [...this.ui.root.querySelectorAll<HTMLElement>('.home-lantern-icon')];
    this.stageDots = [...this.ui.root.querySelectorAll<HTMLElement>('[data-home-stage-dot]')];
    this.ui.on('pause', () => this.togglePause());
    this.ui.on('home', () => this.home());
  }

  private showIntro() {
    this.source.pause();
    this.setPhase('intro');
    this.ui.dialog(new GameIntroLayout('home', `
      <h2 id="dialog-title">阿兔回家</h2>
      <p>天就黑喇！跟住螢火蟲，陪阿兔返屋企。</p>
      <ul class="home-how-to">
        <li><strong>原地踏步</strong><span>左右腳輪流輕輕抬起再放低，阿兔就會向前行。</span></li>
        <li><strong>輕輕左右移</strong><span>見到箭嘴就輕輕向嗰邊移，換好路再繼續踏步。</span></li>
      </ul>
      <p class="game-intro-note">全程 ${this.round.end} 步。唔使向前行，攰就停低休息。</p>
      <p class="game-intro-detail">開始時會開啟鏡頭，亦可用 Q／E 踏步、←／→ 換路。</p>
      <div class="game-intro-actions">
        <button class="button primary" data-action="camera">開始遊戲</button>
        <button class="button quiet" data-action="home">返回主頁</button>
      </div>`, createHomeIntroDemo()));
    this.bindHome();
    this.ui.on('camera', () => void this.startCamera());
    this.ui.focus('camera');
  }

  private async startCamera() {
    const input = this.source;
    const initial = this.phase === 'intro';
    this.ui.closeModal();
    this.trackingBadge.removeAttribute('title');
    this.started = this.usingKeys = false;
    this.setPhase('camera-starting');
    this.resumeInput();
    if (initial) tryVoiceCue(this.audio, 'safety', { interrupt: true });
    const started = await input.startCamera(this.ui.root);
    if (started && !this.dead && input === this.source && this.phase === 'camera-starting') {
      this.setPhase('camera-ready');
    }
  }

  private cameraFailed(message: string, disconnected: boolean) {
    if (this.dead || this.phase === 'arrival' || this.phase === 'result') return;
    this.trackingBadge.title = message;
    if (this.phase === 'paused') return this.showPause();
    if (this.phase === 'restart') return;
    if (disconnected) {
      this.freeze();
      this.setPhase('disconnected');
      this.ui.cameraDisconnected(() => void this.startCamera(), () => this.resume(), () => this.home());
      tryVoiceCue(this.audio, 'cameraFailed', { allowWhilePaused: true, interrupt: true });
      return;
    }
    if (this.phase === 'camera-starting' || this.phase === 'camera-ready') this.startWalking();
    if (this.phase === 'playing') tryVoiceCue(this.audio, 'cameraFailed', { interrupt: true });
  }

  private startWalking() {
    this.audio.stopVoice('calibrationStanding');
    this.audio.stopVoice('knees');
    this.source.beginWalking();
    this.started = true;
    this.setPhase('playing');
  }

  private get acceptsControls() {
    return this.phase === 'playing' || this.phase === 'camera-ready' || this.phase === 'camera-starting';
  }

  private setPhase(phase: HomePhase) {
    this.phase = phase;
    this.ui.root.dataset.homePhase = phase;
    this.pauseButton.disabled = !this.acceptsControls;
    this.refreshHud();
  }

  private togglePause() {
    if (this.phase === 'paused') this.resume();
    else if (this.phase === 'restart') this.showPause();
    else if (this.acceptsControls) this.pause(true);
  }

  private freeze() {
    this.standingCue = false;
    this.source.pause();
    this.audio.pause();
    this.prompt = undefined;
    this.lostAt = undefined;
    this.lostCue = false;
  }

  private pause(explicit = false) {
    this.freeze();
    if (explicit) tryVoiceCue(this.audio, 'rest', { allowWhilePaused: true });
    this.showPause();
  }

  private showPause() {
    this.setPhase('paused');
    const retry = this.source.trackingMode === 'unavailable';
    this.ui.pauseDialog('阿兔喺度等你。準備好就繼續行啦！', () => this.resume(),
      retry ? '<button class="button secondary" data-action="camera-retry">重新開啟鏡頭</button>' : '');
    if (retry) this.ui.on('camera-retry', () => void this.startCamera());
    this.ui.on('restart', () => this.confirmRestart());
    this.bindHome();
  }

  private confirmRestart() {
    this.setPhase('restart');
    this.ui.dialog(`
      <h2 id="dialog-title">由頭再行？</h2>
      <p>重新開始會由森林入口出發。</p>
      <div class="dialog-actions">
        <button class="button secondary" data-action="confirm-restart">重新開始</button>
        <button class="button primary" data-action="cancel-restart">返回暫停</button>
      </div>`, () => this.showPause());
    this.ui.on('confirm-restart', () => this.scene.restart());
    this.ui.on('cancel-restart', () => this.showPause());
    this.ui.focus('cancel-restart');
  }

  private resumeInput() {
    this.source.resume();
    this.audio.stopVoice('rest');
    this.audio.stopVoice('cameraFailed');
    this.audio.stopVoice('arrow');
    this.audio.resume();
    this.skipDelta = true;
  }

  private resume() {
    if (this.dead || document.hidden) return;
    this.ui.closeModal();
    this.resumeInput();
    if (this.phase === 'paused') tryVoiceCue(this.audio, 'resume');
    if (this.started) this.setPhase('playing');
    else if (this.source.trackingMode === 'unavailable') this.startWalking();
    else this.setPhase(this.source.trackingMode === 'opening' ? 'camera-starting' : 'camera-ready');
    this.ui.focus('pause');
  }

  private onBlur = () => {
    if (this.acceptsControls) this.pause();
  };

  private onVisibility = () => {
    if (document.hidden) {
      this.onBlur();
      this.skipDelta = true;
    } else if (this.phase === 'camera-ready' && !document.hasFocus()) {
      this.pause();
    }
  };

  update(_time: number, delta: number) {
    if (this.dead || document.hidden || this.phase === 'paused' || this.phase === 'restart'
      || this.phase === 'disconnected') return;
    if (this.skipDelta) { this.skipDelta = false; return; }
    // Phaser smooths slow frames back to 16 ms. Keep the ending close to its audio clock.
    this.round.advanceTime(this.round.arrived ? Math.min(this.game.loop.rawDelta, 250) : Math.min(delta, 100));

    if (this.phase === 'intro') {
      if (!this.introCue) this.introCue = tryVoiceCue(this.audio, 'ready');
      else if (!this.arrowCue) this.arrowCue = tryVoiceCue(this.audio, 'arrow');
    }
    if (this.acceptsControls) {
      const sample = this.source.update(this.started);
      if (sample.manual) this.usingKeys = true;
      else if (this.source.cameraReadyForSteps) this.usingKeys = false;
      if (!this.started && (sample.manual || (this.phase === 'camera-ready'
        && this.source.cameraReadyForSteps))) this.startWalking();
      if (this.started) {
        this.music.update(this.round.sinceStepMs);
        if (sample.lane !== null) {
          const wasBlocked = this.round.blocked;
          this.round.selectLane(sample.lane);
          // The detector latched a lift the round rejected at the bridge.
          if (wasBlocked && !this.round.blocked) this.source.beginWalking();
        }
        for (const { foot, timeMs } of sample.steps) {
          const step = this.round.takeStep(foot, timeMs);
          if (step) {
            if (sample.keyStep) this.source.beginWalking();
            this.onStep(step);
          }
        }
      }
      this.refreshHud();
      this.updateTrackingVoice();
      if (this.phase === 'playing') this.guide();
    }

    const pullbackMs = this.round.timeMs - this.arrivalAt - ARRIVAL_REVEAL_MS;
    if (this.phase === 'arrival' && pullbackMs >= 0) this.showResult();
    if (this.phase === 'result' && this.counting) this.updateCounts(pullbackMs);
    this.view.update(this.phase === 'result' ? pullbackMs : 0);
  }

  private onStep(step: HomeStep) {
    if (this.round.distance % 30 === 0) {
      this.praiseAt = this.round.timeMs;
      const message = step.arrived ? '全程完成！' : this.round.distance === this.round.end / 2 ? '行咗一半喇！' : '好叻呀！';
      this.praise.textContent = `${this.round.distance} 步 · ${message}`;
    }
    if (step.lantern) this.lanternAt = this.round.timeMs;
    if (step.arrived) {
      this.arrivalAt = this.round.timeMs;
      this.source.destroy();
      this.audio.stopAll();
      this.audio.playSfx('complete');
      this.setPhase('arrival');
      this.ui.root.insertAdjacentHTML('beforeend',
        '<h2 class="home-welcome" id="home-welcome" role="status">返到屋企啦！</h2>');
    } else {
      this.audio.playSfx(step.lantern || step.crossing || step.newStage ? 'success' : 'grab');
      const { distance, end } = this.round;
      if (distance === end / 2) tryVoiceCue(this.audio, 'half');
      else if (distance === Math.ceil(end * .85)) tryVoiceCue(this.audio, 'near');
      else if (step.lantern) tryVoiceCue(this.audio, 'lantern', { cooldownMs: 9000 });
    }
    this.music.step(step, this.round.stageIndex);
  }

  private refreshHud() {
    const { distance, lanterns, stageIndex, lane, lastFoot, sinceStepMs, blocked } = this.round;
    const lit = this.round.timeMs - this.lanternAt < 1400;
    const foot = sinceStepMs < 410 ? lastFoot ?? '' : '';
    const mode = this.source.trackingMode;
    const hint = this.hint();
    const praising = this.round.timeMs - this.praiseAt < 2200 && this.phase !== 'result';
    const key = [this.phase, distance, lane, blocked, lit, foot, mode, hint, praising].join('|');
    if (key === this.hudKey) return;
    this.hudKey = key;
    const root = this.ui.root;
    this.praise.hidden = !praising;
    root.dataset.homeAligned = String(this.round.approachingGate?.lane === lane);
    root.dataset.homeLane = String(lane);
    root.dataset.homeBlocked = String(blocked);
    root.dataset.homeFoot = foot;
    root.dataset.homeLit = String(lit);
    if (this.journeyProgress.value !== distance) this.journeyProgress.value = distance;
    this.ui.text('[data-home-distance]', String(distance));
    this.ui.text('[data-home-stage]', this.round.stages[stageIndex].name);
    this.ui.text('[data-home-lanterns]', String(lanterns));
    this.lanternIcons.forEach((icon, index) => icon.toggleAttribute('data-lit', index < lanterns));
    this.stageDots.forEach((dot, index) => { dot.toggleAttribute('data-current', index === stageIndex); });
    this.ui.text('[data-home-hint]', hint);
    this.trackingBadge.hidden = !this.acceptsControls;
    this.trackingBadge.dataset.trackingMode = mode;
    this.ui.text('[data-home-tracking]', CAMERA_STATUS[mode]);
  }

  private get waitingForBody() {
    const mode = this.source.trackingMode;
    return !this.usingKeys && mode !== 'unavailable' && mode !== 'opening' && !this.source.cameraReadyForSteps;
  }

  private hint() {
    if (this.phase === 'arrival' || this.phase === 'result') return '好叻！阿兔返到屋企啦！';
    if (this.phase === 'camera-starting') return '正在開啟鏡頭…';
    if (this.phase === 'camera-ready') return '面向鏡頭企定，畀鏡頭睇到肩膊、腰同膝頭。';
    if (this.waitingForBody) {
      if (this.source.trackingMode === 'lost') return '阿兔等緊你。畀鏡頭睇到肩膊、腰同膝頭，再繼續。';
      return '雙腳放返落地，企定一陣再踏步。';
    }
    const gate = this.round.approachingGate;
    if (gate) {
      if (gate.lane === this.round.lane) return '✓ 行啱喇！繼續踏步過橋。';
      return gate.lane < 0 ? '← 輕輕向左，去木橋嗰邊' : '輕輕向右，去木橋嗰邊 →';
    }
    if (this.round.timeMs - this.lanternAt < 1400) return '叮！點亮咗一盞燈籠！';
    if (this.round.resting) return '阿兔抖一抖，準備好就繼續踏步。';
    if (this.round.distance >= this.round.end * .85) return '好叻！就快到屋企啦';
    if (this.round.stageIndex > 0) return '繼續向前，原地踏步';
    return '原地踏步，跟住螢火蟲';
  }

  private guide() {
    const { timeMs, distance, approachingGate, lane, sinceStepMs } = this.round;
    let id: JourneyPrompt | undefined;
    if (this.waitingForBody) {
      if (this.source.trackingMode !== 'lost') id = 'ground';
    } else if (approachingGate) {
      id = approachingGate.lane === lane ? 'bridge' : approachingGate.lane < 0 ? 'left' : 'right';
    } else if (distance === 0) id = 'step';
    else if (sinceStepMs >= 8000) id = 'comfort';

    if (this.prompt !== id) {
      if (this.prompt && this.prompt !== 'step' && this.prompt !== 'comfort') this.audio.stopVoice(this.prompt);
      this.prompt = id;
      this.promptAt = timeMs + (id === 'ground' ? 1500 : 0);
    }
    if (!id || timeMs < this.promptAt) return;
    const cooldownMs = id === 'comfort' ? 45000 : 8000;
    this.promptAt = tryVoiceCue(this.audio, id, { cooldownMs }) ? Infinity : timeMs + 250;
  }

  private updateTrackingVoice() {
    if (this.phase === 'camera-starting' || this.phase === 'arrival') return;
    if (this.phase === 'camera-ready') {
      if (!this.standingCue) {
        this.standingCue = tryVoiceCue(this.audio, 'calibrationStanding');
        this.kneesAt = this.round.timeMs + 5000;
      } else if (this.source.trackingMode === 'lost' && this.round.timeMs >= this.kneesAt) {
        this.kneesAt = Infinity;
        tryVoiceCue(this.audio, 'knees', { cooldownMs: 15000 });
      }
      return;
    }
    if (this.source.trackingMode !== 'lost' || this.usingKeys) {
      if (this.lostAt !== undefined) this.audio.stopVoice('trackingLost');
      this.lostAt = undefined;
      this.lostCue = false;
      return;
    }
    this.lostAt ??= this.round.timeMs;
    if (!this.lostCue && this.round.timeMs - this.lostAt >= 1500) {
      this.lostCue = tryVoiceCue(this.audio, 'trackingLost', { cooldownMs: 15000, interrupt: true });
    }
  }

  private showResult() {
    this.setPhase('result');
    tryVoiceCue(this.audio, 'complete');
    this.ui.root.insertAdjacentHTML('afterbegin', `
      <section class="home-ending" aria-labelledby="home-welcome">
        <div>踏步次數<strong data-home-result-steps>${this.round.distance}</strong></div>
        <div>點亮燈籠<strong data-home-result-lanterns>${this.round.lanterns}</strong></div>
        <button class="button primary" data-action="restart">再玩一次</button>
        <button class="button secondary" data-action="home">返回主頁</button>
      </section>`);
    this.counting = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.ui.root.querySelector<HTMLElement>('.home-ending')!.inert = this.counting;
    this.ui.on('restart', () => this.scene.restart());
    this.bindHome();
    if (!this.counting) this.ui.focus('restart');
  }

  private updateCounts(elapsed: number) {
    const progress = 1 - (1 - Math.min(1, elapsed / 1100)) ** 2;
    this.ui.text('[data-home-result-steps]', String(Math.round(this.round.distance * progress)));
    this.ui.text('[data-home-result-lanterns]', String(Math.round(this.round.lanterns * progress)));
    if (progress === 1) {
      this.counting = false;
      this.ui.root.querySelector<HTMLElement>('.home-ending')!.inert = false;
      this.ui.focus('restart');
    }
  }

  private bindHome() { this.ui.on('home', () => this.home()); }
  private home() { this.scene.start('Menu'); }

  private cleanup() {
    this.dead = true;
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.source.destroy();
    this.view.destroy();
    this.audio.destroy();
    this.ui.destroy();
    const root = this.ui.root;
    root.classList.remove('rabbit-home-ui');
    for (const key of Object.keys(root.dataset)) {
      if (key.startsWith('home')) delete root.dataset[key];
    }
  }
}
