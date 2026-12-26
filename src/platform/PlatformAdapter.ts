export type PlatformName = 'web' | 'electron' | 'android' | 'ios';
export type LifecycleState = 'suspend' | 'resume';
type CameraDevices = Pick<MediaDevices, 'getUserMedia'>;

export interface PlatformEnvironment {
  nativePlatform?: string;
  protocol?: string;
  secureContext?: boolean;
  mediaDevices?: CameraDevices;
  window?: Window;
  document?: Document;
}

export interface PlatformAdapter {
  readonly name: PlatformName;
  readonly nativeTouch: boolean;
  readonly secureContext: boolean;
  readonly mediaDevices: CameraDevices | undefined;
  openCamera(constraints: MediaStreamConstraints, devices?: CameraDevices): Promise<MediaStream>;
  assetPath(relative: string, base?: string): string;
  setFullscreen(enabled: boolean): Promise<boolean>;
  onLifecycle(listener: (state: LifecycleState) => void): () => void;
  connectNativeLifecycle(): () => void;
}

export function platformName(nativePlatform?: string, protocol?: string): PlatformName {
  if (nativePlatform === 'android' || nativePlatform === 'ios') return nativePlatform;
  return protocol === 'garden:' ? 'electron' : 'web';
}

export function assetPath(relative: string, base = import.meta.env?.BASE_URL ?? '/'): string {
  if (/^[a-z][a-z\d+.-]*:/i.test(relative) || relative.includes('\\') || relative.split('/').includes('..')) {
    throw new Error('Assets must use a local resource path.');
  }
  return `${base.replace(/\/?$/, '/')}${relative.replace(/^\/+/, '')}`;
}

export function createPlatformAdapter(environment: PlatformEnvironment): PlatformAdapter {
  const name = platformName(environment.nativePlatform, environment.protocol);
  const nativeTouch = name === 'android' || name === 'ios';
  const host = environment.window;
  const document = environment.document;
  return {
    name, nativeTouch, secureContext: environment.secureContext ?? false, mediaDevices: environment.mediaDevices,
    assetPath,
    openCamera(constraints, devices = environment.mediaDevices) {
      // Native shells apply their OS permission gates to the same WebRTC request.
      if (constraints.audio !== false || !constraints.video) {
        return Promise.reject(new DOMException('Only video camera access is supported.', 'NotAllowedError'));
      }
      if (!devices) return Promise.reject(new DOMException('Camera capture is unavailable.', 'NotSupportedError'));
      return devices.getUserMedia(constraints);
    },
    async setFullscreen(enabled) {
      if (nativeTouch) return enabled;
      if (!document) return false;
      try {
        if (enabled && !document.fullscreenElement) await document.documentElement.requestFullscreen();
        else if (!enabled && document.fullscreenElement) await document.exitFullscreen();
        return Boolean(document.fullscreenElement) === enabled;
      } catch { return false; }
    },
    onLifecycle(listener) {
      const suspend = () => listener('suspend');
      const resume = () => { if (!document?.hidden) listener('resume'); };
      const visibility = () => listener(document?.hidden ? 'suspend' : 'resume');
      host?.addEventListener('blur', suspend);
      host?.addEventListener('focus', resume);
      document?.addEventListener('visibilitychange', visibility);
      return () => {
        host?.removeEventListener('blur', suspend);
        host?.removeEventListener('focus', resume);
        document?.removeEventListener('visibilitychange', visibility);
      };
    },
    connectNativeLifecycle() {
      if (!nativeTouch || !host) return () => {};
      // Keep the game on standard browser events; native APIs stay outside scenes.
      const suspend = () => host.dispatchEvent(new Event('blur'));
      host.addEventListener('motiongarden:native-pause', suspend);
      return () => host.removeEventListener('motiongarden:native-pause', suspend);
    },
  };
}

export function getPlatformAdapter(): PlatformAdapter {
  const host = typeof window === 'undefined' ? undefined : window;
  const native = (host as (Window & { Capacitor?: { getPlatform?: () => string } }) | undefined)?.Capacitor;
  return createPlatformAdapter({
    nativePlatform: native?.getPlatform?.(), protocol: host?.location?.protocol,
    secureContext: globalThis.isSecureContext, mediaDevices: globalThis.navigator?.mediaDevices,
    window: host, document: typeof document === 'undefined' ? undefined : document,
  });
}
