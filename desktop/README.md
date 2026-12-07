# Adaptive Study Twin: desktop app (Electron)

Offline tutor: the model runs on this computer through node-llama-cpp in the
Electron **main** process. The React UI (in `../frontend`) talks to it only
through the preload bridge (`src/preload.cjs`). Context isolation and the
sandbox are on, and Node integration is off.

```
shared/            code used by BOTH apps (laptop + Android)
  llm.js           the one LLM interface; prompts.js, context.js, json.js, models.js
  store.js         on-device SQLite storage: chats, notes, quizzes, topic mastery, settings
  retrieval.js     notes chunking + BM25 search with page citations
  quiz.js          5-question quiz: JSON schema, validation, retries, scoring by option index
  learner.js       learning-style model (Bayesian bandit: learns how this student learns best)
  adaptive.js      topic mastery and weak topics
  tutor.js         builds each tutor turn (style + weak topics + cited notes)
  diagram.js       on-demand Mermaid diagrams, validated and retried
  studyPlan.js     daily plan from weak topics
desktop/src/
  main.js          window, CSP, IPC handlers (llm:*, db:call with a method allowlist)
  preload.cjs      window.studyTwinNative.llm / .db bridge
  sqliteAdapter.js node:sqlite (built into Electron/Node 24, no native addon)
  modelManager.js  device check, download lifecycle, delete
  downloader.js    resumable HTTP download + SHA-256 verification
  llamaEngine.js   node-llama-cpp wrapper (streaming, abort, JSON grammar)
frontend/src/llm/  picks the engine for the platform; features import `llm` from here
frontend/src/data/ store.js (renderer side of the database), parseFile.js (PDF/DOCX/TXT on device)
```

## Run (development)

```bash
cd frontend && npm install && npm run build      # UI -> frontend/dist
cd ../desktop && npm install
npx electron .                                   # loads frontend/dist via app://
```

For live UI reloads, run `npm run dev` in `frontend` and `npm run dev` here instead.

The database is `studytwin.db` and models are stored in the app's user-data folder: `%APPDATA%\Study Twin` on Windows,
`~/Library/Application Support/Study Twin` on macOS, `~/.config/Study Twin` on Linux. Downloads resume automatically after a crash or restart, unless the user pressed Pause.

## Tests

```bash
npm test                                          # downloader + model manager (local HTTP server)
cd ../frontend && npx vitest run                  # shared layer + UI adapter
node scripts/realModelCheck.js qwen3-0.6b-q8 ./.models-check   # REAL download + engine
node scripts/electronSmoke.js                     # drives the real app UI (model must be installed)
node scripts/electronPhase2.js <profileDir> [shotsDir]   # notes+sources, diagram, quiz, dashboard, plan, restart
node scripts/electronVisuals.js online <profileDir>      # Wikimedia image search + keep (needs internet)
node scripts/electronVisuals.js offline <profileDir>     # graph + drawn picture + kept image, network off
node scripts/electronTour.js <profileDir> [shotsDir]      # screenshots of every page, light and dark
STUDYTWIN_APP_BINARY=<installed exe> node scripts/electronPackagedCheck.js <profileDir>   # checks an installed build
```

Every script above also drives an installed build when `STUDYTWIN_APP_BINARY` points at its executable.

## Visuals and the internet

Graphs, diagrams and drawn pictures are made on the device and work offline:
the model writes a chart spec (points are computed by the app with a safe maths
parser) or an SVG drawing (cleaned with a strict allowlist and shown as an image).

"Find real images" is the only feature besides the model download that uses the
internet, and only when the student presses it. The main process sends just the
search words to Wikimedia Commons (`web:searchImages`; only `commons.wikimedia.org`
and `upload.wikimedia.org` are contacted, with a generic User-Agent). Results
without a licence are dropped. Pictures the student keeps are stored in SQLite
with title, author, licence and source link, and show offline later.

## Optional picture model (Stable Diffusion 1.5)

"Generate image" makes a realistic picture on the device. It is an optional
download of about 1.8 GB: stable-diffusion.cpp's `sd-cli` (MIT, release
`master-1203-da1c031`) plus Stable Diffusion 1.5 Q8_0 GGUF (CreativeML OpenRAIL-M).
Both are pinned by URL and SHA-256 in `shared/imageModels.js`. The licence and its
use restrictions are shown and must be accepted before download; the full text is
in `shared/licences/creativeml-openrail-m.txt`.

- The engine zip is verified, unpacked by `src/unzip.js` (no dependency) and run
  as a separate process with an argument list (never a shell).
- Settings: DPM++ 2M Karras, 12 steps, cfg 7, 512x512. In WSL with 16 threads one
  picture took about 146 s and 2 GB RAM. The LCM-LoRA was tested and dropped
  (broken pictures at runtime on Q8_0 weights; merging crashed this build).
- The tutor model writes the picture description; the student can edit it.
  Prompts are filtered for unsuitable content and a negative prompt is always used.
- Linux needs the system library `libgomp1`.
- Windows Smart App Control blocks the unsigned `sd-cli.exe` just like Electron,
  so it needs a code-signed build (see "Code signing" below).

## Build installers

```bash
cd desktop
npm run pack     # unpacked app in release/<os>-unpacked, quick to test
npm run dist     # installers in release/
```

Both commands build the UI (`frontend/dist`), bundle the main process with
esbuild (`dist-electron/main.js`, which pulls in `../shared`), then run
electron-builder with `electron-builder.config.cjs`.

| OS | Output | Notes |
| --- | --- | --- |
| Windows x64 | `StudyTwin-Setup-<v>-x64.exe` (NSIS, per-user) | uninstalling keeps study data and models |
| macOS Apple Silicon | `StudyTwin-<v>-mac-arm64.dmg` / `.zip` | ad-hoc signed only |
| Linux x64 | `.AppImage`, `.deb` | the `.deb` depends on `libgomp1` for the picture engine |

- **Build each OS on that OS.** node-llama-cpp downloads native binaries only
  for the machine running `npm install`, so it cannot cross-package. CI does this.
- **GPU:** installers include node-llama-cpp's CPU and Vulkan builds (Metal on
  macOS) and leave out CUDA, which would add about 600 MB. Vulkan covers NVIDIA, AMD
  and Intel GPUs; `STUDYTWIN_GPU=off` forces the CPU.
- **Models are not bundled.** The app downloads the tutor model (and, if the
  user agrees to its licence, the picture model) on first run, checks SHA-256,
  and resumes interrupted downloads.
- The icon is `build/icon.png`, made by `npx electron scripts/makeIcon.cjs`.

Measured on a Linux x64 build: AppImage 196 MB, `.deb` 160 MB. The installed
AppImage passed `electronPackagedCheck.js` (answer from Gemma in 16 s, a second
launch only refocuses the first window, `STUDYTWIN_DEV_URL` ignored).

## Releases (GitHub Actions)

- `.github/workflows/ci.yml` runs lint, tests, the UI build and the main-process
  bundle on every push to `main` and on pull requests.
- `.github/workflows/release.yml` builds the installers on Windows, macOS and Linux.
  To publish a version:

  ```bash
  # 1. bump "version" in desktop/package.json, commit
  git tag v0.2.0
  git push origin main v0.2.0
  ```

  The workflow refuses a tag that does not match `package.json`, runs the tests,
  builds all installers and creates a **draft** release with them and
  `SHA256SUMS.txt`. Check it, then press Publish on GitHub.
  "Run workflow" on the Actions tab builds the installers as artifacts without
  making a release.

## Installing the unsigned builds

The installers are not code-signed yet, so each OS warns the first time:

- **Windows:** SmartScreen says "Windows protected your PC". Choose
  *More info*, then *Run anyway*. On PCs with **Smart App Control on**, Windows
  blocks unsigned apps completely, with no override (see below).
- **macOS:** right-click the app, choose *Open*, then *Open*. If it says the app is damaged,
  run `xattr -dr com.apple.quarantine "/Applications/Study Twin.app"`.
- **Linux:** `chmod +x StudyTwin-*.AppImage` and run it, or
  `sudo apt install ./StudyTwin-*.deb`.

## Code signing (to do before a wide release)

Signing removes the warnings above and is required on Windows PCs with Smart
App Control. It needs a certificate that only the project owner can get:

- **Windows:** Azure Trusted Signing (`win.azureSignOptions` in
  `electron-builder.config.cjs`) or an OV/EV certificate (`CSC_LINK` and
  `CSC_KEY_PASSWORD` as repository secrets).
- **macOS:** an Apple Developer ID certificate plus notarization
  (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`,
  `APPLE_TEAM_ID`). Then remove the ad-hoc `afterPack` signing and
  `CSC_IDENTITY_AUTO_DISCOVERY: false` in the release workflow.

## Windows Smart App Control

When Smart App Control is **On**, Windows blocks unsigned native code, including
`electron.exe` from the dev download and node-llama-cpp's `llama-addon.node`. New
Windows 11 PCs often ship with it on. Installers must be code-signed (above) to
run on those PCs. For development on such a PC, use WSL (Linux Electron runs
through WSLg) or a machine without Smart App Control. electron-builder's
`makensis.exe` is blocked too, so build Windows installers in CI.
