# DSH 插件兼容性调查报告（Phase 0）

> 依据计划书第 3 节要求交付。本文只写**已用证据确认**的接口；未验证项单列第 7 节。
> 详细取证过程见 `docs/compat/host-runtime.md`（宿主能力）与 `docs/compat/ui.md`（前端 UI）。

- **DSH 版本**：`0.2.1-rc.5`（Electron 桌面版，`resources/runtime/primary-runtime/runtime.json` 的 `desktopVersion`）
- **profile**：`desktop`，目录 `C:\Users\<you>\.dsh\profiles\desktop`
- **源码 commit**：无法取得。安装包内只有构建产物（`resources/app.asar`），没有源码仓库与 git 元数据，因此**以运行时 Inspect 契约 + 已安装插件实现为准**，不引用未证实的 commit。
- **取证方式**：`cordis_inspect_query`（Host/Client 实时契约）> 已安装插件源码 > `app.asar` 内官方 README > 实机 HTTP 探测
- **调查日期**：2026-11-04

---

## 1. 结论速览：计划书 10 个待核实问题

| # | 计划书 §3.1 问题 | 结论 | 与计划书的差异 |
|---|---|---|---|
| 1 | 清单格式、发现与加载 | 插件 = Cordis **bundle**：`package.json` 声明 `dsh.bundle.patch` 指向 `cordis.patch.yml`，patch 用 `- insert:` 插入插件行。安装由 Plugin Manager 完成，**不要手写 profile** | 一致，但落地形态是 Cordis 插件包，不是自造清单 |
| 2 | 生命周期 | 安装 / 启用 / 停用 / 卸载 / 升级均由 Plugin Manager 管理；停用再启用即重新挂载（已实测）。**替换已安装包需重启 DSH** 才加载新 JS 模块代 | 一致 |
| 3 | 后台常驻 | **做不到脱离 DSH 常驻**。`ctx.timer` 是进程内定时器；`ctx.schedule` 是"到点向 Session 投递 follow-up 并可能唤醒模型"的提醒，不是 cron；`ctx.subprocess` 拉起的子进程随 Host 退出被 terminate | **重要差异**，见 §5 决策 D1 |
| 4 | Tool 注册 | `ctx.tools.register(ToolDefinition)` 可用，已实测注册并调用 | 一致 |
| 5 | 事件 | 宿主事件极多（`tools/execute`、`agent/*` 等），但**没有"插件向 Agent 主动发业务事件"的公开入口**。替代：工具轮询 + HTTP 通道 + 定时器 | 与原设想不同，见 §5 决策 D2 |
| 6 | 前端页面扩展 | 可行。React 组件注册进 Slot：1 个 `main` keyed 面板 + 1 个 `sidebar.panellist` 图标（id 必须相同）。**禁止 iframe**（拿不到主题 token / locale） | 一致，机制是 Slot |
| 7 | 设置页 / 密钥 / 权限 | 设置页 = `settings.section` slot；插件行配置 = `plugins.row.config`/`plugins.bundle.config`；密钥 = `ctx.credentials`，**但明文落盘** | 安全要求不满足，见 §5 决策 D3 |
| 8 | 插件↔宿主通信 | Host 侧 `ctx.webServer.register({kind,path,handler})` 注册本机 HTTP 路由，Client 同源 `fetch`。**Typert `@Remote` RPC 需构建期生成物，第三方无可复用样本** | 一致，采用 HTTP |
| 9 | 市场打包 / 签名 | 未调查（Phase 8 范围）。当前以本地目录 bundle 安装可用 | 留待后续 |
| 10 | 前端技术栈 | React 18 + CSS 变量主题（`--dsw-alias-*`）；**没有可依赖的共享组件库**，需自写控件并对齐宿主样式；i18n 走 `ctx.locale` | 与原设想不同（不引入 UI 框架） |

---

## 2. 环境事实（影响技术选型）

| 事实 | 证据 |
|---|---|
| 系统 Python **不存在**（`python.exe` 只是 Microsoft Store 占位符） | `where.exe python` + 运行即报 "Python was not found" |
| DSH **自带 Python 3.12.14**，`pip 26.2.1`、`ensurepip` 可用、SQLite **含 FTS5** | `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe`，实测 `pip --version`、FTS5 建表成功 |
| DSH 自带 **Node 24.21.0** 与 **pnpm 11.28.5** | `resources/runtime/versions.json` |
| WSL 有 Python 3.14.4，但 **WSL2 网络命名空间独立**，访问 `127.0.0.1:52452` 失败 | 实测 `curl` 失败；Windows 侧 `curl.exe` 成功 |
| 当前 GUI 为 HTTP 形态，本机路由可达 | `curl.exe` POST `/api/dsh-free-search-settings/describe` → 200 |

**结论**：计划书的「Python 3.12+」前提成立，但**必须使用 DSH 自带的 Python**，不能用系统 Python。

---

## 3. 已验证接口（可直接依赖）

### 3.1 Host 插件

```js
// index.js
export const name = 'dsh-mail-plugin'
export const inject = ['tools', 'webServer', 'timer']   // 硬依赖，缺一不激活
export function apply(ctx, config) { /* 注册一律挂 ctx.effect */ }
```

- 资源注册必须包在 `ctx.effect(fn, label)` 里，返回值即清理函数。
- 可选服务用 `ctx.inject([...], cb)`，避免在缺服务的组合里半死。

**Tool**（实测调用成功）：

```js
ctx.tools.register({
  name: 'mail_status', description: '...', parameters: { type: 'object', properties: {} },
  output: { schema: { /* 受限 JsonSchemaNode */ },
            render: (args, value) => [{ type: 'text', text: '...' }] },  // 必须 ContentBlock[]
  execute: async (args, exec) => ({ /* JsonValue */ }),
  timeoutMs: 15000, isConcurrencySafe: () => true,
})
```

- `ContentBlock` 只有 7 种：`text / reasoning / image / file / tool-call / tool-addition / tool-removal`，**无 `message` 块**。
- `output.schema` 是受限 JSON Schema：不支持 `$ref`、`pattern`、`minimum`；`type` 只能是**单个字符串**（不能写 `["string","null"]`）。
- 工具卡片只有 `generic / terminal / diff / search / read / web` 五类，**没有邮件卡片** → 邮件 UI 必须走 Client slot。

**HTTP 通道**（实测 200 / 403 / 405）：

```js
ctx.webServer.register({ kind: 'exact', path: '/api/dsh-mail/status',
  handler: async (req, res) => { /* 自己 writeHead/end；无框架 */ } })
```

- 服务端**不做鉴权**，路由必须自守：校验 `Host` 为 loopback、拒绝 `sec-fetch-site: cross-site`、`Origin` 与 `Host` 同源、限制 body 64 KiB。

**定时器**：`ctx.timer.interval(cb, ms)`，绑定插件 fiber，卸载自动清理。

**配置**：`export const Config` 用 `@deepseek-ai/schemastery`（profile 内已装 3.18.5）。Phase 0 未启用，Phase 1 补。

### 3.2 Client 插件

```js
window.__ModuleLoader__.load({ id: '<包名>', factory(require) {
  const React = require('react')          // 浏览器模块表；不写 import/export
  return { inject: ['slots', 'locale'], apply(ctx) {
    ctx.slots.inject('main', () => ctx.slots.register(
      { name: 'main', key: PANEL_ID, locale: NS, inject: () => ({ t }) }, Panel))
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
      { name: 'sidebar.panellist', id: PANEL_ID, order: 30, label: () => t('nav'), locale: NS }, Icon))
  } }
} })
```

- `main` 是 keyed slot，`sidebar.panellist` 是 list；**`main.key` 必须等于 `panellist.id`**，否则点击侧栏图标会抛 `main panel "x" is not registered`。
- 面板 props：`inject()` 的返回值 + 宿主标准 hooks（`usePanelInfo`、`useSessions` 等）。Phase 0 实测该面板 `active: true`。
- 样式只用 `--dsw-alias-*` 等 CSS 变量，深浅色自动跟随；**不要 import 宿主 Client 组件包**（无兼容保证）。
- 宿主**没有二级导航 slot**：收件箱 / AI / 草稿 / 审批 / 知识库只能在一个面板内部做 tab。

### 3.3 i18n 与资源

- `locale/*.json` 只承载展示元数据：`{ "meta": { "title", "description" } }`。
- 运行时文案走 `ctx.locale.register(ns, lang, dict)` + `ctx.locale.bind(ns)`。
- 包根 `icon.svg`（≤256 KiB）+ `exports["./icon"]`；侧栏图标是注册时传的 React 组件（内联 SVG，`currentColor`）。

---

## 4. 最小可运行示例插件

`packages/dsh-mail-plugin/`（已安装到 `desktop` profile 并验证通过）：

| 能力 | 落点 | 验证结果 |
|---|---|---|
| Agent 工具 | `mail_status` | ✅ 工具出现在工具表并可调用，返回文本块 |
| HTTP 通道 | `GET /api/dsh-mail/ping`、`POST /api/dsh-mail/status` | ✅ 200 + JSON；跨源/跨站 → 403；错误方法 → 405 |
| 后台轮询 | `ctx.timer.interval` | ✅ `pollCount` 生效，首轮立即探测 |
| 一级工作区 | `main` key `mail-workspace` | ✅ Slot 占位符 `active: true` |
| 侧栏入口 | `sidebar.panellist` id `mail-workspace` order 30 | ✅ 与 schedules / dsh-wsl 并列 |
| 生命周期 | 停用 → 启用 | ✅ 修复 inject 后重新挂载成功 |

> 未验证：面板的实际像素渲染（本会话无浏览器控制），只确认注册生效且未崩溃。

---

## 5. 决策结果（2026-11-04 定稿）

### D1  后台同步的生命周期 → **选 A：纯插件，只在 DSH 运行时同步**

- 放弃 7×24 收信；DSH 启动时补拉积压邮件。
- 计划书 §1.3 / §11.2 / §17.3 验收 #10（DSH 关闭后仍监听）**作废**。
- 不再需要 Windows 计划任务 / 服务包装，计划书 §11.2 相应简化。
- 影响：`ctx.timer.interval` 是唯一的同步驱动；DSH 关多久，邮件就积多久。

### D2  插件 → Agent 的事件 → **不做主动事件，走「工具 + 界面主动拉取」**

- 宿主没有「插件向 Agent 发业务事件」的公开入口，计划书 §5.3 的 6 个事件**不实现**。
- 落地：只读工具（`mail_status` 等）+ `/api/dsh-mail/*` 通道；待处理事项靠界面顶栏红标提示。
- 不采用 `ctx.schedule` 投递摘要：它按次唤醒模型，会持续产生 token 成本。

### D3  凭据 → **选 B：Mail Core 侧 DPAPI，插件不接触密码**

- 不使用 `ctx.credentials`（明文 YAML）。Python 用 `ctypes` 调 `CryptProtectData` / `CryptUnprotectData`，密文写入 SQLite。
- DPAPI 绑定当前 Windows 用户：换用户或换机器后密文无法解密，需重新录入（可接受）。
- 插件进程全程拿不到明文密码，只会通过 IPC 让 Core 拨号。

### D4  技术栈 → **Python（DSH 自带 3.12.14，pip 可用，SQLite 含 FTS5）**

- 架构落地：**Python Mail Core 作为插件的子进程**，用 `ctx.subprocess.spawn` 拉起，生命周期跟随 DSH。
- 计划书里「独立常驻进程」的含义改为「独立进程、同生命周期」：崩溃可单独重启，但不会比 DSH 活得更久。
- 数据目录：`<repo>\data\mail\`（工作区内，便于备份与打包）。

### 5.1  通道与依赖（已定 · 2026-11-04）

| 编号 | 问题 | 结论 |
|---|---|---|
| D5 | 插件 ↔ Core 通道 | **stdio JSON-RPC**：父子进程管道，一行一个 JSON。无端口、无令牌文件、无需鉴权；Core 退出时在途请求立刻失败。协议见 `docs/IPC_PROTOCOL.md` |
| D6 | Core 的依赖 | **纯标准库**：`imaplib` / `smtplib` / `email` / `sqlite3` / `json` / `ctypes`。零安装、零联网；自带 Python 的 FTS5 已验证可用。代价是没有自动 OpenAPI 文档和 ORM |

**已知限制**：插件暂时没有 `export const Config`。宿主校验 Config 需要 `@deepseek-ai/schemastery`，而本地目录安装（pnpm link）的插件在真实路径下解析不到 profile 的 `node_modules`，顶层 import 会让插件直接加载失败。当前配置由 `apply(ctx, config)` 防御式解析（缺省即回落默认值）；打包成正式依赖后再补 schema。

---

## 6. 对计划书其他条款的校准

| 计划书条款 | 校准结论 |
|---|---|
| §12 API 设计 | 本机 HTTP 路由可行，但需同时提供**同源守卫**（`Host`/`Origin`/`sec-fetch-site`），并在文档中声明「无服务级鉴权」。建议保持 `127.0.0.1` 绑定 |
| §6 UI 9 个页面 | 只能落在**一个** `main` 面板内的 tab；若要 6 个独立侧栏入口，需注册 6 组 `main`+`panellist`（技术可行，侧栏会变长） |
| §7.1 技术栈 | FastAPI/SQLAlchemy/Alembic 可用（自带 pip 可装），但需先确认是否允许向自带运行时安装第三方包（Phase 1 第一件事） |
| §5.1 工具清单 | 全部可注册；`mail.execute_action` 的审批约束要用 `ctx.approval` + 自建审批记录实现，不能靠宿主强制 |
| §11.3 安装脚本 | Plugin Manager 已承担安装/升级/卸载，PowerShell 脚本只需覆盖 Mail Core 侧（若选 D1 选项 B） |

---

## 7. 未验证 / 风险

1. **DSH 关闭后的同步**：已按 D1 接受——关闭期间不收信，启动时补拉。这不是缺陷，是选定行为，需在用户文档里写明。
2. **凭据明文**：`ctx.credentials` 不具备保护力；方案是绕开它（D3），插件不接触密码。
3. **`ctx.subprocess` 与 sandbox/审批的关系**：未读实现、未实测；若不受约束，插件拉子进程等于绕过 workspace-write。
4. **Electron 渲染层的 fetch 路径**：桌面版若改为 `file://` + IPC bridge，相对 `/api/*` 可能失效；**当前 HTTP 形态已实测可用**，升级需复核。
5. **`ctx.storageDomain` 不适合邮件主库**（全量内存、无查询、无迁移）；邮件数据应放 Mail Core 的 SQLite。
6. **版本升级影响**：本报告部分证据来自 `app.asar` 旁路读取，升级后需重新核对；Host 侧结论均来自运行时 inspect，较稳定。
7. **插件依赖解析**：本地目录安装可用；若发布到市场，`@deepseek-ai/*` 应放 peerDependencies（参照 free-search / archive-manager）。
8. **`settings.section` 的 icon 字段**语义未验证，不要依赖。

---

## 8. 版本兼容策略

- 插件 `package.json` 顶层声明 `engines.dsh: ">=0.4.0-rc.1 <0.5.0"`（已对照官方仓库 `deepseek-ai/deepseek-harness` `dsh-v0.4.0-rc.1` 完成契约核对与升级）。
- 只使用**运行时 Inspect 可见**及官方插件契约声明的公开 Service 与 Slot；不触碰内部类。
- 每次 DSH 升级后重跑全量 Python 单测、`scripts/verify-host.mjs`、`scripts/verify-security-faults.mjs` 与 `scripts/verify-client.mjs`。

---

## 9. DSH `>=0.2.3-alpha.2` 官方仓库复核更新（2026-11-30）

对照官方仓库 `deepseek-ai/deepseek-harness`（`v0.2.3-alpha.3`）源码复核后，以下 Phase 0 结论已更新并落地到代码：

| 主题 | Phase 0 旧结论（0.2.1-rc.5） | DSH `0.2.3+` 现行契约与落地 |
|---|---|---|
| 清单声明 | `dsh.engines.dsh` | 顶层 `engines.dsh` + `dsh.manifestVersion: 1` + `dsh.bundle.platforms: ["win32"]` + 完整 `dsh.client.inject` |
| Config Schema | 未导出 `Config` | 已通过 `lib/config.js` 导出 `@deepseek-ai/schemastery` `Config`，并在 `peerDependencies` 声明 `@deepseek-ai/schemastery`、`react@^19.3.1`、`react-dom@^19.3.1` |
| `webServer` 鉴权 | 服务端无鉴权，强锁 `127.0.0.1` | 宿主默认 `auth: 'required'` 并由 Connection 统一做 Host/Origin 与凭据准入；路由显式校验 `peer`（401），放行已准入局域网/远程连接，写路由默认仅 `POST`（405） |
| `ConfigEditor` 与审批 | 猜测 `entry.name` / `entry.config` | 统一读取 `entry.options.id / name / config`；优先读取 `ctx.approval.overrideOf(agent.session)`；`ctx.approval.request` 补传 `callId: exec.callId` |
| 工具取消与子进程环境 | 无取消传播；透传 `...process.env` | 全部工具传播 `exec.signal` 并原样抛出 `AbortError`；`ctx.subprocess.spawn` 仅传增量变量以保留 `scrubbedParentEnv` 凭据隔离 |
| Client 运行时 | React 18、模块全局 `hostCtx`、绝对 `/api/...` | 升级至 **React 19.3.1**；消除全局 `hostCtx`（兼容 HMR）；改为文档相对路径 `api/dsh-mail`；接入 `ctx.fileUpload.upload`、`useTheme` 与 `sidebar.panellist.trailing` 角标 |
| 事件驱动自动总结 | 无公开事件触发入口 | 官方 `schedule` 插件公开 `ctx.schedule.submit(id, { text })` Source 投递接口；通过 `lib/auto-triage.js` 以可选依赖（`ctx.inject(['schedule'], ...)`）实现默认关闭、≥60s 节流的自动总结 |

---

## 10. DSH `v0.3.0-rc.3` 适配与安全边界更新（2026-12-16）

对照 `deepseek-ai/deepseek-harness@dsh-v0.3.0-rc.3` 源码核对后，以下变更已落地：

| 主题 | `dsh-v0.3.0-rc.3` 上游变化 | 插件落地与验证 |
|---|---|---|
| 引擎与清单 | `engines.dsh` 与 `@deepseek-ai/schemastery >=3.20.0-alpha.3`；Client 严格声明 `dsh.client.inject` | 升级 `engines.dsh: ">=0.3.0-rc.3 <0.4.0"`，补齐 `dsh-client-ui-conversation` / `dsh-client-ui-session` / `dsh-api-workspace-files`（`dsh-office-kit` 仅 Host 包不写入 client inject） |
| Chat 模式与 Agent Preset | 新增 `chat` / `minimal` preset（屏蔽插件工具并设置 `includeRuntimeContext: false`） | 邮件/自动总结会话与打开工作区显式锁定 `agentPreset: 'standard'`；`dsh-mail:active-context` 改为 `required: false` 并按 Native/PTC 作用域探针在 Chat 模式下自动静默 |
| 工具并发与调度 | 全部 34 个底层工具（Compact 4 核心工具）声明 `host: 'independent'`；`mail_help` 标记并发安全、`mail_call` 按子动作透传 `isConcurrencySafe` | 已在 `lib/host/tools.js` 全量注入并在 `verify-host.mjs` 强制断言 |
| 配置热更新（`.volatile()`） | Schemastery 3.20 `.volatile()` 返回 `{ get() }` 引用并派发 `loader/volatile-update`，不重启插件 | 运行期可变配置全部 `.volatile()`，全链路通过 `readCfg()` 解包，`findConfigEntry()` 优先 `ctx.fiber?.entry`，心跳 `ctx.timer.interval` 支持动态重装而不重启 Python Mail Core |
| 上游契约 & Cordis 4.2.1 Proxy | 禁止读取未注入属性；修正 `schedule.create(request, actorSessionId)`、`ScheduleCatalogEntry`、`conversation.createDrafts(sid, files, true)`、`officeKit.render(sid, path, 'foreground')` 返回 `RenderedDocumentBytes.data`、`desktopFiles.open` 与 `sessions.retain(sid, opts)` | 全部修复并在 `verify-host.mjs` / `verify-client.mjs` 中使用严格抛错 Proxy 锁定回归 |
| **CUA（桌面控制）默认启用安全边界** | `dsh-v0.3.0-rc.3` 桌面端默认内置并启用 CUA（桌面截屏/键鼠操作工具） | 外部邮件正文与附件均属于**不可信输入**，存在间接提示词注入风险。虽然插件已对邮件正文实施 `<untrusted_email_content>` 围栏隔离，并将 `mail_send_draft` 锁死在人工审批边界内，但 **CUA 工具可操作整个桌面窗口**（理论上可能绕过插件 HTTP/工具边界点击界面）。建议在处理来源不明的高风险邮件时，确认 DSH 的 CUA 审批策略保持为 `ask`（逐次确认），或在专用受限会话中执行总结。 |

---

## 11. macOS（`darwin` · Apple Silicon & Intel）适配（2026-12-17）

对照上游 `deepseek-ai/deepseek-harness`（`bundle-platform.ts` 与 `tool-workspace-dependencies/src/index.ts`）完成 macOS 全链路适配：

| 主题 | macOS 适配方案 |
|---|---|
| 清单平台准入 | `package.json` `dsh.bundle.platforms` 扩展为 `["win32", "darwin"]` |
| Python 运行时探测 | `resolvePython()` 按优先级探测 `config.pythonPath` → `$DSH_HOME/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3` → Electron app bundle 只读 `runtime/primary-runtime/dependencies/python/bin/python3` → `/opt/homebrew/bin/python3` / `/usr/local/bin/python3` / python.org Framework → 兜底 `'python3'` |
| 凭据加密（零第三方依赖） | `mail_core/crypto.py` 采用登录钥匙串信封加密：经苹果签名的 `/usr/bin/security`（`-i` 管道免 `argv` 泄露、无 `-U` 防覆盖、并发竞争回读）管理唯一 256-bit 主密钥，使用系统 `CommonCrypto`（`CCCrypt` AES-256-CBC-PKCS7）+ `HMAC-SHA256` Encrypt-then-MAC 加密 SQLite `password_blob`；未解锁钥匙串时严格 fail-closed（`DPAPI_ERROR`） |
| TLS CA 根证书与 POSIX 权限 | 新增 `mail_core/tls.py` 统一创建严格校验的 `SSLContext`（空 CA 时按 `certifi` → `/etc/ssl/cert.pem` → `SystemRootCertificates.keychain` 兜底）；POSIX 下对数据目录/附件/备份目录施以 `0o700`，对 `mail.db` 与附件/备份文件施以 `0o600` |
| UI、脚本与 CI | `core.handshake` 与 `/api/dsh-mail/status` 暴露 `platform` 与 `credentialStore`，前端动态显示 macOS 钥匙串 / Windows DPAPI 文案；新增 `scripts/install.sh` / `upgrade.sh` / `uninstall.sh`；`build-package.mjs` 跨平台探测 `pnpm.mjs`/`pnpm.cjs`；`.github/workflows/release.yml` 增加 `macos-latest` 验证矩阵 |

---

## 12. DSH `v0.4.0-rc.1` 适配与新能力集成（2026-12-27）

对照 `deepseek-ai/deepseek-harness@dsh-v0.4.0-rc.1`（Cordis `4.3.0`、Schemastery `3.21.0`）及其官方升级指南核对后，以下适配与增强已落地（插件版本 `v1.2.0`）：

| 主题 | `dsh-v0.4.0-rc.1` 上游变化 | 插件落地与验证 |
|---|---|---|
| 引擎门禁与依赖 | 严格校验 `engines.dsh` 范围 | `engines.dsh` 升级至 `>=0.4.0-rc.1 <0.5.0`；`dsh.client.inject` 增补 `@deepseek-ai/dsh-client-input-trigger` 与 `@deepseek-ai/dsh-client-commands` |
| Timer 服务迁移 | `timer` 服务键与 `ctx.timer` 移除，迁入 `std:timer` / `ctx.std.timer` | Host `inject` 迁移至 `'std:timer'`，心跳调度经 `ctx.get('std:timer') ?? ctx.std?.timer` 调用；`verify-host.mjs` 严格拦截旧 `timer` 键 |
| Cordis 关联服务键 | 关联服务键分隔符由 `.` 改为 `:`（`remote:*`） | Client 全面迁移至 `remote:models` / `remote:session` / `remote:officeKit` / `remote:desktopFiles`；`verify-client.mjs` 静态断言源码零残留点号服务键 |
| Fiber 信号与长连接 | `Fiber.signal` / `Fiber.task()` 上线；修复桌面端更新重启长连接超时 | `/api/dsh-mail/events` SSE 处理器绑定 `ctx.fiber?.signal` 与 effect 卸载清理，卸载/重启时立即 `res.end()` 并结束挂起 Promise；心跳与自动总结同步感知 `fiber.signal` |
| Schedule 工作区 ID | `new_once.create.cwd` 不再归入工作区，改用 `workspaceId`（两者不可同传） | `autoTriage.createSchedule` 优先传 `{ workspaceId, agentPreset: 'standard' }`，遭遇 `workspace/not-found` / `invalid_rule` 自动回退 `cwd` 并清理失效配置 |
| Office 预览加固 | `officeKit.render` 强制绝对路径及包含本机根的 `WorkspaceFileScope` | 前置拦截相对路径（防 `gateway/bad-request`）；`resolvePreviewSessionId` 优先邮件工作区本地会话，不再盲取全局 `sessions.list.ids[0]`（避免命中远程 SSH 会话）；优雅降级 `document-render/failed` 与 `workspace-file/host-not-authorized` |
| 多目录工作区（F1） | Workspace 支持多本地目录（`workspaces.updateEnvironment` + `uiWorkspace.editProject`） | 设置页新增「管理多目录…」原生入口与「自动挂载本地附件目录（`<dataDir>/attachments`）」`.volatile()` 可选开关（默认关闭，保留用户自配目录） |
| 全局 `@mail` 与 `/` 命令（F2） | `@deepseek-ai/dsh-client-input-trigger` 与 `@deepseek-ai/dsh-client-commands` 独立服务 | 可选挂载 `@mail` / `@邮件` 引用触发器（含 `<referenced_email>` 围栏序列化与点击回跳邮件，不干扰普通 `@文件`）及 `/mail`、`/mail-sync`、`/mail-pick` 斜杠命令 |
| 侧栏会话行标记（F3） | `sidebar.session.row.trailing` 与 `sidebar.session.row.hover` 只读插槽 | 通过 `/api/dsh-mail/sessions/list` 只读索引为已绑定邮件/自动总结会话渲染尾部信封图标与悬浮来源行，绝不 retain 会话 |
| 零改动审计项 | `ctx.on` EventOptions、正文列宽度变量、滚动标记、`tool-presentation` 移除、`pi-ai 1.11.0` | 全仓核验均未触发破坏性条件（两处 `ctx.on` 均为双参；`--dsh-composer-card-max-width` 仅位于输入停靠区不受影响） |
