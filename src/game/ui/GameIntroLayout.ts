import { GameIntroVideo } from './GameIntroVideo';
import { appleIcon, carrotIcon, homeIcon, sproutIcon } from './Overlay';

const demos = `${import.meta.env.BASE_URL}assets/demos/`;
const introMedia = {
  carrot: { icon: carrotIcon, video: `${demos}carrot-pull-demo.mp4` },
  berry: { icon: sproutIcon, video: `${demos}berry-kick-demo.mp4` },
  apple: { icon: appleIcon, video: `${demos}apple-harvest-demo.mp4` },
  home: { icon: homeIcon, video: `${demos}rabbit-home-demo.mp4` },
};

export class GameIntroLayout {
  readonly element = document.createElement('div');
  private readonly media: HTMLElement;
  private readonly placeholder: HTMLElement;
  private readonly caption: HTMLElement;
  private readonly videoUrl: string;
  private video?: GameIntroVideo;

  constructor(game: keyof typeof introMedia, content: string, private readonly fallbackDemo?: HTMLElement) {
    const { icon, video } = introMedia[game];
    this.videoUrl = video;
    this.element.className = 'game-intro-layout';
    this.element.innerHTML = `
      <div class="game-intro-media">
        <div class="game-intro-placeholder">
          <span class="game-intro-icon" aria-hidden="true">${icon}</span>
          <span class="game-intro-caption">動作示範</span>
        </div>
      </div>
      <div class="game-intro-copy">${content}</div>`;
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
