const KEYS = ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE'];

export class OrchardControls {
  private readonly keys = new Set<string>();
  private cameraAnchor?: number;
  private actionUntil = 0;
  private assisting = false;
  private paused = true;

  constructor(private readonly onPause: () => void) {
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
  }

  private readonly down = (event: KeyboardEvent) => {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      this.onPause();
      return;
    }
    if (this.paused || !KEYS.includes(event.code)
      || (event.target instanceof HTMLElement && event.target.matches('input, select, textarea, [contenteditable="true"]'))) return;
    event.preventDefault();
    this.keys.add(event.code);
    this.assisting = true;
  };

  private readonly up = (event: KeyboardEvent) => {
    if (this.keys.delete(event.code) && (event.code === 'KeyQ' || event.code === 'KeyE')) {
      // Allow the release gesture to finish before accepting another camera gesture.
      this.actionUntil = performance.now() + 300;
    }
  };

  get left() { return this.keys.has('KeyQ'); }
  get right() { return this.keys.has('KeyE'); }
  get action() { return this.left || this.right || performance.now() < this.actionUntil; }
  get active() { return this.assisting || this.keys.size > 0 || this.action; }

  move(x: number, cameraX: number | undefined, reliable: boolean, step: number, follow: number) {
    if (reliable) this.assisting = false;
    const direction = Number(this.keys.has('KeyD') || this.keys.has('ArrowRight'))
      - Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft'));
    if (direction) {
      this.cameraAnchor = cameraX ?? 0;
      return x + direction * step;
    }
    if (cameraX === undefined) return x;
    // Keep a keyboard position until the player deliberately moves again.
    if (this.cameraAnchor !== undefined && Math.abs(cameraX - this.cameraAnchor) < .14) return x;
    this.cameraAnchor = undefined;
    return Math.abs(cameraX - x) < .001 ? cameraX : x + (cameraX - x) * follow;
  }

  pause() {
    this.paused = true;
    this.keys.clear();
    this.assisting = false;
    this.cameraAnchor = undefined;
    this.actionUntil = 0;
  }

  resume() { this.paused = false; }

  destroy() {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    this.pause();
  }
}
