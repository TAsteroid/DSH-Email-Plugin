#!/usr/bin/env bash
# dsh-email-plugin macOS / POSIX 交付脚本共用函数
# 由 install.sh / upgrade.sh / uninstall.sh source，不要单独运行。

set -euo pipefail

PLUGIN_ID="dsh-mail-plugin"
PACKAGE_NAME="dsh-email-plugin"
LOG_PREFIX="${LOG_PREFIX:-[mail-plugin]}"

log_info() {
  printf '%s %s\n' "$LOG_PREFIX" "$*"
}

fail() {
  printf '%s 错误：%s\n' "$LOG_PREFIX" "$*" >&2
  exit 1
}

resolve_node_bin() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  local dsh_home="${DSH_HOME:-$HOME/.dsh}"
  local candidates=(
    "$dsh_home/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
    "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node"
    "$HOME/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node"
    "/opt/homebrew/bin/node"
    "/usr/local/bin/node"
  )
  local c
  for c in "${candidates[@]}"; do
    if [ -x "$c" ]; then
      printf '%s\n' "$c"
      return 0
    fi
  done
  fail "未找到 Node.js（需要 node 编辑 profile 的 package.json 与 cordis.patch.yml）"
}

abspath() {
  local node_bin
  node_bin="$(resolve_node_bin)"
  "$node_bin" -e 'const path = require("node:path"); console.log(path.resolve(process.argv[1]))' "$1"
}

realpath_safe() {
  local node_bin
  node_bin="$(resolve_node_bin)"
  "$node_bin" -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const p = path.resolve(process.argv[1]);
    try { console.log(fs.realpathSync(p)); } catch { console.log(p); }
  ' "$1"
}

resolve_profile_dir() {
  local profile_val="${1:-desktop}"
  if [ -z "$profile_val" ]; then
    fail "--profile 不能为空（默认 desktop）"
  fi
  local candidate=""
  if [[ "$profile_val" == */* ]]; then
    candidate="$(abspath "$profile_val")"
  else
    local root="${DSH_PROFILES_ROOT:-}"
    if [ -z "$root" ]; then
      if [ "${DSH_PROFILE:-}" = "$profile_val" ] && [ -n "${DSH_PROFILE_DIR:-}" ]; then
        root="$(dirname "$DSH_PROFILE_DIR")"
      else
        root="${DSH_HOME:-$HOME/.dsh}/profiles"
      fi
    fi
    candidate="$(abspath "$root/$profile_val")"
  fi
  if [ ! -d "$candidate" ]; then
    fail "profile 目录不存在：${candidate}（可用 --profile 传入完整路径，或设置 DSH_PROFILES_ROOT）"
  fi
  printf '%s\n' "$candidate"
}

resolve_repo_dir() {
  local explicit="${1:-}"
  local script_dir="$2"
  local require_plugin="${3:-1}"
  local repo
  if [ -n "$explicit" ]; then
    repo="$(abspath "$explicit")"
  else
    repo="$(abspath "$script_dir/..")"
  fi
  if [ ! -d "$repo" ]; then
    fail "仓库目录不存在：$repo"
  fi
  if [ "$require_plugin" = "1" ] && [ ! -f "$repo/packages/dsh-mail-plugin/lib/index.js" ]; then
    fail "仓库缺少插件入口：$repo/packages/dsh-mail-plugin/lib/index.js"
  fi
  printf '%s\n' "$repo"
}

backup_file() {
  local file="$1"
  if [ ! -f "$file" ]; then
    return 0
  fi
  local stamp
  stamp="$(date +%Y%m%d%H%M%S)"
  local bak="${file}.bak-${stamp}"
  local idx=1
  while [ -e "$bak" ]; do
    bak="${file}.bak-${stamp}-${idx}"
    idx=$((idx + 1))
  done
  cp -p "$file" "$bak"
  log_info "已备份到 $bak"
  printf '%s\n' "$bak"
}

ensure_symlink() {
  local link_path="$1"
  local target_dir="$2"
  local force="${3:-0}"
  local parent_dir
  parent_dir="$(dirname "$link_path")"
  mkdir -p "$parent_dir"

  local target_real
  target_real="$(realpath_safe "$target_dir")"

  if [ -L "$link_path" ]; then
    local current_real
    current_real="$(realpath_safe "$link_path")"
    if [ "$current_real" = "$target_real" ]; then
      log_info "node_modules 符号链接已就绪：$link_path -> $target_real"
      return 0
    fi
    if [ "$force" != "1" ]; then
      fail "符号链接已存在但指向其他位置：${link_path} -> ${current_real}（确认后可传 --force 重建）"
    fi
    rm -f "$link_path"
  elif [ -e "$link_path" ]; then
    fail "路径已存在且不是符号链接：${link_path}（请先手工移除后再重试）"
  fi

  ln -s "$target_real" "$link_path"
  log_info "已创建符号链接：$link_path -> $target_real"
}

remove_symlink() {
  local link_path="$1"
  if [ -L "$link_path" ]; then
    rm -f "$link_path"
    log_info "已移除符号链接：$link_path"
    return 0
  fi
  if [ -e "$link_path" ]; then
    log_info "跳过非符号链接路径：$link_path"
  fi
  return 0
}

# 用 Node 安全更新/校验/回滚 profile 的 package.json
edit_profile_package_json() {
  local mode="$1"        # install | upgrade | uninstall
  local pkg_path="$2"
  local plugin_dir="$3"
  local force="${4:-0}"
  local node_bin
  node_bin="$(resolve_node_bin)"

  "$node_bin" - "$mode" "$pkg_path" "$plugin_dir" "$force" "$PACKAGE_NAME" "$LOG_PREFIX" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')

const [mode, pkgPath, pluginDir, forceRaw, pkgName, logPrefix] = process.argv.slice(2)
const force = forceRaw === '1'

const raw = fs.readFileSync(pkgPath, 'utf8')
let doc
try {
  doc = JSON.parse(raw)
} catch (err) {
  console.error(`${logPrefix} 错误：package.json 不是合法 JSON：${pkgPath} (${err.message})`)
  process.exit(1)
}
if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
  console.error(`${logPrefix} 错误：package.json 根节点必须是对象：${pkgPath}`)
  process.exit(1)
}

const desiredLink = `link:${path.resolve(pluginDir)}`
let changed = false

if (mode === 'uninstall') {
  if (doc.dependencies && typeof doc.dependencies === 'object' && Object.prototype.hasOwnProperty.call(doc.dependencies, pkgName)) {
    delete doc.dependencies[pkgName]
    changed = true
  }
  if (doc.dsh && doc.dsh.profile && Array.isArray(doc.dsh.profile.bundles)) {
    const before = doc.dsh.profile.bundles.length
    doc.dsh.profile.bundles = doc.dsh.profile.bundles.filter((item) => item !== pkgName)
    if (doc.dsh.profile.bundles.length !== before) changed = true
  }
  if (!changed) {
    console.log(`${logPrefix} package.json 无 ${pkgName} 条目，跳过`)
    process.exit(0)
  }
} else {
  if (!doc.dependencies || typeof doc.dependencies !== 'object' || Array.isArray(doc.dependencies)) {
    doc.dependencies = {}
  }
  const existingDep = doc.dependencies[pkgName]
  if (existingDep && existingDep !== desiredLink) {
    if (!force) {
      console.error(`${logPrefix} 错误：package.json 依赖 ${pkgName} 已指向 ${existingDep}（期望 ${desiredLink}）；如需覆盖请使用 install.sh --force`)
      process.exit(1)
    }
    doc.dependencies[pkgName] = desiredLink
    changed = true
  } else if (!existingDep) {
    doc.dependencies[pkgName] = desiredLink
    changed = true
  }

  if (!doc.dsh || typeof doc.dsh !== 'object') doc.dsh = {}
  if (!doc.dsh.profile || typeof doc.dsh.profile !== 'object') doc.dsh.profile = {}
  if (!Array.isArray(doc.dsh.profile.bundles)) doc.dsh.profile.bundles = []
  const deduped = [...new Set(doc.dsh.profile.bundles)]
  if (!deduped.includes(pkgName)) deduped.push(pkgName)
  if (JSON.stringify(deduped) !== JSON.stringify(doc.dsh.profile.bundles)) {
    doc.dsh.profile.bundles = deduped
    changed = true
  }

  if (!changed) {
    console.log(`${logPrefix} package.json 登记已就绪`)
    process.exit(0)
  }
}

const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
let bakPath = `${pkgPath}.bak-${stamp}`
let idx = 1
while (fs.existsSync(bakPath)) {
  bakPath = `${pkgPath}.bak-${stamp}-${idx++}`
}
fs.copyFileSync(pkgPath, bakPath)
console.log(`${logPrefix} 已备份到 ${bakPath}`)

const serialized = `${JSON.stringify(doc, null, 2)}\n`
try {
  fs.writeFileSync(pkgPath, serialized, 'utf8')
  JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  console.log(`${logPrefix} 已更新 ${pkgPath}`)
} catch (err) {
  fs.copyFileSync(bakPath, pkgPath)
  console.error(`${logPrefix} 错误：写回 package.json 校验失败，已自动回滚 (${err.message})`)
  process.exit(1)
}
NODE
}

# 用 Node 做最小文本级 cordis.patch.yml 读写，保留用户其它配置
edit_profile_patch_yml() {
  local mode="$1"          # install | upgrade | uninstall | read-datadir
  local patch_path="$2"
  local data_dir="${3:-}"
  local ws_dir="${4:-}"
  local explicit_data="${5:-0}"
  local explicit_ws="${6:-0}"
  local node_bin
  node_bin="$(resolve_node_bin)"

  "$node_bin" - "$mode" "$patch_path" "$data_dir" "$ws_dir" "$explicit_data" "$explicit_ws" "$PLUGIN_ID" "$PACKAGE_NAME" "$LOG_PREFIX" <<'NODE'
const crypto = require('node:crypto')
const fs = require('node:fs')

const [mode, patchPath, dataDirArg, wsDirArg, explicitDataRaw, explicitWsRaw, pluginId, pkgName, logPrefix] = process.argv.slice(2)
const explicitData = explicitDataRaw === '1'
const explicitWs = explicitWsRaw === '1'

const exists = fs.existsSync(patchPath)
const raw = exists ? fs.readFileSync(patchPath, 'utf8') : ''
const lines = exists ? raw.replace(/\r\n/g, '\n').split('\n') : []
if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()

const entryRe = new RegExp(`^([ \\t]*)-[ \\t]+id:[ \\t]*["']?${pluginId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?[ \\t]*(#.*)?$`)

function findEntryRange(arr) {
  for (let i = 0; i < arr.length; i++) {
    const m = entryRe.exec(arr[i])
    if (!m) continue
    const indent = m[1].length
    let end = i + 1
    while (end < arr.length) {
      const line = arr[end]
      if (/^\s*$/.test(line) || /^\s*#/.test(line)) {
        end++
        continue
      }
      const leading = line.match(/^[ \t]*/)[0].length
      if (leading <= indent) break
      end++
    }
    while (end > i + 1 && /^\s*$/.test(arr[end - 1])) end--
    return { start: i, end, indent }
  }
  return null
}

function unquoteYaml(val) {
  const s = String(val || '').trim().replace(/\s+#.*$/, '').trim()
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  return s
}

function quoteYaml(val) {
  return JSON.stringify(String(val))
}

function parseEntryConfig(arr, range) {
  const cfg = {}
  let configIdx = -1
  let configIndent = -1
  for (let i = range.start + 1; i < range.end; i++) {
    const line = arr[i]
    const cm = /^([ \t]*)config:[ \t]*(.*)$/.exec(line)
    if (cm) {
      const trailing = cm[2].replace(/#.*$/, '').trim()
      if (trailing.startsWith('{')) {
        console.error(`${logPrefix} 错误：cordis.patch.yml 中 ${pluginId} 的 config 使用了内联写法，请改为块写法后重试`)
        process.exit(1)
      }
      configIdx = i
      configIndent = cm[1].length
      continue
    }
    if (configIdx >= 0) {
      if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue
      const lead = line.match(/^[ \t]*/)[0].length
      if (lead <= configIndent) {
        configIdx = -1
        continue
      }
      const km = /^[ \t]*([A-Za-z0-9_]+):[ \t]*(.*)$/.exec(line)
      if (km) cfg[km[1]] = unquoteYaml(km[2])
    }
  }
  return cfg
}

const range = findEntryRange(lines)

if (mode === 'read-datadir') {
  if (!range) process.exit(0)
  const cfg = parseEntryConfig(lines, range)
  if (cfg.dataDir) console.log(cfg.dataDir)
  process.exit(0)
}

function writeWithBackup(nextLines) {
  if (exists) {
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
    let bakPath = `${patchPath}.bak-${stamp}`
    let idx = 1
    while (fs.existsSync(bakPath)) {
      bakPath = `${patchPath}.bak-${stamp}-${idx++}`
    }
    fs.copyFileSync(patchPath, bakPath)
    console.log(`${logPrefix} 已备份到 ${bakPath}`)
  }
  const content = nextLines.length > 0 ? `${nextLines.join('\n')}\n` : ''
  fs.writeFileSync(patchPath, content, 'utf8')
  console.log(`${logPrefix} 已更新 ${patchPath}`)
}

if (mode === 'uninstall') {
  if (!range) {
    console.log(`${logPrefix} cordis.patch.yml 无 ${pluginId} 条目，跳过`)
    process.exit(0)
  }
  const next = [...lines.slice(0, range.start), ...lines.slice(range.end)]
  writeWithBackup(next)
  process.exit(0)
}

const existingCfg = range ? parseEntryConfig(lines, range) : {}
const finalDataDir = explicitData ? dataDirArg : existingCfg.dataDir || dataDirArg
const finalWsDir = explicitWs ? wsDirArg : existingCfg.mailWorkspace || wsDirArg
const finalWsId = existingCfg.mailWorkspaceId || crypto.randomUUID()
const finalSyncMs = existingCfg.syncIntervalMs || '300000'

if (!range) {
  const indent = lines.some((l) => /^\s*- insert:/.test(l)) ? '    ' : ''
  const block = [
    `${indent}- id: ${pluginId}`,
    `${indent}  name: ${pkgName}`,
    `${indent}  disabled: false`,
    `${indent}  config:`,
    `${indent}    syncIntervalMs: ${finalSyncMs}`,
    `${indent}    dataDir: ${quoteYaml(finalDataDir)}`,
    `${indent}    mailWorkspace: ${quoteYaml(finalWsDir)}`,
    `${indent}    mailWorkspaceId: ${quoteYaml(finalWsId)}`,
  ]
  const next = [...lines, ...block]
  writeWithBackup(next)
  process.exit(0)
}

// 已有条目：只补缺失键（install 显式传入 dataDir/mailWorkspace 时覆盖）
const entryLines = lines.slice(range.start, range.end)
const baseIndent = ' '.repeat(range.indent)
const fieldIndent = `${baseIndent}  `
const cfgKeyIndent = `${baseIndent}    `

let configIdx = entryLines.findIndex((l) => /^([ \t]*)config:[ \t]*(#.*)?$/.test(l))
if (configIdx < 0) {
  entryLines.push(`${fieldIndent}config:`)
  configIdx = entryLines.length - 1
}

const desiredKeys = [
  ['syncIntervalMs', finalSyncMs, false],
  ['dataDir', quoteYaml(finalDataDir), explicitData],
  ['mailWorkspace', quoteYaml(finalWsDir), explicitWs],
  ['mailWorkspaceId', quoteYaml(finalWsId), false],
]

let changed = false
for (const [key, formattedVal, shouldOverwrite] of desiredKeys) {
  const keyRe = new RegExp(`^([ \\t]*)${key}:[ \\t]*.*$`)
  let foundIdx = -1
  for (let i = configIdx + 1; i < entryLines.length; i++) {
    const line = entryLines[i]
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue
    const lead = line.match(/^[ \t]*/)[0].length
    if (lead <= range.indent + 2) break
    if (keyRe.test(line)) {
      foundIdx = i
      break
    }
  }
  if (foundIdx >= 0) {
    if (shouldOverwrite) {
      const replacement = `${cfgKeyIndent}${key}: ${formattedVal}`
      if (entryLines[foundIdx] !== replacement) {
        entryLines[foundIdx] = replacement
        changed = true
      }
    }
  } else {
    entryLines.splice(configIdx + 1, 0, `${cfgKeyIndent}${key}: ${formattedVal}`)
    changed = true
  }
}

if (!changed) {
  console.log(`${logPrefix} cordis.patch.yml 条目已就绪`)
  process.exit(0)
}

const next = [...lines.slice(0, range.start), ...entryLines, ...lines.slice(range.end)]
writeWithBackup(next)
NODE
}
