/**
 * 前端 client.js 分层验证入口。
 *
 * 拆分为 4 个独立验证模块（位于 scripts/verify-client/）：
 *   1. interactive.mjs         —— 轻量 hooks 运行时状态流转（收件箱、待跟进、会议邀请、草稿箱删除）
 *   2. views-core.mjs          —— 真实 React 19 核心视图 SSR 渲染与交互契约
 *   3. views-platform.mjs      —— 平台适配、安全 CSP、i18n、OAuth/Exchange 与日历四视图
 *   4. inline-agent.mjs        —— 内联实时 Agent 会话、热池保活与模型目录
 *   5. native-conversation.mjs —— DSH 原生嵌入式对话、空白槽位与知识库文件直投
 */
import {
  React,
  check,
  checkRegistrations,
  failures,
  loadClient,
  makeFakeCtx,
} from './verify-client/shared.mjs'
import { runInteractivePass } from './verify-client/interactive.mjs'
import { checkCoreViews } from './verify-client/views-core.mjs'
import { checkPlatformAndFeatureViews } from './verify-client/views-platform.mjs'
import { runInlineAgentPass } from './verify-client/inline-agent.mjs'
import { runNativeConversationPass } from './verify-client/native-conversation.mjs'

async function runRealReactPass() {
  const dictionaries = []
  const registrations = []
  const { id, module } = loadClient((name) => {
    if (name === 'react') return React
    throw new Error(`未预期的外部模块: ${name}`)
  })
  module.apply(makeFakeCtx(dictionaries, registrations))
  checkRegistrations(id, module, dictionaries, registrations)

  const views = module.__test
  check(Boolean(views), 'client 模块没有导出 __test（渲染测试需要）')
  if (!views) return

  const h = React.createElement
  const warnings = []
  const originalError = console.error
  console.error = (...args) => warnings.push(args.map(String).join(' '))

  try {
    const shared = await checkCoreViews({ views, h })
    await checkPlatformAndFeatureViews({ views, h, dictionaries, shared })
  } finally {
    console.error = originalError
  }

  const reactWarnings = warnings.filter((line) => /Warning:|validateDOMNesting|Each child/i.test(line))
  if (reactWarnings.length > 0) {
    failures.push(`React 告警 ${reactWarnings.length} 条: ${reactWarnings[0].slice(0, 200)}`)
  }
}

await runInteractivePass()
await runRealReactPass()
await runInlineAgentPass()
await runNativeConversationPass()

if (failures.length > 0) {
  console.error('FAIL')
  for (const message of failures) console.error(` - ${message}`)
  process.exit(1)
}

const reactVersion = React.version
console.log('OK')
console.log('  交互状态流转遍: 收件箱拉取 / 设置分类切换 / 待跟进批量已处理 / 未读角标同步 / 移动工具条 / 504 防清空 / 草稿箱删除')
console.log(`  真实 React 遍: ${reactVersion}，覆盖 面板/收件箱（空/有账户）/设置页/空态/图标/内联 Agent 对话/DSH 原生嵌入式对话`)
