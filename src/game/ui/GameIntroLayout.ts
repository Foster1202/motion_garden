import { APPLE_CONFIG } from '../apple/appleConfig';
import { BERRY_CONFIG } from '../berry/berryConfig';
import { CARROT_DURATIONS, HOME_STEPS, getGameSettings, saveGameSettings, type GameSettings } from '../settings/gameSettings';
import { GameIntroVideo } from './GameIntroVideo';
import { appleIcon, carrotIcon, homeIcon, sproutIcon } from './Overlay';

const demos = `${import.meta.env.BASE_URL}assets/demos/`;
const introMedia = {
  carrot: { title: '拔蘿蔔', icon: carrotIcon, video: `${demos}carrot-pull-demo.mp4` },
  berry: { title: '莓果大豐收', icon: sproutIcon, video: `${demos}berry-kick-demo.mp4` },
  apple: { title: '摘蘋果', icon: appleIcon, video: `${demos}apple-harvest-demo.mp4` },
  home: { title: '阿兔回家', icon: homeIcon, video: `${demos}rabbit-home-demo.mp4` },
};

type Game = keyof typeof introMedia;
type Choice = { value: number | 'free'; patch: Partial<GameSettings> };

function challenges(game: Game, settings: GameSettings): { selected: Choice['value']; choices: Choice[] } {
  switch (game) {
    case 'carrot': return {
      selected: settings.carrotDurationSeconds,
      choices: CARROT_DURATIONS.map(value => ({ value, patch: { carrotDurationSeconds: value } })),
    };
    case 'berry': return {
      selected: settings.berryUntimed ? 'free' : settings.berryDurationSeconds,
      choices: [
        ...BERRY_CONFIG.durationOptions.map(value => ({ value, patch: { berryDurationSeconds: value, berryUntimed: false } })),
        { value: 'free', patch: { berryUntimed: true } },
      ],
    };
    case 'apple': return {
      selected: settings.appleDurationSeconds,
      choices: APPLE_CONFIG.durationOptions.map(value => ({ value, patch: { appleDurationSeconds: value } })),
    };
    case 'home': return {
      selected: settings.homeSteps,
      choices: HOME_STEPS.map(value => ({ value, patch: { homeSteps: value } })),
    };
  }
}

export class GameIntroLayout {
  readonly element = document.createElement('div');
  private readonly media: HTMLElement;
  private readonly placeholder: HTMLElement;
  private readonly caption: HTMLElement;
  private readonly videoUrl: string;
  private video?: GameIntroVideo;

  constructor(game: Game, steps: string[], onStart: (settings: GameSettings) => void, private readonly fallbackDemo?: HTMLElement) {
    let settings = getGameSettings();
    const { selected, choices } = challenges(game, settings);
    const label = game === 'home' ? '路程' : '挑戰時間';
    const unit = game === 'home' ? '步' : '秒';
    const action = game === 'carrot' ? 'data-input-action' : 'data-action';
    const { icon, video, title } = introMedia[game];
    const choiceButton = (value: Choice['value']) => {
      const text = value === 'free' ? '不限時' : value;
      const name = value === 'free' ? text : `${value} ${unit}`;
      return `<button type="button" data-intro-choice="${value}" aria-pressed="${selected === value}" aria-label="${name}">${text}</button>`;
    };
    this.videoUrl = video;
    this.element.className = 'game-intro-layout';
    this.element.innerHTML = `
      <div class="game-intro-media">
        <div class="game-intro-placeholder">
          <span class="game-intro-icon" aria-hidden="true">${icon}</span>
          <span class="game-intro-caption">動作示範</span>
        </div>
      </div>
      <div class="game-intro-copy">
        <header class="game-intro-header">
          <h2 id="${game === 'carrot' ? 'motion-setup-title' : 'dialog-title'}">${title}</h2>
          <div class="intro-choices" role="group" aria-label="${label}">
            <span>${game === 'home' ? '路程' : '<span class="challenge-prefix">挑戰</span>時間'}</span>
            ${choices.map(({ value }) => value === 'free' ? '' : choiceButton(value)).join('')}
            <span>${unit}</span>
            ${game === 'berry' ? choiceButton('free') : ''}
          </div>
        </header>
        <ol class="intro-steps">${steps.map(step => `<li>${step}</li>`).join('')}</ol>
        <div class="game-intro-actions">
          <button class="button primary" ${action}="camera" autofocus>開始遊戲</button>
          <button class="button quiet" ${action}="home">返回主頁</button>
        </div>
      </div>`;
    const buttons = this.element.querySelectorAll<HTMLButtonElement>('[data-intro-choice]');
    buttons.forEach((button, index) => button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      settings = { ...getGameSettings(), ...choices[index].patch };
      try { saveGameSettings(settings); }
      catch (error) {
        // A blocked storage write must not prevent this round from using the selection.
        if (!(error instanceof DOMException)) throw error;
      }
    }));
    this.element.querySelector('.primary')!.addEventListener('click', () => onStart(settings));
    this.media = this.element.querySelector('.game-intro-media')!;
    this.placeholder = this.element.querySelector('.game-intro-placeholder')!;
    this.caption = this.element.querySelector('.game-intro-caption')!;
    if (fallbackDemo) {
      this.placeholder.hidden = true;
      this.media.append(fallbackDemo);
    }
  }

  startVideo(paused = false) {
    if (this.video || (this.fallbackDemo && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    this.caption.textContent = '動作示範';
    this.video = new GameIntroVideo(this.media, this.videoUrl, () => {
      this.placeholder.hidden = true;
      if (this.fallbackDemo) this.fallbackDemo.hidden = true;
    }, () => {
      this.stopVideo();
      this.caption.textContent = '暫時未能播放動作示範';
    });
    this.video.setPaused(paused);
  }

  setPaused(paused: boolean) { this.video?.setPaused(paused); }

  stopVideo() {
    this.video?.destroy();
    this.video = undefined;
    this.placeholder.hidden = Boolean(this.fallbackDemo);
    if (this.fallbackDemo) this.fallbackDemo.hidden = false;
  }
}
