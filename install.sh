#!/bin/sh
set -eu

REPO="Yu-Jack/harvester-milestone-extension"
INSTALL_DIR="${INSTALL_DIR:-/Applications}"
VERSION="${VERSION:-latest}"

OS=$(uname -s)
if [ "$OS" != "Darwin" ]; then
  echo "This installer is for macOS only (detected: $OS)." >&2
  echo "Download Windows / Ubuntu releases from: https://github.com/$REPO/releases" >&2
  exit 1
fi

if [ "$VERSION" = "latest" ]; then
  API_URL="https://api.github.com/repos/$REPO/releases/latest"
else
  API_URL="https://api.github.com/repos/$REPO/releases/tags/$VERSION"
fi

echo "Fetching release info ($VERSION)..."
RELEASE_JSON=$(curl -fsSL "$API_URL")

ZIP_URL=$(printf '%s\n' "$RELEASE_JSON" | grep -o 'https://[^"]*mac\.zip' | head -n 1 || true)
DMG_URL=$(printf '%s\n' "$RELEASE_JSON" | grep -o 'https://[^"]*\.dmg' | head -n 1 || true)

TMP_DIR=$(mktemp -d)
MOUNT_DIR=""
cleanup() {
  if [ -n "$MOUNT_DIR" ] && [ -d "$MOUNT_DIR" ]; then
    hdiutil detach "$MOUNT_DIR" -quiet 2>/dev/null || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

if [ -n "$ZIP_URL" ]; then
  echo "Downloading $(basename "$ZIP_URL")..."
  curl -fL --progress-bar "$ZIP_URL" -o "$TMP_DIR/app.zip"
  echo "Extracting..."
  ditto -xk "$TMP_DIR/app.zip" "$TMP_DIR/extracted"
  APP_SRC=$(find "$TMP_DIR/extracted" -maxdepth 2 -name "*.app" -print -quit)
elif [ -n "$DMG_URL" ]; then
  echo "Downloading $(basename "$DMG_URL")..."
  curl -fL --progress-bar "$DMG_URL" -o "$TMP_DIR/app.dmg"
  echo "Mounting DMG..."
  MOUNT_DIR="$TMP_DIR/mnt"
  mkdir -p "$MOUNT_DIR"
  hdiutil attach "$TMP_DIR/app.dmg" -nobrowse -quiet -mountpoint "$MOUNT_DIR"
  APP_SRC=$(find "$MOUNT_DIR" -maxdepth 2 -name "*.app" -print -quit)
else
  echo "Error: No macOS .zip or .dmg asset found in release ($VERSION)." >&2
  exit 1
fi

if [ -z "$APP_SRC" ]; then
  echo "Error: Could not find .app bundle in downloaded archive." >&2
  exit 1
fi

DEST="$INSTALL_DIR/$(basename "$APP_SRC")"
echo "Installing to $DEST..."
if [ -w "$INSTALL_DIR" ]; then
  rm -rf "$DEST"
  ditto "$APP_SRC" "$DEST"
else
  sudo rm -rf "$DEST"
  sudo ditto "$APP_SRC" "$DEST"
fi

echo "Done! Installed: $DEST"
echo "Launch with: open \"$DEST\""
