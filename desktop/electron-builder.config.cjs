/**
 * Installer configuration (https://www.electron.build/configuration).
 *
 * The node-llama-cpp file rules follow the official Electron template that
 * ships with node-llama-cpp (templates/electron-typescript-react): keep only
 * this platform's prebuilt binaries and never pack them into the asar archive.
 *
 * Each OS must be built on that OS: node-llama-cpp only downloads binaries for
 * the machine running `npm install`. CI does this (.github/workflows/release.yml).
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = {
  appId: 'app.studytwin.desktop',
  productName: 'Study Twin',
  executableName: 'study-twin',
  copyright: 'Study Twin contributors',
  asar: true,
  directories: { output: 'release', buildResources: 'build' },
  icon: 'build/icon.png',
  // dev runs src/main.js directly; the installed app runs the bundle.
  extraMetadata: { main: 'dist-electron/main.js' },

  files: [
    'dist-electron/**/*',
    'package.json',
    '!node_modules/node-llama-cpp/bins/**/*',
    'node_modules/node-llama-cpp/bins/${os}-${arch}*/**/*',
    '!node_modules/node-llama-cpp/llama/localBuilds/**/*',
    'node_modules/node-llama-cpp/llama/localBuilds/${os}-${arch}*/**/*',
    '!node_modules/@node-llama-cpp/*/bins/**/*',
    'node_modules/@node-llama-cpp/${os}-${arch}*/bins/**/*',
    // Leave out the CUDA builds (~600 MB). The Vulkan build (~75 MB) still uses
    // NVIDIA, AMD and Intel GPUs; getLlama({ gpu: 'auto' }) falls back to it, then to CPU.
    '!node_modules/@node-llama-cpp/*-cuda*/**/*',
  ],
  asarUnpack: [
    'node_modules/node-llama-cpp/bins',
    'node_modules/node-llama-cpp/llama/localBuilds',
    'node_modules/@node-llama-cpp/*',
  ],
  extraResources: [
    { from: '../frontend/dist', to: 'frontend' }, // served as app://bundle (main.js FRONTEND_DIST)
    { from: '../shared/licences', to: 'licences' }, // e.g. CreativeML OpenRAIL-M for the picture model
  ],

  // No paid signing certificate yet: give the macOS app an ad-hoc signature so
  // Apple Silicon does not report it as "damaged" (same as the template).
  async afterPack(context) {
    if (context.electronPlatformName !== 'darwin') return;
    const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  },

  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    artifactName: 'StudyTwin-Setup-${version}-${arch}.${ext}',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    // Keep study data and multi-GB models if the app is uninstalled or reinstalled.
    deleteAppDataOnUninstall: false,
    shortcutName: 'Study Twin',
  },
  mac: {
    target: [{ target: 'dmg', arch: ['arm64'] }, { target: 'zip', arch: ['arm64'] }],
    category: 'public.app-category.education',
    artifactName: 'StudyTwin-${version}-mac-${arch}.${ext}',
  },
  linux: {
    target: [{ target: 'AppImage', arch: ['x64'] }, { target: 'deb', arch: ['x64'] }],
    category: 'Education',
    syncDesktopName: true,
    synopsis: 'Offline AI tutor that learns how you study',
    maintainer: 'Study Twin <studytwin@users.noreply.github.com>',
    artifactName: 'StudyTwin-${version}-linux-${arch}.${ext}',
  },
  deb: {
    // electron-builder's defaults plus libgomp1, which the optional picture engine (sd-cli) needs.
    depends: ['libgtk-3-0', 'libnotify4', 'libnss3', 'libxss1', 'libxtst6', 'xdg-utils', 'libatspi2.0-0', 'libuuid1', 'libsecret-1-0', 'libgomp1'],
  },
  publish: null, // releases are uploaded by the GitHub workflow, not by electron-builder
};
