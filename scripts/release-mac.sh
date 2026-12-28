#!/usr/bin/env bash
set -euo pipefail

TAG="${1:-}"
if [[ -z "$TAG" || ! "$TAG" =~ ^v[0-9] ]]; then
  echo "Usage: make release v0.2.0" >&2
  exit 1
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is required. Install with: brew install gh" >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="${TAG#v}"
VERSION_FILES=(
  "package.json"
  "packages/core/package.json"
  "packages/ui/package.json"
  "apps/extension/package.json"
  "apps/extension/manifest.json"
  "apps/desktop/package.json"
)

echo "==> Syncing version to ${VERSION}..."
node -e '
const fs = require("fs");
const [version, ...files] = process.argv.slice(1);
for (const file of files) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.version !== version) {
    data.version = version;
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  }
}
' "$VERSION" "${VERSION_FILES[@]}"

if ! git diff --quiet -- "${VERSION_FILES[@]}"; then
  echo "==> Committing version bump to ${TAG}..."
  git add "${VERSION_FILES[@]}"
  git commit -s -m "chore: bump version to ${TAG}"
  git push origin HEAD
fi

echo "==> Building macOS desktop app for ${TAG}..."
rm -f apps/desktop/release/*.dmg apps/desktop/release/*.zip
npm run dist:desktop:mac

shopt -s nullglob
FILES=(apps/desktop/release/*.dmg apps/desktop/release/*.zip)
shopt -u nullglob

if [[ ${#FILES[@]} -eq 0 ]]; then
  echo "Error: No .dmg or .zip files produced in apps/desktop/release/" >&2
  exit 1
fi

# Create & push tag if it does not exist on origin yet (triggers CI for Windows + Extension)
if ! git ls-remote --tags origin "refs/tags/${TAG}" | grep -q "${TAG}"; then
  if ! git rev-parse "$TAG" >/dev/null 2>&1; then
    echo "==> Creating tag ${TAG}..."
    git tag "$TAG"
  fi
  echo "==> Pushing tag ${TAG} to origin (triggers CI for Windows & Extension)..."
  git push origin "$TAG"
else
  echo "==> Tag ${TAG} already exists on origin."
fi

# Create the Release or upload macOS assets to the existing Release
if gh release view "$TAG" >/dev/null 2>&1; then
  echo "==> Uploading macOS assets to existing release ${TAG}..."
  gh release upload "$TAG" "${FILES[@]}" --clobber
else
  echo "==> Creating release ${TAG} with macOS assets..."
  gh release create "$TAG" "${FILES[@]}" --generate-notes
fi

echo "==> Done! macOS assets uploaded to ${TAG}."
echo "    CI will automatically attach Windows (.exe), Ubuntu amd64 (.deb/.AppImage), and Extension (.zip) once finished."

# Update local Homebrew tap cask if present
DMG_FILE=$(ls apps/desktop/release/*-arm64.dmg 2>/dev/null | head -n 1 || true)
TAP_DIR="${HOMEBREW_TAP_DIR:-$HOME/Documents/project/homebrew-tap}"
CASK_FILE="$TAP_DIR/Casks/harvester-upstream-milestone.rb"

if [[ -n "$DMG_FILE" ]]; then
  DMG_SHA256=$(shasum -a 256 "$DMG_FILE" | awk '{print $1}')
  if [[ -f "$CASK_FILE" ]]; then
    echo "==> Updating Homebrew tap cask ($CASK_FILE) to ${VERSION}..."
    sed -i '' -E "s/^  version \".*\"/  version \"${VERSION}\"/" "$CASK_FILE"
    sed -i '' -E "s/^  sha256 \".*\"/  sha256 \"${DMG_SHA256}\"/" "$CASK_FILE"
    if ! git -C "$TAP_DIR" diff --quiet -- "Casks/harvester-upstream-milestone.rb"; then
      git -C "$TAP_DIR" add "Casks/harvester-upstream-milestone.rb"
      git -C "$TAP_DIR" commit -s -m "chore(harvester-upstream-milestone): bump to ${VERSION}"
      git -C "$TAP_DIR" push origin main
      echo "==> Homebrew tap updated and pushed."
    else
      echo "==> Homebrew tap cask already up to date."
    fi
  else
    echo "==> Note: Homebrew tap not found at ${TAP_DIR}."
    echo "    Update Casks/harvester-upstream-milestone.rb manually: version=${VERSION}, sha256=${DMG_SHA256}"
  fi
fi
