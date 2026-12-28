import { CARROT_DURATIONS, HOME_STEPS, DEFAULT_GAME_SETTINGS, GAME_SETTING_LIMITS, getGameSettings, saveGameSettings, type GameSettings, type NumericGameSetting } from './gameSettings';
import { BERRY_CONFIG as C } from '../berry/berryConfig';
import { APPLE_CONFIG } from '../apple/appleConfig';
import type { AudioManager } from '../systems/AudioManager';
import { BgmPreviewPanel } from './BgmPreviewPanel';

const FIELDS: readonly [NumericGameSetting, string, string, number][] = [
  ['standingAngle', '站立觸發角度（°）', '膝角達到此值即視為企直。', 1],
  ['bendingAngle', '屈膝觸發角度（°）', '膝角低於此值即視為屈膝；數值越大，越容易觸發，毋須追求深蹲。', 1],
  ['bendHoldMs', '屈膝保持時間（毫秒）', '保持多久才捉實蘿蔔。', 50],
  ['standHoldMs', '站立保持時間（毫秒）', '企直保持多久才拔出蘿蔔。', 50],
  ['smoothingAlpha', '姿勢平滑係數', '越低越平滑；越高反應越快。', 0.05],
  ['debounceMs', '姿勢確認時間（毫秒）', '動作穩定多久才確認，減少誤觸。', 50],
  ['confidenceThreshold', '追蹤可信度門檻', '越高越嚴格；降低可能增加誤判。', 0.05],
  ['mocapGain', '3D 動作幅度', '調整兔子跟隨動作的幅度，不改變拔蘿蔔門檻。', 0.05],
  ['mocapSmoothingAlpha', '3D 動作平滑係數', '越低越平滑；越高反應越快。', 0.05],
  ['rabbitScale', '3D 兔子大小', '調整模型顯示比例。', 0.05],
];

export class SettingsPanel {
  private readonly dialog = document.createElement('dialog');
  private readonly inputs = new Map<NumericGameSetting, HTMLInputElement>();
  private readonly showBodyKeypoints = document.createElement('input');
  private readonly backgroundProcessing = document.createElement('input');
  private readonly backgroundMode = document.createElement('select');
  private readonly backgroundModeLabel = document.createElement('label');
  private readonly backgroundModeHint = document.createElement('small');
  private readonly lowPerformanceMode = document.createElement('input');
  private readonly showPerformanceMetrics = document.createElement('input');
  private readonly carrotDuration = document.createElement('select');
  private readonly homeSteps = document.createElement('select');
  private readonly appleEasyMode = document.createElement('input');
  private readonly berryUntimed = document.createElement('input');
  private readonly berryDuration = document.createElement('select');
  private readonly appleDuration = document.createElement('select');
  private readonly sfxEnabled = document.createElement('input');
  private readonly sfxVolume = document.createElement('input');
  private readonly sfxVolumeOutput = document.createElement('output');
  private readonly voiceEnabled = document.createElement('input');
  private readonly voiceVolume = document.createElement('input');
  private readonly voiceVolumeOutput = document.createElement('output');
  private readonly bgmEnabled = document.createElement('input');
  private readonly bgmVolume = document.createElement('input');
  private readonly bgmVolumeOutput = document.createElement('output');
  private readonly error = document.createElement('p');
  private bgmPreview?: BgmPreviewPanel;
  private closed = false;

  constructor(host: HTMLElement, private readonly audioManager: AudioManager, private readonly onClose: () => void) {
    this.dialog.className = 'game-settings';
    this.dialog.setAttribute('aria-labelledby', 'game-settings-title');
    const form = document.createElement('form');
    const heading = document.createElement('h2');
    heading.id = 'game-settings-title';
    // Focusing a select on dialog entry can open the native picker on touch devices.
    heading.tabIndex = -1;
    heading.autofocus = true;
    heading.textContent = '設置';
    const intro = document.createElement('p');
    intro.textContent = '設定會儲存在此瀏覽器。音訊及效能數據即時套用，其他設定於下一局生效。';
    form.append(heading, intro);
    const fields = document.createElement('div');
    fields.className = 'game-settings-fields';
    const games = document.createElement('fieldset');
    games.className = 'game-settings-preview';
    const gamesLegend = document.createElement('legend');
    gamesLegend.textContent = '遊戲玩法';
    games.append(gamesLegend);
    for (const [select, key, title, choices, unit] of [
      [this.carrotDuration, 'carrotDurationSeconds', '拔蘿蔔挑戰時間', CARROT_DURATIONS, '秒'],
      [this.homeSteps, 'homeSteps', '阿兔回家路程', HOME_STEPS, '步'],
      [this.berryDuration, 'berryDurationSeconds', '莓果挑戰時間', C.durationOptions, '秒'],
      [this.appleDuration, 'appleDurationSeconds', '摘蘋果挑戰時間', APPLE_CONFIG.durationOptions, '秒'],
    ] as const) {
      const label = document.createElement('label');
      select.name = key;
      for (const choice of choices) select.add(new Option(`${choice} ${unit}`, String(choice)));
      label.append(title, select);
      games.append(label);
    }
    this.berryUntimed.addEventListener('change', () => { this.berryDuration.disabled = this.berryUntimed.checked; });
    fields.append(games);
    const performance = document.createElement('fieldset');
    performance.className = 'game-settings-preview';
    const performanceLegend = document.createElement('legend');
    performanceLegend.textContent = '效能';
    performance.append(performanceLegend);
    for (const [group, input, name, title, hint] of [
      [games, this.berryUntimed, 'berryUntimed', '莓果不限時', '按自己節奏收集，隨時按「完成」結算。'],
      [games, this.appleEasyMode, 'appleEasyMode', '摘蘋果簡易模式', '摘到蘋果後，行返籃子旁就會自動放入。'],
      [performance, this.lowPerformanceMode, 'lowPerformanceMode', '低效能模式', '適合 Raspberry Pi 或較慢的電腦。降低相機解像度、姿勢取樣頻率及 3D 畫質。'],
      [performance, this.showPerformanceMetrics, 'showPerformanceMetrics', '顯示效能數據', '顯示推論時間、畫面更新率及相機實際解像度。'],
    ] as const) {
      const field = document.createElement('div');
      const label = document.createElement('label');
      label.className = 'game-settings-switch';
      input.type = 'checkbox';
      input.name = name;
      const help = document.createElement('small');
      help.id = `settings-help-${name}`;
      help.textContent = hint;
      input.setAttribute('aria-describedby', help.id);
      label.append(input, title);
      field.append(label, help);
      group.append(field);
    }
    this.lowPerformanceMode.addEventListener('change', () => this.updateBackgroundMode());
    fields.append(performance);
    const audio = document.createElement('fieldset');
    audio.className = 'game-settings-audio';
    const audioLegend = document.createElement('legend');
    audioLegend.textContent = '音訊';
    audio.append(audioLegend);
    for (const [enabled, volume, output, name, caption] of [
      [this.sfxEnabled, this.sfxVolume, this.sfxVolumeOutput, 'sfx', '音效'],
      [this.voiceEnabled, this.voiceVolume, this.voiceVolumeOutput, 'voice', '語音'],
      [this.bgmEnabled, this.bgmVolume, this.bgmVolumeOutput, 'bgm', '背景音樂'],
    ] as const) {
      const enabledLabel = document.createElement('label');
      enabledLabel.className = 'game-settings-switch';
      enabled.type = 'checkbox';
      enabled.name = `${name}Enabled`;
      const enabledCaption = document.createElement('span');
      enabledCaption.textContent = `${caption}開關`;
      enabledLabel.append(enabled, enabledCaption);
      const volumeLabel = document.createElement('label');
      const volumeCaption = document.createElement('span');
      volumeCaption.textContent = `${caption}音量`;
      volume.type = 'range';
      volume.name = `${name}Volume`;
      volume.id = `settings-${name}-volume`;
      volume.min = '0';
      volume.max = '1';
      volume.step = name === 'bgm' ? '0.01' : '0.05';
      volume.setAttribute('aria-label', `${caption}音量`);
      output.setAttribute('for', volume.id);
      output.setAttribute('aria-label', `目前${caption}音量`);
      volumeLabel.append(volumeCaption, volume, output);
      enabled.addEventListener('change', () => this.updateAudioControls());
      volume.addEventListener('input', () => this.updateAudioControls());
      audio.append(enabledLabel, volumeLabel);
    }
    const listen = document.createElement('button');
    listen.type = 'button';
    listen.className = 'bgm-preview-entry';
    listen.dataset.action = 'bgm-preview';
    listen.textContent = 'BGM 音樂試聽';
    listen.setAttribute('aria-haspopup', 'dialog');
    listen.addEventListener('click', () => {
      this.bgmPreview = new BgmPreviewPanel(this.dialog, this.audioManager, this.bgmVolume.valueAsNumber, () => {
        this.bgmPreview = undefined;
        if (!this.closed) listen.focus({ preventScroll: true });
      });
    });
    audio.append(listen);
    fields.append(audio);
    const preview = document.createElement('fieldset');
    preview.className = 'game-settings-preview';
    const legend = document.createElement('legend');
    legend.textContent = '鏡頭預覽';
    preview.append(legend);
    for (const [input, name, title] of [
      [this.showBodyKeypoints, 'showBodyKeypoints', '顯示身體關鍵點'],
      [this.backgroundProcessing, 'backgroundProcessing', '背景處理'],
    ] as const) {
      const label = document.createElement('label');
      label.className = 'game-settings-switch';
      input.type = 'checkbox';
      input.name = name;
      const caption = document.createElement('span');
      caption.textContent = title;
      label.append(input, caption);
      preview.append(label);
    }
    this.backgroundModeLabel.className = 'game-settings-background-mode';
    const modeCaption = document.createElement('span');
    modeCaption.textContent = '背景效果';
    this.backgroundMode.name = 'backgroundMode';
    for (const [value, title] of [['blur', '模糊'], ['gray', '灰色']] as const) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = title;
      this.backgroundMode.append(option);
    }
    this.backgroundModeLabel.append(modeCaption, this.backgroundMode);
    this.backgroundModeHint.className = 'game-settings-background-mode';
    this.backgroundModeHint.textContent = '低效能模式會暫停背景處理。';
    this.backgroundModeHint.id = 'settings-background-mode-hint';
    this.backgroundProcessing.setAttribute('aria-describedby', this.backgroundModeHint.id);
    preview.append(this.backgroundModeLabel, this.backgroundModeHint);
    this.backgroundProcessing.addEventListener('change', () => this.updateBackgroundMode());
    fields.append(preview);
    for (const [key, title, help, step] of FIELDS) {
      const label = document.createElement('label');
      const caption = document.createElement('span');
      caption.textContent = title;
      const input = document.createElement('input');
      input.type = 'number';
      input.name = key;
      input.min = String(GAME_SETTING_LIMITS[key][0]);
      input.max = String(GAME_SETTING_LIMITS[key][1]);
      input.step = String(step);
      const hint = document.createElement('small');
      hint.id = `settings-help-${key}`;
      hint.textContent = `${help} 範圍 ${input.min}–${input.max}。`;
      input.setAttribute('aria-describedby', hint.id);
      label.append(caption, input, hint);
      fields.append(label);
      this.inputs.set(key, input);
    }
    this.setValues(getGameSettings());
    this.error.className = 'game-settings-error';
    this.error.setAttribute('role', 'alert');
    const actions = document.createElement('div');
    actions.className = 'game-settings-actions';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = '恢復預設';
    reset.addEventListener('click', () => { this.setValues(DEFAULT_GAME_SETTINGS); this.error.textContent = '已填入預設值，按「儲存」後生效。'; });
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => this.destroy());
    const save = document.createElement('button');
    save.type = 'submit';
    save.textContent = '儲存';
    actions.append(reset, cancel, save);
    form.append(fields, this.error, actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const numeric = Object.fromEntries([...this.inputs].map(([key, input]) => [key, input.valueAsNumber])) as Pick<GameSettings, NumericGameSetting>;
      const settings: GameSettings = { ...numeric,
        lowPerformanceMode: this.lowPerformanceMode.checked,
        showPerformanceMetrics: this.showPerformanceMetrics.checked,
        showBodyKeypoints: this.showBodyKeypoints.checked,
        backgroundProcessing: this.backgroundProcessing.checked,
        backgroundMode: this.backgroundMode.value as GameSettings['backgroundMode'],
        carrotDurationSeconds: Number(this.carrotDuration.value) as GameSettings['carrotDurationSeconds'],
        homeSteps: Number(this.homeSteps.value) as GameSettings['homeSteps'],
        berryUntimed: this.berryUntimed.checked,
        appleEasyMode: this.appleEasyMode.checked,
        berryDurationSeconds: Number(this.berryDuration.value) as GameSettings['berryDurationSeconds'],
        appleDurationSeconds: Number(this.appleDuration.value) as GameSettings['appleDurationSeconds'],
        sfxEnabled: this.sfxEnabled.checked,
        sfxVolume: this.sfxVolume.valueAsNumber,
        voiceEnabled: this.voiceEnabled.checked,
        voiceVolume: this.voiceVolume.valueAsNumber,
        bgmEnabled: this.bgmEnabled.checked,
        bgmVolume: this.bgmVolume.valueAsNumber,
      };
      try { saveGameSettings(settings); this.destroy(); }
      catch (error) { this.error.textContent = error instanceof Error ? error.message : '未能儲存設定，請檢查瀏覽器儲存權限。'; }
    });
    this.dialog.addEventListener('cancel', event => { event.preventDefault(); this.destroy(); });
    this.dialog.append(form);
    host.append(this.dialog);
    this.dialog.showModal();
  }

  private setValues(settings: Readonly<GameSettings>): void {
    for (const [key, input] of this.inputs) input.value = String(settings[key]);
    this.lowPerformanceMode.checked = settings.lowPerformanceMode;
    this.showPerformanceMetrics.checked = settings.showPerformanceMetrics;
    this.showBodyKeypoints.checked = settings.showBodyKeypoints;
    this.backgroundProcessing.checked = settings.backgroundProcessing;
    this.backgroundMode.value = settings.backgroundMode;
    this.carrotDuration.value = String(settings.carrotDurationSeconds);
    this.homeSteps.value = String(settings.homeSteps);
    this.berryUntimed.checked = this.berryDuration.disabled = settings.berryUntimed;
    this.appleEasyMode.checked = settings.appleEasyMode;
    this.berryDuration.value = String(settings.berryDurationSeconds);
    this.appleDuration.value = String(settings.appleDurationSeconds);
    this.sfxEnabled.checked = settings.sfxEnabled;
    this.sfxVolume.value = String(settings.sfxVolume);
    this.voiceEnabled.checked = settings.voiceEnabled;
    this.voiceVolume.value = String(settings.voiceVolume);
    this.bgmEnabled.checked = settings.bgmEnabled;
    this.bgmVolume.value = String(settings.bgmVolume);
    this.updateAudioControls();
    this.updateBackgroundMode();
  }

  private updateAudioControls(): void {
    for (const [enabled, volume, output] of [
      [this.sfxEnabled, this.sfxVolume, this.sfxVolumeOutput],
      [this.voiceEnabled, this.voiceVolume, this.voiceVolumeOutput],
      [this.bgmEnabled, this.bgmVolume, this.bgmVolumeOutput],
    ] as const) {
      volume.disabled = !enabled.checked;
      const percentage = `${Math.round(volume.valueAsNumber * 100)}%`;
      output.value = percentage;
      volume.setAttribute('aria-valuetext', percentage);
    }
  }

  private updateBackgroundMode(): void {
    const low = this.lowPerformanceMode.checked;
    this.backgroundProcessing.disabled = low;
    this.backgroundModeHint.hidden = !low;
    this.backgroundMode.disabled = low || !this.backgroundProcessing.checked;
    this.backgroundModeLabel.hidden = this.backgroundMode.disabled;
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.bgmPreview?.destroy();
    this.dialog.close();
    this.dialog.remove();
    this.onClose();
  }
}
