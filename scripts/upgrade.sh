#!/usr/bin/env bash
# 升级本地源码安装的 dsh-email-plugin（macOS / POSIX）。
#
# 用法：
#   bash scripts/upgrade.sh [--profile desktop|/path/to/profile] [--repo /path/to/repo] [--skip-pull]

set -euo pipefail

LOG_PREFIX="[upgrade]"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./_mail-plugin-common.sh
source "$SCRIPT_DIR/_mail-plugin-common.sh"

PROFILE="desktop"
REPO_PATH=""
SKIP_PULL=0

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
    --skip-pull)
      SKIP_PULL=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
用法：bash scripts/upgrade.sh [选项]

选项：
  --profile, -p <name|path>   DSH profile 名称（默认 desktop）或完整目录路径
  --repo, -r <path>           仓库根目录（默认脚本上一级目录）
  --skip-pull                 跳过 git pull --ff-only，仅补齐本地链接与配置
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

if [ "$SKIP_PULL" != "1" ]; then
  if ! command -v git >/dev/null 2>&1; then
    fail "未找到 git 命令；请先安装 git 或传 --skip-pull"
  fi
  log_info "拉取最新代码（git pull --ff-only）..."
  git -C "$REPO_DIR" pull --ff-only
fi

if [ ! -f "$PACKAGE_JSON" ]; then
  fail "profile 的 package.json 不存在：$PACKAGE_JSON"
fi

DEFAULT_DATA_DIR="$REPO_DIR/data/mail"
DEFAULT_WS_DIR="$DEFAULT_DATA_DIR/workspace"

ensure_symlink "$LINK_PATH" "$PLUGIN_DIR" 0
edit_profile_package_json upgrade "$PACKAGE_JSON" "$PLUGIN_DIR" 0
edit_profile_patch_yml upgrade "$PATCH_YML" "$DEFAULT_DATA_DIR" "$DEFAULT_WS_DIR" 0 0

log_info "升级完成！请重启 DSH；数据库如涉及 schema 升级，Mail Core 会在启动前自动备份到 <dataDir>/backups/。"
