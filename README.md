# Harvester Upstream Milestone

List open **Harvester** and **Longhorn** PRs grouped by the milestone of their upstream issue (`harvester/harvester`, `longhorn/longhorn`), available as both a **Chrome Extension** and a **Desktop App (macOS / Windows / Ubuntu amd64)**.

## Features

- **Milestone grouping**: groups open PRs by their upstream issue's milestone (target milestone first, then others, then no milestone).
- **Multi-org support**: enable Harvester, Longhorn, or both in Options (separate milestone pickers and tabs per org).
- **Reviewer workflow**: filter by reviewer and optional team requests (`read:org` token), ordered by *waiting on you* → *to review* → *done*.
- **Background refresh**: automatically refreshes the last query every 20 minutes when a GitHub token is configured.
- **GitHub page badges** *(Extension only)*: shows upstream milestone badges on PR pages and linked PR lists on issue pages.

> Works without a GitHub token (60 req/hr unauthenticated). Add a read-only token in Options for higher limits, GraphQL review details, team requests, and background refresh.

## Install (GitHub Releases)

Download the latest release from [GitHub Releases](https://github.com/Yu-Jack/harvester-milestone-extension/releases/latest):

- **macOS (Apple Silicon)** — install or update via Homebrew (recommended, automatically clears macOS quarantine):
  ```bash
  brew install --cask Yu-Jack/tap/harvester-upstream-milestone
  ```
  Upgrade with `brew upgrade --cask harvester-upstream-milestone`, or install without Homebrew via:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Yu-Jack/harvester-milestone-extension/main/install.sh | sh
  ```
  *(If downloaded via a browser and macOS says the app is "damaged", run `xattr -cr "/Applications/Harvester Upstream Milestone.app"` once.)*
- **Windows**: download and run the `.exe` installer or portable `.exe`.
- **Ubuntu (amd64)**: install the `.deb` (`sudo apt install ./harvester-upstream-milestone-*.deb`) or run the `.AppImage`.
- **Chrome Extension**: unzip `harvester-milestone-extension.zip` → `chrome://extensions` → **Developer mode** → **Load unpacked**.

## Development

```bash
npm install
# If using npm 12+ and Electron's postinstall script was skipped:
node node_modules/electron/install.js
```

### Desktop App (macOS, Windows & Ubuntu amd64)

```bash
npm run dev:desktop        # Run in dev mode
npm run dist:desktop:dir   # Unpacked local build (apps/desktop/release/)
npm run dist:desktop:mac   # macOS .dmg & .zip
npm run dist:desktop:win   # Windows .exe (installer & portable)
npm run dist:desktop:linux # Ubuntu amd64 .AppImage & .deb
```

### Chrome Extension

```bash
npm run build:ext          # Build to apps/extension/dist/
npm run dev:ext            # Watch mode
```

Load in Chrome: `chrome://extensions` → **Developer mode** → **Load unpacked** → select `apps/extension/dist`.

## Releases

Workflow: [`.github/workflows/build-desktop.yml`](.github/workflows/build-desktop.yml)

- **macOS + Trigger Release (recommended)**: run locally on macOS:
  ```bash
  make release v0.2.0
  ```
  This builds the macOS `.dmg` & `.zip`, creates/pushes the tag if needed, and uploads them to the GitHub Release. GitHub Actions then automatically builds and attaches the Windows `.exe`, Ubuntu amd64 `.deb` / `.AppImage`, and Chrome Extension `.zip` to the same Release.
- **Manual CI build**: run via GitHub Actions **Run workflow** to build Windows, Ubuntu amd64, and Chrome Extension artifacts.

## Project Structure

```text
packages/
  core/        Shared GitHub data layer & settings schema (platform-agnostic)
  ui/          Shared React components & styles
apps/
  extension/   Chrome Extension (Manifest V3, Vite)
  desktop/     Electron Desktop App (macOS & Windows, Vite + electron-builder)
```
