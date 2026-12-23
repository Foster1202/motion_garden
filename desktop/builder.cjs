module.exports = {
  appId: 'com.motiongarden.game',
  productName: '動態花園',
  directories: { app: '.desktop-stage', output: 'release', buildResources: 'desktop' },
  files: ['dist/**/*', 'desktop/*.cjs', 'package.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md', '!**/node_modules/**'],
  extraResources: [
    { from: 'node_modules/electron/dist/LICENSE', to: 'licenses/Electron-LICENSE' },
    { from: 'node_modules/electron/dist/LICENSES.chromium.html', to: 'licenses/LICENSES.chromium.html' },
  ],
  asar: true,
  npmRebuild: false,
  electronDist: 'node_modules/electron/dist',
  mac: {
    category: 'public.app-category.games',
    target: [{ target: 'dir', arch: ['arm64'] }],
    icon: 'desktop/icon.icns',
    identity: '-',
    hardenedRuntime: false,
    notarize: false,
    extendInfo: {
      CFBundleDisplayName: '動態花園',
      NSCameraUsageDescription: '動態花園使用相機在本機辨識動作，讓阿兔跟隨你活動。影像不會錄影或上傳。',
    },
  },
};
