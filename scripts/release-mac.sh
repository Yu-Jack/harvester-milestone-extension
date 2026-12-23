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
