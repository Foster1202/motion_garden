import type { GameIntroLayout } from './GameIntroLayout';

export const sproutIcon = `<svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><path d="M20 32V18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M20 23C5 24 5 10 5 10s16-1 15 13Z" fill="currentColor"/><path d="M20 17C20 4 35 5 35 5s0 14-15 12Z" fill="currentColor"/></svg>`;
export const carrotIcon = `<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M32 26Q51 21 57 40L20 72Z" fill="#e89950"/><path d="m42 30 4-22m3 25L65 14m-15 16L72 29" fill="none" stroke="#618c50" stroke-width="8" stroke-linecap="round"/><path d="m29 44 10 3m-12 8 7 2" stroke="#c77b3e" stroke-width="3" stroke-linecap="round"/></svg>`;
export const appleIcon = `<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M41 29C7 7 6 68 30 69q11-7 20 0C76 65 72 9 41 29" fill="#ce5148"/><path d="M21 40q3-7 10-6" fill="none" stroke="#ffaea0" stroke-width="5" stroke-linecap="round"/><path d="M41 30q-6-16 4-22" stroke="#785339" stroke-width="5" fill="none" stroke-linecap="round"/><ellipse cx="54" cy="16" rx="13" ry="7" fill="#6b9658" transform="rotate(-25 54 16)"/></svg>`;
export const homeIcon = `<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M16 39 40 17 64 39v30H16Z" fill="#d8c29d"/><path d="M9 40 40 10 71 40" stroke="#aaa27e" stroke-width="7" stroke-linejoin="round" fill="none"/><path d="M33 69V48q8-10 16 0v21" fill="#9eaa8b"/></svg>`;

export class Overlay {
  readonly root = document.getElementById('game-ui')!;
  private modal?: HTMLDialogElement;
  private intro?: GameIntroLayout;
  private returnFocus?: HTMLElement;
  private readonly clickHandlers = new WeakMap<HTMLElement, EventListener>();

  render(html: string) {
    this.closeModal();
    this.root.innerHTML = html;
  }
  keyboardHelp(bindings: [string, string][]) {
    if (import.meta.env.VITE_SHOW_KEYBOARD_HINTS === 'false') return;
    const rows = [...bindings, ['Esc', '暫停']].map(([keys, label]) =>
      `<div><kbd>${keys}</kbd><span>${label}</span></div>`).join('');
    this.root.insertAdjacentHTML('beforeend', `
      <div class="keyboard-help">
        <button type="button" aria-label="鍵盤操作說明" aria-controls="keyboard-bindings" aria-expanded="false">
          <svg viewBox="0 0 28 22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="1" y="2" width="26" height="18" rx="4"/>
            <path stroke-linecap="round" d="M6 7h.2M10 7h.2M14 7h.2M18 7h.2M22 7h.2M6 11h.2M10 11h.2M14 11h.2M18 11h.2M22 11h.2M9 15h10"/>
          </svg>
        </button>
        <div id="keyboard-bindings">${rows}</div>
      </div>`);
    const button = this.root.querySelector<HTMLButtonElement>('.keyboard-help button')!;
    button.addEventListener('click', () => {
      button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
    });
  }
  on(action: string, callback: () => void) {
    const scope = this.modal ?? this.root;
    for (const button of scope.querySelectorAll<HTMLButtonElement>(`[data-action="${action}"]`)) {
      const previous = this.clickHandlers.get(button);
      if (previous) button.removeEventListener('click', previous);
      button.addEventListener('click', callback);
      this.clickHandlers.set(button, callback);
    }
  }
  focus(action: string) {
    (this.modal ?? this.root).querySelector<HTMLButtonElement>(`[data-action="${action}"]`)?.focus({ preventScroll: true });
  }
  text(selector: string, value: string) {
    const element = this.root.querySelector<HTMLElement>(selector);
    if (element && element.textContent !== value) element.textContent = value;
  }
  dialog(content: string | GameIntroLayout, dismiss?: () => void) {
    this.closeModal();
    this.root.querySelector('.keyboard-help button')?.setAttribute('aria-expanded', 'false');
    this.returnFocus = document.activeElement as HTMLElement;
    this.modal = document.createElement('dialog');
    this.modal.className = 'rest-dialog';
    this.modal.setAttribute('aria-labelledby', 'dialog-title');
    if (typeof content === 'string') {
      this.modal.innerHTML = content;
    } else {
      this.intro = content;
      this.modal.classList.add('game-intro-dialog');
      this.modal.append(content.element);
    }
    this.root.append(this.modal);
    this.modal.addEventListener('cancel', event => { event.preventDefault(); dismiss?.(); });
    this.modal.showModal();
    if (this.intro) {
      this.modal.scrollTop = 0;
      this.intro.startVideo();
    }
  }
  cameraDisconnected(retry: () => void, manual: () => void, home: () => void) {
    this.dialog(`<h2 id="dialog-title">鏡頭連線中斷</h2>
      <p>遊戲已暫停，今次進度會保留。</p>
      <div class="dialog-actions">
        <button class="button primary" data-action="camera-retry">重新開啟鏡頭</button>
        <button class="button secondary" data-action="manual">用按鍵繼續</button>
        <button class="button quiet" data-action="home">返回主頁</button>
      </div>`);
    this.modal!.classList.add('pause-dialog');
    this.on('camera-retry', retry);
    this.on('manual', manual);
    this.on('home', home);
    this.focus('camera-retry');
  }
  pauseDialog(message: string, resume: () => void, cameraControls = '') {
    this.dialog(`<h2 id="dialog-title">休息一陣先</h2><p>${message}</p>
      <div class="dialog-actions">
        <button class="button primary" data-action="resume">繼續玩</button>
        ${cameraControls}
        <button class="button secondary" data-action="restart">重新開始</button>
        <button class="button quiet" data-action="home">返回主頁</button>
      </div>`, resume);
    this.modal!.classList.add('pause-dialog');
    this.on('resume', resume);
    this.focus('resume');
  }
  closeModal() {
    this.intro?.stopVideo();
    this.intro = undefined;
    this.modal?.close();
    this.modal?.remove();
    this.modal = undefined;
    this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = undefined;
  }
  destroy() { this.closeModal(); this.root.innerHTML = ''; }
}
