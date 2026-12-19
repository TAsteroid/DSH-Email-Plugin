#!/usr/bin/env bash
# 把 dsh-email-plugin（源码目录）安装到指定的 DSH profile（macOS / POSIX）。
#
# 用法：
#   bash scripts/install.sh [--profile desktop|/path/to/profile] [--repo /path/to/repo] \
#                           [--data-dir /path/to/data] [--workspace-dir /path/to/workspace] [--force]

set -euo pipefail

LOG_PREFIX="[install]"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./_mail-plugin-common.sh
source "$SCRIPT_DIR/_mail-plugin-common.sh"

PROFILE="desktop"
REPO_PATH=""
DATA_DIR=""
WORKSPACE_DIR=""
EXPLICIT_DATA=0
EXPLICIT_WS=0
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --profile|-p)
      PROFILE="${2:-}"
      shift 2
      ;;
    --repo|-r)
      REPO_PATH="${2:-}"
      shift 2
      ;;
    --data-dir|-d)
      DATA_DIR="${2:-}"
      EXPLICIT_DATA=1
      shift 2
      ;;
    --workspace-dir|-w)
      WORKSPACE_DIR="${2:-}"
      EXPLICIT_WS=1
      shift 2
      ;;
    --force|-f)
      FORCE=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
用法：bash scripts/install.sh [选项]

选项：
  --profile, -p <name|path>   DSH profile 名称（默认 desktop）或完整目录路径
  --repo, -r <path>           仓库根目录（默认脚本上一级目录）
  --data-dir, -d <path>       数据目录（默认 <repo>/data/mail；未传入时沿用已有配置）
  --workspace-dir, -w <path>  邮件工作区目录（默认 <dataDir>/workspace）
  --force, -f                 覆盖指向其它位置的已有符号链接或依赖
EOF
      exit 0
      ;;
    *)
      fail "未知参数：$1（使用 --help 查看帮助）"
      ;;
  esac
done

PROFILE_DIR="$(resolve_profile_dir "$PROFILE")"
REPO_DIR="$(resolve_repo_dir "$REPO_PATH" "$SCRIPT_DIR" 1)"
PLUGIN_DIR="$REPO_DIR/packages/dsh-mail-plugin"
PACKAGE_JSON="$PROFILE_DIR/package.json"
PATCH_YML="$PROFILE_DIR/cordis.patch.yml"
LINK_PATH="$PROFILE_DIR/node_modules/$PACKAGE_NAME"

log_info "profile：$PROFILE_DIR"
log_info "仓库：$REPO_DIR"

if [ ! -f "$PACKAGE_JSON" ]; then
  fail "profile 的 package.json 不存在，无法登记插件依赖：$PACKAGE_JSON"
fi

if [ "$EXPLICIT_DATA" = "1" ]; then
  FINAL_DATA_DIR="$(abspath "$DATA_DIR")"
else
  EXISTING_DATA="$(edit_profile_patch_yml read-datadir "$PATCH_YML")"
  if [ -n "$EXISTING_DATA" ]; then
    FINAL_DATA_DIR="$(abspath "$EXISTING_DATA")"
  else
    FINAL_DATA_DIR="$REPO_DIR/data/mail"
  fi
fi

if [ "$EXPLICIT_WS" = "1" ]; then
  FINAL_WS_DIR="$(abspath "$WORKSPACE_DIR")"
else
  FINAL_WS_DIR="$FINAL_DATA_DIR/workspace"
fi

ensure_symlink "$LINK_PATH" "$PLUGIN_DIR" "$FORCE"
edit_profile_package_json install "$PACKAGE_JSON" "$PLUGIN_DIR" "$FORCE"
edit_profile_patch_yml install "$PATCH_YML" "$FINAL_DATA_DIR" "$FINAL_WS_DIR" "$EXPLICIT_DATA" "$EXPLICIT_WS"

mkdir -p "$FINAL_DATA_DIR" "$FINAL_WS_DIR"
chmod 700 "$FINAL_DATA_DIR" 2>/dev/null || true

log_info "安装完成！请重启 DSH 使插件生效。"
