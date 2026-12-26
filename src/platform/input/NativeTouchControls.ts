import './nativeTouchControls.css';
import { getPlatformAdapter } from '../PlatformAdapter';

type TouchAction = { code: string; key: string; label: string };
const left = { code: 'ArrowLeft', key: 'ArrowLeft', label: '向左' };
const right = { code: 'ArrowRight', key: 'ArrowRight', label: '向右' };
const actions: Record<string, TouchAction[]> = {
  carrot: [
    { code: 'ArrowDown', key: 'ArrowDown', label: '屈膝' },
    { code: 'ArrowUp', key: 'ArrowUp', label: '站立' },
  ],
  berry: [{ code: 'KeyA', key: 'a', label: '向左' }, { code: 'KeyD', key: 'd', label: '向右' }, { code: 'KeyQ', key: 'q', label: '左腳' }, { code: 'KeyE', key: 'e', label: '右腳' }],
  apple: [left, right, { code: 'KeyQ', key: 'q', label: '左手' }, { code: 'KeyE', key: 'e', label: '右手' }],
  home: [left, right, { code: 'KeyQ', key: 'q', label: '左腳' }, { code: 'KeyE', key: 'e', label: '右腳' }],
};

// The native adapter reuses the same press/release path as a physical keyboard.
export class NativeTouchControls {
  private readonly panel = document.createElement('nav');
  private readonly held = new Map<number, TouchAction>();
  private readonly observer: MutationObserver;
  private keyboard = false;
  private game = '';
  private pending = false;
  private destroyed = false;
  private readonly disconnectLifecycle: () => void;

  constructor(private readonly ui: HTMLElement, frame: HTMLElement) {
    this.panel.className = 'native-touch-controls';
    this.panel.setAttribute('aria-label', '觸屏遊戲操作');
    this.panel.hidden = true;
    frame.append(this.panel);
    document.documentElement.classList.add('native-mobile');
    document.addEventListener('click', this.chooseInput, true);
    this.disconnectLifecycle = getPlatformAdapter().onLifecycle(() => { this.releaseAll(); this.schedule(); });
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(ui, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'class'] });
    this.schedule();
  }

  private readonly chooseInput = (event: MouseEvent) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>('[data-action],[data-input-action]');
    const action = button?.dataset.action ?? button?.dataset.inputAction;
    if (action === 'keyboard') this.keyboard = true;
    else if (['camera', 'start', 'home', 'carrot', 'berry', 'apple', 'home-game'].includes(action ?? '')) this.keyboard = false;
    this.schedule();
  };

  private schedule() {
    if (this.pending || this.destroyed) return;
    this.pending = true;
    queueMicrotask(() => { this.pending = false; if (!this.destroyed) this.update(); });
  }

  private update() {
    for (const button of this.ui.querySelectorAll<HTMLElement>('[data-action=keyboard],[data-input-action=keyboard]')) {
      if (button.textContent !== '觸屏／鍵盤試玩') button.textContent = '觸屏／鍵盤試玩';
    }
    const game = this.ui.classList.contains('carrot-pull-ui') ? 'carrot'
      : this.ui.querySelector('[data-apple-time]') ? 'apple'
      : this.ui.querySelector('[data-berry-time]') ? 'berry'
      : this.ui.querySelector('[data-home-distance]') ? 'home' : '';
    const visible = Boolean(game && this.keyboard && !this.ui.querySelector('dialog[open]') && !document.hidden);
    if (!visible || game !== this.game) this.releaseAll();
    this.panel.hidden = !visible;
    document.documentElement.classList.toggle('native-touch-active', visible);
    if (game === this.game) return;
    this.game = game;
    this.panel.replaceChildren();
    for (const action of actions[game] ?? []) this.addButton(action);
  }

  private addButton(action: TouchAction) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.dataset.touchCode = action.code;
    button.setAttribute('aria-label', action.label + '，按住操作，放開還原');
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || this.held.has(event.pointerId)) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      const already = [...this.held.values()].some(value => value.code === action.code);
      this.held.set(event.pointerId, action);
      button.classList.add('is-held');
      if (!already) this.send('keydown', action);
    });
    const release = (event: PointerEvent) => {
      const held = this.held.get(event.pointerId);
      if (!held) return;
      this.held.delete(event.pointerId);
      if (![...this.held.values()].some(value => value.code === held.code)) {
        this.send('keyup', held);
        button.classList.remove('is-held');
      }
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    this.panel.append(button);
  }

  private send(type: 'keydown' | 'keyup', action: TouchAction) {
    window.dispatchEvent(new KeyboardEvent(type, { key: action.key, code: action.code, bubbles: true, cancelable: true }));
  }

  private readonly releaseAll = () => {
    const unique = new Map([...this.held.values()].map(value => [value.code, value]));
    this.held.clear();
    for (const action of unique.values()) this.send('keyup', action);
    for (const button of this.panel.children) button.classList.remove('is-held');
  };

  destroy() {
    this.destroyed = true;
    this.releaseAll();
    this.observer.disconnect();
    document.removeEventListener('click', this.chooseInput, true);
    this.disconnectLifecycle();
    document.documentElement.classList.remove('native-mobile', 'native-touch-active');
    this.panel.remove();
  }
}
