export class CameraCountdown {
  private readonly badge = document.createElement('div');
  private elapsed = 0;

  constructor(host: HTMLElement) {
    this.badge.className = 'camera-countdown';
    this.badge.setAttribute('role', 'status');
    this.hide();
    host.append(this.badge);
  }

  ready(deltaMs: number, reliable: boolean, label = '準備開始') {
    if (this.elapsed >= 3000) return true;
    if (!reliable) {
      this.reset();
      return false;
    }
    this.elapsed += deltaMs;
    if (this.elapsed >= 3000) {
      this.hide();
      return true;
    }
    const text = label + ' ' + Math.ceil((3000 - this.elapsed) / 1000);
    if (this.badge.textContent !== text) this.badge.textContent = text;
    this.badge.hidden = false;
    return false;
  }

  finish() {
    this.elapsed = 3000;
    this.hide();
  }

  hide() { this.badge.hidden = true; }

  reset() {
    this.elapsed = 0;
    this.hide();
  }
}
