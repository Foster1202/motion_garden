import type { AudioManager } from './AudioManager';

export const MENU_BGM_ID = 'garden-morning';
export const BGM_TRACKS = [
  { id: MENU_BGM_ID, title: 'Garden Morning', scene: '主頁', bpm: 80 },
  { id: 'little-harvest', title: 'Little Harvest', scene: '拔蘿蔔', bpm: 96 },
  { id: 'berry-bounce', title: 'Berry Bounce', scene: '莓果大豐收', bpm: 110 },
  { id: 'orchard-waltz', title: 'Orchard Waltz', scene: '摘蘋果', bpm: 90 },
  { id: 'starlit-journey', title: 'Starlit Journey', scene: '阿兔回家', bpm: 104 },
] as const;

export const bgmUrl = (id: string) => `${import.meta.env?.BASE_URL ?? '/'}assets/audio/bgm/${id}.flac`;

export function playSceneBgm(audio: AudioManager, id: string): void {
  void audio.registerBgm(id, bgmUrl(id));
  audio.playBgm(id);
}
