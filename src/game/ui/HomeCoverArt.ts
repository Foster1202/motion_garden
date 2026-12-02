import cover from '../../../model/assets/illustrated/clay_garden/runtime/cover/layout.json';
import { GAME_HEIGHT, GAME_WIDTH } from '../layout';
import { GAME_SETTINGS_CHANGED_EVENT, getGameSettings } from '../settings/gameSettings';
import './homeCover.css';

interface Sprite {
  image: string;
  box: number[];
  pivot?: number[];
}

interface Layer {
  box: number[];
  sprites: Sprite[];
}

const coverUrl = `${import.meta.env.BASE_URL}assets/clay_garden/cover/`;

function place([x, y, width, height]: number[], stageWidth = GAME_WIDTH, stageHeight = GAME_HEIGHT) {
  return `left:${100 * x / stageWidth}%;top:${100 * y / stageHeight}%;width:${100 * width / stageWidth}%;height:${100 * height / stageHeight}%`;
}

function picture(sprite: Sprite, cssClass: string, width = GAME_WIDTH, height = GAME_HEIGHT) {
  const { image, box, pivot } = sprite;
  const origin = pivot ? `;transform-origin:${pivot[0]}% ${pivot[1]}%` : '';
  return `<img class="cover-sprite cover-${image} ${cssClass}" src="${coverUrl}${image}.webp"
    alt="" style="${place(box, width, height)}${origin}">`;
}

function layer({ box, sprites }: Layer, cssClass: string) {
  return `<div class="cover-layer ${cssClass}" style="${place(box)}">
    ${sprites.map(sprite => picture(sprite, sprite.image.startsWith('rabbit-ear') ? 'cover-rabbit-ear' : '', box[2], box[3])).join('')}
  </div>`;
}

export class HomeCoverArt {
  private readonly motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly listeners = new AbortController();
  private art?: HTMLDivElement;

  constructor(private readonly host: HTMLElement) {
    const { signal } = this.listeners;
    this.motion.addEventListener('change', this.refresh, { signal });
    window.addEventListener(GAME_SETTINGS_CHANGED_EVENT, this.refresh, { signal });
    document.addEventListener('visibilitychange', this.updateVisibility, { signal });
    this.refresh();
  }

  private refresh = () => {
    if (this.motion.matches || getGameSettings().lowPerformanceMode) {
      this.removeArt();
      return;
    }
    if (this.art) return;
    const art = document.createElement('div');
    art.className = 'home-cover-art';
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML = `
      <img class="cover-background" src="${coverUrl}background.webp" alt="">
      ${cover.clouds.map(sprite => picture(sprite, 'cover-cloud')).join('')}
      <div class="cover-sunlight"></div>
      ${cover.branches.map((branch, i) => layer(branch, `cover-branch cover-branch-${i + 1}`)).join('')}
      ${picture(cover.shadow, '')}
      ${layer(cover.rabbit, 'cover-rabbit')}
      ${cover.foreground.map(sprite => picture(sprite, 'cover-foreground')).join('')}
      ${cover.flowers.map(sprite => picture(sprite, 'cover-flower')).join('')}
      ${cover.leaves.map(sprite => picture(sprite, 'cover-leaf')).join('')}
      ${layer(cover.butterfly, 'cover-butterfly')}`;
    this.art = art;
    this.updateVisibility();
    this.host.prepend(art);
    void Promise.all([...art.querySelectorAll('img')].map(image => image.decode())).then(() => {
      if (this.art === art) art.setAttribute('data-ready', '');
    }, error => {
      if (this.art === art) {
        console.error('Could not decode the animated home cover', error);
        this.removeArt();
      }
    });
  };

  private updateVisibility = () => {
    this.art?.toggleAttribute('data-paused', document.hidden);
  };

  private removeArt() {
    this.art?.remove();
    this.art = undefined;
  }

  destroy() {
    this.listeners.abort();
    this.removeArt();
  }
}
