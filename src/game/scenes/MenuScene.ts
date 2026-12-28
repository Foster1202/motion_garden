import { getGameSettings } from '../settings/gameSettings';
import { SettingsPanel } from '../settings/SettingsPanel';
import Phaser from 'phaser';
import { GardenView } from '../art/GardenView';
import { Overlay, sproutIcon } from '../ui/Overlay';
import { HomeCoverArt } from '../ui/HomeCoverArt';
import { AudioManager } from '../systems/AudioManager';
import { BGM_TRACKS, MENU_BGM_ID, bgmUrl } from '../systems/bgmCatalog';
import '../ui/menuFonts.css';
import '../ui/gameSelection.css';

const games = [
  { action: 'carrot', scene: 'CarrotPull', title: '拔蘿蔔' },
  { action: 'berry', scene: 'BerryKick', title: '莓果大豐收' },
  { action: 'apple', scene: 'AppleHarvest', title: '摘蘋果' },
  { action: 'home-game', scene: 'RabbitHome', title: '阿兔回家' },
] as const;

const selectionArt = (name: string) => `${import.meta.env.BASE_URL}assets/clay_garden/menu/${name}.webp`;

export class MenuScene extends Phaser.Scene {
  private ui!: Overlay;
  private audio!: AudioManager;
  private coverArt?: HomeCoverArt;
  private settings?: SettingsPanel;
  constructor() { super('Menu'); }

  create() {
    this.audio = new AudioManager();
    for (const { id } of BGM_TRACKS) void this.audio.registerBgm(id, bgmUrl(id), id === MENU_BGM_ID);
    this.audio.playBgm(MENU_BGM_ID);
    new GardenView(this);
    this.ui = new Overlay();
    this.showHome();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.leaveHome();
      this.settings?.destroy();
      this.settings = undefined;
      this.ui.destroy();
      this.audio.destroy();
    });
  }

  private showHome() {
    this.ui.root.parentElement!.setAttribute('data-home-cover', '');
    this.cameras.main.setVisible(false);
    this.ui.render(`
      <section class="home-cover-content" aria-labelledby="home-cover-title">
        <h1 id="home-cover-title">
          <span class="home-cover-title-zh">動態花園</span>
          <span class="home-cover-title-en" lang="en">Motion Garden</span>
        </h1>
        <p class="home-cover-subtitle">阿兔 AI 小教練</p>
        <div class="home-cover-actions">
          <button type="button" class="button primary home-cover-start" data-action="start">開始遊戲</button>
          <button type="button" class="button home-cover-settings" data-action="settings">設置</button>
        </div>
        <p class="home-cover-speech">準備好未？</p>
      </section>`);
    this.coverArt = new HomeCoverArt(this.ui.root);
    this.ui.on('settings', () => this.openSettings());
    this.ui.on('start', () => this.showSelection());
    this.game.pause();
  }

  private leaveHome() {
    this.coverArt?.destroy();
    this.coverArt = undefined;
    this.ui.root.parentElement!.removeAttribute('data-home-cover');
  }

  private openSettings() {
    this.settings = new SettingsPanel(this.ui.root, this.audio, () => {
      this.settings = undefined;
      if (!this.coverArt) this.describeGames();
      this.ui.focus('settings');
    });
  }

  private describeGames() {
    const options = getGameSettings();
    this.ui.text('#card-description-carrot', `淺屈膝 · ${options.carrotDurationSeconds} 秒`);
    this.ui.text('#card-description-berry', `輕輕伸腳 · ${options.berryUntimed ? '不限時' : options.berryDurationSeconds + ' 秒'}`);
    this.ui.text('#card-description-apple', options.appleEasyMode ? '抬手摘果 · 自動入籃' : `抬手摘果 · ${options.appleDurationSeconds} 秒`);
    this.ui.text('#card-description-home-game', `原地踏步 · ${options.homeSteps} 步`);
  }

  private showSelection() {
    this.leaveHome();
    this.cameras.main.setVisible(true);
    this.ui.render(`
      <div class="selection-screen">
        <img class="selection-art" src="${selectionArt('background')}" width="1920" height="1080" alt="">
        <header class="selection-toolbar">
          <span class="selection-brand">${sproutIcon}動態花園</span>
          <button type="button" class="selection-return" data-action="settings">遊戲設置</button>
          <button type="button" class="selection-return" data-action="home"><span aria-hidden="true">←</span>返回主頁</button>
        </header>
        <section class="selection" aria-labelledby="selection-title">
          <h1 id="selection-title">今日，一齊玩啲咩？</h1>
          <p>揀一個遊戲，同阿兔慢慢嚟。</p>
          <div class="game-cards">
            ${games.map(({ action, title }) => `
              <button type="button" class="game-card" data-action="${action}"
                aria-labelledby="card-title-${action}" aria-describedby="card-description-${action}">
                <span class="card-art"><img src="${selectionArt(action)}" width="680" height="594" alt=""></span>
                <span class="card-info">
                  <span class="card-title" id="card-title-${action}">${title}</span>
                  <span class="card-description" id="card-description-${action}"></span>
                  <span class="card-arrow" aria-hidden="true">→</span>
                </span>
              </button>`).join('')}
          </div>
        </section>
      </div>`);
    this.describeGames();
    this.ui.on('settings', () => this.openSettings());
    for (const { action, scene } of games) this.ui.on(action, () => this.scene.start(scene));
    this.ui.on('home', () => { this.showHome(); this.ui.focus('start'); });
    this.ui.focus('carrot');
    this.game.resume();
  }

  getAudioSnapshot() { return this.audio.snapshot(); }
}
