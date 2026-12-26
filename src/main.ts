import Phaser from 'phaser';
import { gameConfig } from './game/config';
import { PerformancePanel } from './game/performance/PerformancePanel';
import './style.css';
import { installPlatform } from './platform/bootstrap';

const platform = installPlatform();
export const game = new Phaser.Game(gameConfig);
new PerformancePanel(game, document.querySelector<HTMLElement>('#game-frame')!);
window.addEventListener('pagehide', () => platform.dispose(), { once: true });
if (import.meta.hot) import.meta.hot.dispose(() => { platform.dispose(); game.destroy(true); });
