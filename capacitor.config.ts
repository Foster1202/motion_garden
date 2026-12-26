import type { CapacitorConfig } from '@capacitor/cli';
import packageJson from './package.json';

const config: CapacitorConfig = {
  appId: 'com.motiongarden.game',
  appName: '動態花園',
  webDir: 'dist/app',
  backgroundColor: '#edf0e6',
  zoomEnabled: false,
  loggingBehavior: 'debug',
  server: { hostname: 'localhost', androidScheme: 'https', cleartext: false },
  android: {
    allowMixedContent: false,
    minWebViewVersion: 108,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#edf0e6',
    appendUserAgent: ` MotionGardenAndroid/${packageJson.version}`,
  },
  plugins: {
    CapacitorHttp: { enabled: false },
    CapacitorCookies: { enabled: false },
    SystemBars: { insetsHandling: 'native' },
  },
};

export default config;
