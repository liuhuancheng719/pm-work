#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

APP_NAME="PM Work"
BUNDLE_ID="com.pmwork.app"
VERSION="${PM_WORK_VERSION_OVERRIDE:-$(node -p "require('./package.json').version")}"
GITHUB_REPO="${PM_WORK_GITHUB_REPO:-$(node -p "(require('./package.json').pmWork && require('./package.json').pmWork.githubRepo) || ''")}"
ARCH="$(uname -m)"

if [ "$ARCH" != "arm64" ]; then
  echo "[错误] 请在 Apple Silicon (arm64) Mac 上执行打包，当前架构：$ARCH"
  exit 1
fi

NODE_BIN="$(realpath "$(command -v node)")"
if [ "${PM_WORK_MAC_PORTABLE_NODE:-}" = "1" ] || otool -L "$NODE_BIN" | grep -E '(/opt/homebrew|/usr/local)' >/dev/null; then
  NODE_VERSION="${PM_WORK_MAC_NODE_VERSION:-v22.14.0}"
  NODE_PACKAGE="node-$NODE_VERSION-darwin-arm64"
  NODE_CACHE="${TMPDIR:-/tmp}/pm-work-node-cache"
  NODE_BIN="$NODE_CACHE/$NODE_PACKAGE/bin/node"
  if [ ! -x "$NODE_BIN" ]; then
    (
      mkdir -p "$(dirname "$NODE_BIN")"
      NODE_TEMP="$(mktemp -d "$NODE_CACHE/.download.XXXXXX")"
      trap 'rm -rf "$NODE_TEMP"' EXIT
      ARCHIVE="$NODE_CACHE/$NODE_PACKAGE.tar.gz"
      if [ ! -f "$ARCHIVE" ]; then
        curl -fsSL --retry 3 "https://nodejs.org/dist/$NODE_VERSION/$NODE_PACKAGE.tar.gz" -o "$NODE_TEMP/$NODE_PACKAGE.tar.gz"
        ARCHIVE="$NODE_TEMP/$NODE_PACKAGE.tar.gz"
      fi
      tar -xzf "$ARCHIVE" -C "$NODE_TEMP" "$NODE_PACKAGE/bin/node"
      if [ "$ARCHIVE" != "$NODE_CACHE/$NODE_PACKAGE.tar.gz" ]; then
        mv -f "$ARCHIVE" "$NODE_CACHE/$NODE_PACKAGE.tar.gz"
      fi
      mv -f "$NODE_TEMP/$NODE_PACKAGE/bin/node" "$NODE_BIN"
    )
  fi
  echo "使用官方便携版 Node：$NODE_VERSION"
fi

DIST_DIR="$ROOT_DIR/dist-mac"
APP_BUNDLE="$DIST_DIR/${APP_NAME}.app"
DMG_STAGE="$DIST_DIR/dmg-stage"
DMG_PATH="$DIST_DIR/PM-Work-${VERSION}-arm64.dmg"
ZIP_PATH="$DIST_DIR/PM-Work-${VERSION}-arm64.zip"

echo "=== [1/6] 清理旧的打包产物 ==="
rm -rf "$DIST_DIR"
mkdir -p "$DIST_DIR"

echo "=== [2/6] 构建 Next.js Standalone 生产包 ==="
rm -rf "$ROOT_DIR/.next"
NEXT_OUTPUT_STANDALONE=1 npm run build

STANDALONE_DIR="$ROOT_DIR/.next/standalone"
if [ ! -f "$STANDALONE_DIR/server.js" ]; then
  echo "[错误] 未生成 .next/standalone/server.js，请检查 next.config.ts"
  exit 1
fi

echo "=== [3/6] 编译原生 Swift 桌面壳 ==="
mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources/app" "$APP_BUNDLE/Contents/Resources/node/bin"

swiftc -O \
  "$ROOT_DIR/mac-app/Sources/PortManager.swift" \
  "$ROOT_DIR/mac-app/Sources/UpdateManager.swift" \
  "$ROOT_DIR/mac-app/Sources/AppDelegate.swift" \
  "$ROOT_DIR/mac-app/Sources/main.swift" \
  -framework Cocoa \
  -framework WebKit \
  -o "$APP_BUNDLE/Contents/MacOS/$APP_NAME"

echo "=== [4/6] 生成应用图标与 Info.plist ==="
ICON_TMP="$DIST_DIR/icon-tmp"
ICONSET_DIR="$ICON_TMP/AppIcon.iconset"
mkdir -p "$ICONSET_DIR"
swift "$ROOT_DIR/mac-app/generate-icon.swift" "$ROOT_DIR/mac-app/icon-source.jpg" "$ICON_TMP/icon-1024.png"

for sz in 16 32 128 256 512; do
  sips -z "$sz" "$sz" "$ICON_TMP/icon-1024.png" --out "$ICONSET_DIR/icon_${sz}x${sz}.png" >/dev/null
  sz2=$((sz * 2))
  sips -z "$sz2" "$sz2" "$ICON_TMP/icon-1024.png" --out "$ICONSET_DIR/icon_${sz}x${sz}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET_DIR" -o "$APP_BUNDLE/Contents/Resources/AppIcon.icns"
rm -rf "$ICON_TMP"

cat > "$APP_BUNDLE/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>${APP_NAME}</string>
  <key>CFBundleDisplayName</key>
  <string>${APP_NAME}</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundleVersion</key>
  <string>${VERSION}</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION}</string>
  <key>PMWorkGitHubRepo</key>
  <string>${GITHUB_REPO}</string>
  <key>CFBundleExecutable</key>
  <string>${APP_NAME}</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
</dict>
</plist>
PLIST

echo "=== [5/6] 组装内置 Node 运行时与 Next.js 应用资源 ==="
cp "$NODE_BIN" "$APP_BUNDLE/Contents/Resources/node/bin/node"
chmod +x "$APP_BUNDLE/Contents/Resources/node/bin/node"

# Copy standalone Next.js server & dependencies (including hidden .next folder)
cp -R "$STANDALONE_DIR/." "$APP_BUNDLE/Contents/Resources/app/"

# Strip any local runtime data, user configs (Helpdesk/MCP/tokens), env files, and logs
rm -rf \
  "$APP_BUNDLE/Contents/Resources/app/.workbench-data" \
  "$APP_BUNDLE/Contents/Resources/app/config.json" \
  "$APP_BUNDLE/Contents/Resources/app/intake-pool.json" \
  "$APP_BUNDLE/Contents/Resources/app/workbench-draft.json" \
  "$APP_BUNDLE/Contents/Resources/app/requirement-pool" \
  "$APP_BUNDLE/Contents/Resources/app/prd-history" \
  "$APP_BUNDLE/Contents/Resources/app/templates.json" \
  "$APP_BUNDLE/Contents/Resources/app/.env" \
  "$APP_BUNDLE/Contents/Resources/app"/.env.*
find "$APP_BUNDLE/Contents/Resources/app" \( -name ".DS_Store" -o -name "*.log" \) -delete 2>/dev/null || true

# Safety check: fail build if any personal data or env file remains in the bundle
for forbidden in ".workbench-data" "config.json" "intake-pool.json" "workbench-draft.json" ".env" ".env.local" ".env.production"; do
  if [ -e "$APP_BUNDLE/Contents/Resources/app/$forbidden" ]; then
    echo "[错误] 打包产物中检测到未清理的个人数据或环境文件：$forbidden"
    exit 1
  fi
done

# Copy static assets & public files
mkdir -p "$APP_BUNDLE/Contents/Resources/app/.next"
cp -R "$ROOT_DIR/.next/static" "$APP_BUNDLE/Contents/Resources/app/.next/static"
if [ -d "$ROOT_DIR/public" ]; then
  cp -R "$ROOT_DIR/public" "$APP_BUNDLE/Contents/Resources/app/public"
fi

# Copy bundled PRD skill rules (.agents)
if [ -d "$ROOT_DIR/.agents" ]; then
  cp -R "$ROOT_DIR/.agents" "$APP_BUNDLE/Contents/Resources/app/.agents"
fi

# Copy offline mermaid.min.js for local flowchart rendering
if [ -f "$ROOT_DIR/node_modules/mermaid/dist/mermaid.min.js" ]; then
  mkdir -p "$APP_BUNDLE/Contents/Resources/app/node_modules/mermaid/dist"
  cp "$ROOT_DIR/node_modules/mermaid/dist/mermaid.min.js" \
     "$APP_BUNDLE/Contents/Resources/app/node_modules/mermaid/dist/mermaid.min.js"
fi

# Copy parent-watchdog server wrapper
cp "$ROOT_DIR/mac-app/server-wrapper.mjs" "$APP_BUNDLE/Contents/Resources/app/server-wrapper.mjs"

# Ad-hoc code sign for Apple Silicon execution
codesign --force --deep --sign - "$APP_BUNDLE"

echo "=== [6/6] 生成自动更新 ZIP 与 DMG 安装包 ==="
ditto -c -k --sequesterRsrc --keepParent "$APP_BUNDLE" "$ZIP_PATH"

mkdir -p "$DMG_STAGE"
cp -R "$APP_BUNDLE" "$DMG_STAGE/"
ln -s /Applications "$DMG_STAGE/Applications"

for attempt in 1 2 3; do
  if hdiutil create \
    -volname "$APP_NAME" \
    -srcfolder "$DMG_STAGE" \
    -ov \
    -format UDZO \
    "$DMG_PATH"; then
    break
  fi
  rm -f "$DMG_PATH"
  if [ "$attempt" -eq 3 ]; then
    echo "[错误] 三次尝试均未能创建 DMG。" >&2
    exit 1
  fi
  sleep 2
done

rm -rf "$DMG_STAGE"

echo ""
echo "✓ 打包完成！"
echo "  App 路径：${APP_BUNDLE}"
echo "  ZIP 路径：${ZIP_PATH}（用于 App 内一键自动更新，请上传到 GitHub Release）"
echo "  DMG 路径：${DMG_PATH}（用于新用户首次安装，请一并上传到 GitHub Release）"
ls -lh "$ZIP_PATH" "$DMG_PATH"
