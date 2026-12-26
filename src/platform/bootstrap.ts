import { getPlatformAdapter } from './PlatformAdapter';
import { NativeTouchControls } from './input/NativeTouchControls';

export function installPlatform() {
  const adapter = getPlatformAdapter();
  const disconnect = adapter.connectNativeLifecycle();
  const touch = adapter.nativeTouch
    ? new NativeTouchControls(document.getElementById('game-ui')!, document.getElementById('game-frame')!) : undefined;
  return { adapter, dispose() { touch?.destroy(); disconnect(); } };
}
