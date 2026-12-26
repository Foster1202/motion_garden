const base = { ...require('./builder.cjs') };
// Universal packaging needs a separate Electron distribution for each architecture.
delete base.electronDist;

const credentials = ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'];
const configured = credentials.filter(name => process.env[name]?.trim());
if (configured.length > 0 && configured.length !== credentials.length) {
  const missing = credentials.filter(name => !configured.includes(name));
  throw new Error(`Incomplete Mac release signing configuration. Set all five credentials; missing: ${missing.join(', ')}.`);
}
const releaseSigning = configured.length === credentials.length;
if (!releaseSigning) {
  // GitHub passes unset optional Secrets as empty strings; builder treats those as file paths.
  for (const name of credentials) delete process.env[name];
}
const mac = {
  ...base.mac,
  target: [{ target: 'dmg', arch: ['universal'] }],
  hardenedRuntime: releaseSigning,
  notarize: releaseSigning,
};
if (releaseSigning) {
  // Let electron-builder select the supplied Developer ID Application identity.
  delete mac.identity;
  mac.entitlements = 'desktop/entitlements.mac.plist';
  mac.entitlementsInherit = 'desktop/entitlements.mac.inherit.plist';
}

module.exports = {
  ...base,
  directories: { ...base.directories, output: 'release/installers' },
  artifactName: 'Motion-Garden-mac-universal.${ext}',
  publish: null,
  forceCodeSigning: releaseSigning,
  mac,
  dmg: {
    title: '動態花園',
    format: 'UDZO',
    sign: releaseSigning,
    backgroundColor: '#f3f5e9',
    iconSize: 128,
    window: { width: 600, height: 380 },
    contents: [
      { x: 160, y: 180, type: 'file' },
      { x: 440, y: 180, type: 'link', path: '/Applications' },
    ],
  },
};
