#!/usr/bin/env bash
# 从指定的 DSH profile 卸载 dsh-email-plugin（macOS / POSIX）。
#
# 用法：
#   bash scripts/uninstall.sh [--profile desktop|/path/to/profile] [--repo /path/to/repo] [--purge-data]

set -euo pipefail

LOG_PREFIX="[uninstall]"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./_mail-plugin-common.sh
source "$SCRIPT_DIR/_mail-plugin-common.sh"

PROFILE="desktop"
REPO_PATH=""
PURGE_DATA=0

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
    --purge-data)
      PURGE_DATA=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
用法：bash scripts/uninstall.sh [选项]

选项：
  --profile, -p <name|path>   DSH profile 名称（默认 desktop）或完整目录路径
  --repo, -r <path>           仓库根目录（默认脚本上一级目录）
  --purge-data                交互确认后删除数据目录（含本地邮件缓存与附件）
EOF
      exit 0
      ;;
    *)
      fail "未知参数：$1（使用 --help 查看帮助）"
      ;;
  esac
done

PROFILE_DIR="$(resolve_profile_dir "$PROFILE")"
REPO_DIR="$(resolve_repo_dir "$REPO_PATH" "$SCRIPT_DIR" 0)"
PACKAGE_JSON="$PROFILE_DIR/package.json"
PATCH_YML="$PROFILE_DIR/cordis.patch.yml"
LINK_PATH="$PROFILE_DIR/node_modules/$PACKAGE_NAME"

log_info "profile：$PROFILE_DIR"

PATCH_DATA_DIR="$(edit_profile_patch_yml read-datadir "$PATCH_YML")"

edit_profile_patch_yml uninstall "$PATCH_YML"
remove_symlink "$LINK_PATH"
if [ -f "$PACKAGE_JSON" ]; then
  edit_profile_package_json uninstall "$PACKAGE_JSON" "$REPO_DIR/packages/dsh-mail-plugin" 0
fi

if [ "$PURGE_DATA" = "1" ]; then
  TARGET_DATA="${PATCH_DATA_DIR:-$REPO_DIR/data/mail}"
  TARGET_DATA="$(abspath "$TARGET_DATA")"
  HOME_ABS="$(abspath "$HOME")"
  PROFILE_ABS="$(abspath "$PROFILE_DIR")"
  REPO_ABS="$(abspath "$REPO_DIR")"

  if [ "$TARGET_DATA" = "/" ] || [ "$TARGET_DATA" = "$HOME_ABS" ] || [ "$TARGET_DATA" = "$PROFILE_ABS" ] || [ "$TARGET_DATA" = "$REPO_ABS" ]; then
    fail "拒绝删除受保护目录：$TARGET_DATA"
  fi
  if [ -d "$TARGET_DATA" ]; then
    printf '%s 即将永久删除数据目录：%s\n' "$LOG_PREFIX" "$TARGET_DATA"
    printf '请输入 yes 确认删除：'
    read -r answer
    if [ "$answer" = "yes" ]; then
      rm -rf "$TARGET_DATA"
      log_info "已删除数据目录：$TARGET_DATA"
    else
      log_info "已取消删除数据目录"
    fi
  else
    log_info "数据目录不存在，跳过清理：$TARGET_DATA"
  fi
fi

log_info "卸载完成！请重启 DSH 使变更生效。"
