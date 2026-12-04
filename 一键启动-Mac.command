#!/bin/bash
set -u

cd "$(dirname "$0")" || exit 1

NODE_VERSION="v22.23.5"
LOCAL_NODE_DIR="$PWD/.node-runtime"

# 仅支持 Apple Silicon (M 系列芯片)
ARCH="$(uname -m)"
if [ "$ARCH" != "arm64" ]; then
  echo ""
  echo "[提示] 本启动脚本仅兼容 Apple Silicon（M 系列芯片）Mac，当前芯片架构为：$ARCH"
  echo ""
  read -r -p "按回车键退出..."
  exit 1
fi

# 优先纳入项目本地便携版与常见 Node.js 路径（Homebrew / nvm / fnm / volta / 官方安装包）
export PATH="$LOCAL_NODE_DIR/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.fnm/current/bin:$HOME/.local/bin:$PATH"
if ! command -v node >/dev/null 2>&1 && [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NVM_BIN="$(ls -d "$HOME/.nvm/versions/node"/*/bin 2>/dev/null | sort -V | tail -n 1)"
  if [ -n "$LATEST_NVM_BIN" ]; then
    export PATH="$LATEST_NVM_BIN:$PATH"
  fi
fi

has_valid_node() {
  command -v node >/dev/null 2>&1 && \
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>18||(a===18&&b>=18)?0:1)' >/dev/null 2>&1
}

install_portable_node() {
  local pkg_name="node-${NODE_VERSION}-darwin-arm64"
  local archive="${pkg_name}.tar.gz"
  local tmp_dir
  tmp_dir="$(mktemp -d)"
  local tmp_archive="$tmp_dir/$archive"

  echo "[自动准备环境] 未检测到可用的 Node.js（需要 v18.18+）。"
  echo "正在自动下载免安装版 Node.js ${NODE_VERSION} 到本地目录（无需管理员密码）..."
  echo ""

  local downloaded=0
  for base_url in \
    "https://npmmirror.com/mirrors/node/${NODE_VERSION}" \
    "https://nodejs.org/dist/${NODE_VERSION}"; do
    echo "尝试下载源：${base_url}/${archive}"
    if curl -fL --connect-timeout 15 --retry 2 --progress-bar "${base_url}/${archive}" -o "$tmp_archive"; then
      downloaded=1
      break
    fi
    echo "当前下载源不可用，自动切换备用源..."
  done

  if [ "$downloaded" -ne 1 ]; then
    rm -rf "$tmp_dir"
    return 1
  fi

  echo ""
  echo "正在解压免安装版 Node.js..."
  if ! tar -xzf "$tmp_archive" -C "$tmp_dir"; then
    rm -rf "$tmp_dir"
    return 1
  fi

  rm -rf "$LOCAL_NODE_DIR"
  if ! mv "$tmp_dir/$pkg_name" "$LOCAL_NODE_DIR"; then
    rm -rf "$tmp_dir"
    return 1
  fi

  rm -rf "$tmp_dir"
  export PATH="$LOCAL_NODE_DIR/bin:$PATH"
  echo "✓ Node.js ${NODE_VERSION} 已就绪（仅保存在当前文件夹，不改动系统环境）。"
  echo ""
  return 0
}

echo "========================================"
echo "  PM Workflow Workbench · 一键启动 (Mac)"
echo "========================================"
echo ""

if ! has_valid_node; then
  if ! install_portable_node || ! has_valid_node; then
    echo ""
    echo "[环境准备失败] 无法自动下载 Node.js，请检查网络连接，或手动安装后重试："
    echo "  官网下载：https://nodejs.org/"
    echo ""
    read -r -p "按回车键退出..."
    exit 1
  fi
fi

node "./scripts/launch.mjs"
EXIT_CODE=$?

if [ "$EXIT_CODE" -ne 0 ]; then
  echo ""
  read -r -p "发生异常，按回车键退出..."
fi
exit "$EXIT_CODE"
