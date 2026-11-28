#!/bin/bash
# Crée Tableau.app dans le dossier du projet : un double-clic lance l'application.
# Usage : npm run app
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="$(pwd)"
APP="$PROJECT/Tableau.app"
NODE_NOW="$(command -v node || true)"

echo "→ Compilation…"
npm run build >/dev/null

echo "→ Icône…"
ICONSET="$(mktemp -d)/Tableau.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z "$s" "$s" assets/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) assets/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Tableau</string>
  <key>CFBundleDisplayName</key><string>Tableau</string>
  <key>CFBundleIdentifier</key><string>local.tableau.launcher</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>Tableau</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSUIElement</key><true/>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict>
</plist>
PLIST

sed -e "s|__NODE__|$NODE_NOW|" -e "s|__PROJECT__|$PROJECT|" scripts/launcher.sh > "$APP/Contents/MacOS/Tableau"
chmod +x "$APP/Contents/MacOS/Tableau"
touch "$APP"
echo "✓ Tableau.app est prêt dans $PROJECT — double-cliquez dessus pour lancer l'application."
