import type { AudioManager } from '../systems/AudioManager';
import { BGM_TRACKS, MENU_BGM_ID } from '../systems/bgmCatalog';

export class BgmPreviewPanel {
  private readonly dialog = document.createElement('dialog');
  private readonly trackButtons = new Map<string, HTMLButtonElement>();
  private playing?: string;
  private closed = false;

  constructor(host: HTMLElement, private readonly audio: AudioManager, initialVolume: number,
    private readonly onClose: () => void) {
    this.dialog.className = 'game-settings bgm-preview-dialog';
    this.dialog.setAttribute('aria-labelledby', 'bgm-preview-title');
    this.dialog.innerHTML = `
      <h2 id="bgm-preview-title">BGM 音樂試聽</h2>
      <ul class="bgm-preview-tracks">
        ${BGM_TRACKS.map(track => `
          <li class="bgm-preview-track" data-bgm-track="${track.id}">
            <span class="bgm-preview-track-info"><strong lang="en">${track.title}</strong><small>${track.scene} · ${track.bpm} BPM</small></span>
            <button type="button" aria-label="播放 ${track.title}">播放</button>
          </li>`).join('')}
      </ul>
      <div class="bgm-preview-volume">
        <label for="bgm-preview-volume">試聽音量</label>
        <input type="range" id="bgm-preview-volume" min="0" max="1" step="0.01">
        <output for="bgm-preview-volume" aria-label="目前試聽音量"></output>
      </div>
      <p class="bgm-preview-help">試聽音量只在此視窗生效。</p>
      <div class="game-settings-actions"><button type="button" data-action="close-bgm-preview">返回設置</button></div>`;

    for (const track of BGM_TRACKS) {
      const button = this.dialog.querySelector<HTMLButtonElement>(`[data-bgm-track="${track.id}"] button`)!;
      this.trackButtons.set(track.id, button);
      button.addEventListener('click', () => this.toggleTrack(track.id));
    }
    const volume = this.dialog.querySelector<HTMLInputElement>('#bgm-preview-volume')!;
    const output = this.dialog.querySelector<HTMLOutputElement>('output')!;
    volume.value = String(initialVolume);
    const syncVolume = () => {
      const percentage = `${Math.round(volume.valueAsNumber * 100)}%`;
      output.value = percentage;
      volume.setAttribute('aria-valuetext', percentage);
      this.audio.setBgmPreviewVolume(volume.valueAsNumber);
    };
    volume.addEventListener('input', syncVolume);
    this.dialog.querySelector('[data-action="close-bgm-preview"]')!.addEventListener('click', () => this.destroy());
    this.dialog.addEventListener('cancel', event => { event.preventDefault(); this.destroy(); });

    this.audio.stopBgm();
    syncVolume();
    host.append(this.dialog);
    this.dialog.showModal();
    this.trackButtons.get(MENU_BGM_ID)?.focus({ preventScroll: true });
  }

  private toggleTrack(id: string): void {
    if (this.playing === id) {
      this.audio.pauseBgm();
      this.playing = undefined;
    } else {
      this.playing = id;
      void this.audio.unlock();
      this.audio.playBgm(id);
    }
    for (const track of BGM_TRACKS) {
      const button = this.trackButtons.get(track.id)!;
      const playing = track.id === this.playing;
      const action = playing ? '暫停' : '播放';
      button.textContent = action;
      button.setAttribute('aria-label', `${action} ${track.title}`);
      button.toggleAttribute('data-playing', playing);
    }
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.audio.stopBgm();
    this.audio.setBgmPreviewVolume();
    for (const { id } of BGM_TRACKS) if (id !== MENU_BGM_ID) this.audio.releaseBgm(id);
    this.audio.playBgm(MENU_BGM_ID);
    this.dialog.close();
    this.dialog.remove();
    this.onClose();
  }
}
