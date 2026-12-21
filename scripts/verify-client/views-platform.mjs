import {
  React,
  check,
  renderToStaticMarkup,
  source,
  statusPayload,
  t,
} from './shared.mjs'

export async function checkPlatformAndFeatureViews({ views, h, dictionaries, shared }) {
  const { baseMessage, twoAccounts, agentMarkup, historyMarkup } = shared
    // Phase B: DSH 0.2.3 契约（React 19、文档相对路径、侧栏角标、HTML CSP 与深浅主题）
    check(String(React.version).startsWith('19.'), `[真实渲染] 应运行在 React 19，实际 ${React.version}`)
    check(views.API === 'api/dsh-mail', `[真实渲染] API 应使用文档相对路径 api/dsh-mail，实际 ${views.API}`)

    const badgeStore = views.createBadgeStore()
    badgeStore.setCount(7)
    const badgeWide = renderToStaticMarkup(
      h(views.MailBadge, { wide: true, useBadgeCount: (sel) => sel(badgeStore.getSnapshot()) }),
    )
    check(badgeWide.includes('>7<'), `[真实渲染] 侧栏宽模式角标应显示 7，实际 ${badgeWide}`)
    const badgeZero = renderToStaticMarkup(
      h(views.MailBadge, { wide: true, useBadgeCount: () => 0 }),
    )
    check(badgeZero === '', '[真实渲染] 角标计数为 0 时不应渲染元素')

    const darkDoc = views.emailHtmlDocument('<p>Hello</p><img src="https://track.example/p.png">')
    check(darkDoc.includes("default-src 'none'"), '[真实渲染] HTML 邮件必须带严格 CSP')
    check(darkDoc.includes('img-src data:;'), '[真实渲染] 默认应拦截外部远程图片')
    check(darkDoc.includes('#0f1115'), '[真实渲染] 深色主题应使用深色画布')

    const lightDoc = views.emailHtmlDocument('<p>Hello</p>', { allowRemoteImages: true, theme: 'light' })
    check(lightDoc.includes('img-src data: https: http:'), '[真实渲染] 开启外部图片后应放行 https/http')
    check(lightDoc.includes('#ffffff'), '[真实渲染] 浅色主题应使用浅色画布')

    const msgWithRemoteImg = renderToStaticMarkup(
      h(views.MessageHtml, { t, html: '<p>Quote</p><img src="https://cdn.example/logo.png">' }),
    )
    check(msgWithRemoteImg.includes('t:mail.remoteImagesBlocked'), '[真实渲染] 远程图片提示应走 i18n key')
    check(msgWithRemoteImg.includes('t:mail.showRemoteImages'), '[真实渲染] 显示远程图片按钮应走 i18n key')

    // 远程图片识别覆盖：协议相对 //、属性含 >（如邮箱尖括号）、srcset、background、VML，且不误报 data:
    check(views.hasRemoteImages('<img src="//cdn.example/logo.png">') === true, '[远程图片] 应识别协议相对 // 图片链接')
    check(
      views.hasRemoteImages('<img title="Aster <aster@example.com>" src="https://cdn.example/logo.png">') === true,
      '[远程图片] 应识别属性内含 > 字符的 <img> 标签',
    )
    check(views.hasRemoteImages('<img srcset="https://cdn.example/a.png 2x">') === true, '[远程图片] 应识别 srcset 远程图片')
    check(views.hasRemoteImages('<td background="https://cdn.example/bg.png"></td>') === true, '[远程图片] 应识别 background 远程图片')
    check(views.hasRemoteImages('<v:imagedata src="https://cdn.example/vml.png">') === true, '[远程图片] 应识别 Outlook VML 远程图片')
    check(views.hasRemoteImages('<img src="data:image/png;base64,AAAA">') === false, '[远程图片] data: 内嵌图不应误判为远程图片')
    check(views.hasCidImages('<img src="cid:logo001@example.com">') === true, '[内嵌图] 应识别未解析的 cid: 图片引用')
    check(
      views.sanitizeEmailHtml('<img src="//cdn.example/logo.png">').includes('src="https://cdn.example/logo.png"'),
      '[HTML 清洗] 协议相对 // 图片链接应补全为 https:// 以便在 srcDoc 中加载',
    )
    const msgWithProtoRelative = renderToStaticMarkup(
      h(views.MessageHtml, { t, html: '<img title="A <a@b.com>" src="//cdn.example/logo.png">' }),
    )
    check(msgWithProtoRelative.includes('t:mail.remoteImagesBlocked'), '[真实渲染] 协议相对与含 > 属性的远程图也应弹出拦截提示')
    check(darkDoc.includes('<meta name="referrer" content="no-referrer">'), '[HTML 清洗] iframe 文档应带 no-referrer 以避免防盗链 403')
    check(
      views.sanitizeEmailHtml('<base href="https://www.chinabridgeenergy.com/"><img src="/images/cbe.png" alt="CBE">').includes(
        'src="https://www.chinabridgeenergy.com/images/cbe.png"',
      ),
      '[HTML 清洗] 应基于 <base href> 补全相对路径图片链接',
    )
    check(
      views.hasRemoteImages('<base href="https://www.chinabridgeenergy.com/"><img src="/images/cbe.png" alt="CBE">') === true,
      '[远程图片] 应识别通过 <base href> 解析的远程图片',
    )
    check(
      views.hasRemoteImages('<img src="https&#58;//cdn.example/logo.png">') === true,
      '[远程图片] 应识别含 HTML 实体编码的远程图片链接',
    )
    check(
      views.hasRemoteImages("<img alt=It's src=\"https://cdn.example/logo.png\">") === true,
      '[远程图片] 应识别前序无引号属性含单引号的 <img> 远程图片',
    )
    check(
      views.hasRemoteImages('<svg><image xlink:href="https://cdn.example/a.png"/></svg>') === true &&
        views.hasRemoteImages('<a href="https://cdn.example/page">link</a>') === false,
      '[远程图片] 应识别 SVG <image> 远程图且不误报普通 <a> 链接',
    )
    check(
      views.hasUnresolvedInlineImages('<img src="cid:cbe@corp">') === true &&
        views.hasUnresolvedInlineImages('<img src="image001.png" alt="CBE">') === true &&
        views.hasUnresolvedInlineImages('<img src="data:image/png;base64,AAAA">') === false &&
        views.hasUnresolvedInlineImages('<img src="https://cdn.example/logo.png">') === false,
      '[内嵌图] hasUnresolvedInlineImages 应识别 cid: 与相对路径 Content-Location 引用且排除 data:/https:',
    )

    const autoTriageStatus = {
      ...statusPayload,
      autoTriage: {
        enabled: true,
        scheduleId: 'sched-inbox-01',
        attached: true,
        minIntervalMs: 120_000,
        submittedCount: 4,
        lastSubmittedAt: '2026-12-01T00:00:00Z',
        lastError: 'SOURCE_TASK_BUSY: task busy',
      },
    }
    const settingsAutoTriage = renderToStaticMarkup(
      h(views.SettingsView, { t, status: autoTriageStatus, initialCategory: 'ai' }),
    )
    check(settingsAutoTriage.includes('t:mail.settingsAutoTriage'), '[真实渲染] 设置页 AI 分类应显示自动总结区块')
    check(settingsAutoTriage.includes('sched-inbox-01'), '[真实渲染] 设置页 AI 分类应回显 Schedule 任务 ID')
    check(settingsAutoTriage.includes('t:mail.autoTriageAttached'), '[真实渲染] 设置页 AI 分类应显示已挂载 Schedule 状态')
    check(settingsAutoTriage.includes('SOURCE_TASK_BUSY'), '[真实渲染] 设置页 AI 分类应展示最近一次 Schedule 拒绝/错误')

    // 内联 Agent 协作栏：快捷芯片、会话状态与「打开完整会话」按钮
    check(agentMarkup.includes('t:mail.agentChipSummarize'), '[真实渲染] Agent 区应显示快捷指令芯片（总结）')
    check(agentMarkup.includes('t:mail.agentChipDraftReply'), '[真实渲染] Agent 区应显示快捷指令芯片（起草回复）')
    check(agentMarkup.includes('t:mail.agentChipActionItems'), '[真实渲染] Agent 区应显示快捷指令芯片（提取待办）')
    const agentWithSession = renderToStaticMarkup(
      h(
        views.HostActionsContext.Provider,
        {
          value: {
            openSessionInDsh: () => {},
            retainSession: () => ({ release() {}, stop() {} }),
            lookupContactSession: async () => '',
          },
        },
        h(views.AgentMailComposer, { t, message: baseMessage, sessionId: 'sess_live_1' }),
      ),
    )
    check(agentWithSession.includes('t:mail.agentInlineLive'), '[真实渲染] 绑定会话后应显示内联实时状态标签')
    check(agentWithSession.includes('t:mail.agentInlineOpenFull'), '[真实渲染] 绑定会话后应显示「打开完整会话」按钮')
    check(!agentWithSession.includes('data-mail-agent-model-select="true"'), '[真实渲染] 无模型目录且未设置模型时不应渲染空下拉框')

    // 模型编解码 + 设置页默认模型选择器 + AI 协作区模型切换下拉框
    const encodedSlash = views.encodeModelKey({ provider: 'openrouter', model: 'anthropic/claude-sonnet-4' })
    const decodedSlash = views.decodeModelKey(encodedSlash)
    check(
      decodedSlash && decodedSlash.provider === 'openrouter' && decodedSlash.model === 'anthropic/claude-sonnet-4',
      `[模型键] encode/decode 应无损支持含斜杠模型 ID，实际 ${JSON.stringify(decodedSlash)}`,
    )
    const sampleCatalog = {
      default: { provider: 'deepseek', model: 'deepseek-chat' },
      routableProviders: ['deepseek', 'openrouter'],
      groups: [
        {
          id: 'deepseek',
          name: 'DeepSeek',
          models: [
            { id: 'deepseek-chat', name: 'DeepSeek Chat' },
            {
              id: 'deepseek-reasoner',
              name: 'DeepSeek Reasoner',
              badge: 'R1',
              reasoning: {
                defaultEffort: 'medium',
                efforts: [
                  { id: 'low', name: 'Low' },
                  { id: 'medium', name: 'Medium' },
                  { id: 'high', name: 'High' },
                ],
              },
            },
          ],
        },
        {
          id: 'openrouter',
          name: 'OpenRouter',
          models: [{ id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4' }],
        },
      ],
      failures: [],
    }
    const sampleModelCtx = {
      catalog: sampleCatalog,
      loading: false,
      error: '',
      unavailable: false,
      defaultModel: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' },
      reload: async () => {},
    }
    const settingsWithModels = renderToStaticMarkup(
      h(
        views.ModelCatalogContext.Provider,
        { value: sampleModelCtx },
        h(views.SettingsView, {
          t,
          initialCategory: 'ai',
          status: { ...statusPayload, defaultModel: sampleModelCtx.defaultModel },
        }),
      ),
    )
    check(settingsWithModels.includes('data-settings-default-model="true"'), '[真实渲染] 设置页 AI 分类应渲染默认模型配置区')
    check(settingsWithModels.includes('data-mail-default-model-select="true"'), '[真实渲染] 设置页 AI 分类应渲染默认模型下拉框')
    check(settingsWithModels.includes('<optgroup label="DeepSeek">') && settingsWithModels.includes('Claude Sonnet 4'), '[真实渲染] 设置页默认模型下拉框应按提供方分组展示模型')
    check(settingsWithModels.includes('data-mail-default-reasoning-select="true"'), '[真实渲染] 选中支持推理深度的模型时应显示推理深度下拉框')
    check(
      settingsWithModels.includes('data-settings-tool-mode="true"') &&
        settingsWithModels.includes('data-mail-tool-mode-select="true"') &&
        settingsWithModels.includes('t:mail.toolModeCompact') &&
        settingsWithModels.includes('t:mail.toolModeFull'),
      '[真实渲染] 设置页 AI 分类应渲染 Agent 工具注入模式切换器（compact/full）',
    )

    const agentWithModels = renderToStaticMarkup(
      h(
        views.ModelCatalogContext.Provider,
        { value: sampleModelCtx },
        h(views.AgentMailComposer, { t, message: baseMessage, sessionId: 'sess_live_1' }),
      ),
    )
    check(agentWithModels.includes('data-mail-agent-model-select="true"'), '[真实渲染] AI 协作区应渲染模型切换下拉框')
    check(agentWithModels.includes('DeepSeek Reasoner') && agentWithModels.includes('Claude Sonnet 4'), '[真实渲染] AI 协作区模型下拉框应包含目录模型')
    check(agentWithModels.includes('data-mail-agent-reasoning-select="true"'), '[真实渲染] AI 协作区应为推理模型渲染推理深度下拉框')

    // PR 3/3: Modern Soft Workspace × DSH 0.2.3 设计系统与无障碍验收
    const css = String(views.DSH_MAIL_CSS || '')
    check(css.includes('.dm-card') && css.includes('.dm-elevated') && css.includes('.dm-ai-dock'), '[DSH 样式] 应注入 .dm-card / .dm-elevated / .dm-ai-dock 作用域类')
    check(css.includes(':focus-visible'), '[DSH 样式] 应包含 :focus-visible 键盘焦点环')
    check(css.includes('@media (hover: hover)'), '[DSH 样式] 悬停规则必须包在 @media (hover: hover) 内')
    check(css.includes('prefers-reduced-motion'), '[DSH 样式] 应尊重 prefers-reduced-motion 减弱动效')
    check(css.includes('0.5px solid'), '[DSH 样式] 应使用 0.5px 发丝中性边框')
    check(css.includes('corner-shape:round'), '[DSH 样式] 圆形/胶囊圆角应配对 corner-shape: round')
    check(!css.includes('body[data-ds-dark-theme]'), '[DSH 样式] 不得使用官方已弃用的 body[data-ds-dark-theme] 选择器')
    check(!/\#[0-9a-fA-F]{3,8}\b/.test(css), '[DSH 样式] 作用域样式表不得包含硬编码十六进制色值')

    // useTheme 主题读取修复：优先 active.colorScheme，回退 resolved
    check(views.resolveThemeMode({ active: { colorScheme: 'light' }, resolved: 'dark' }) === 'light', '[主题] 应优先读取 active.colorScheme=light')
    check(views.resolveThemeMode({ active: { colorScheme: 'dark' }, resolved: 'light' }) === 'dark', '[主题] 应优先读取 active.colorScheme=dark')
    check(views.resolveThemeMode({ resolved: 'light' }) === 'light', '[主题] 无 active 字段时应回退到 resolved')

    // SettingsView 4 格 Bento 状态卡（系统状态分类）+ AutoTriageField role="switch"（AI 模型分类）
    const settingsStatusBento = renderToStaticMarkup(
      h(views.SettingsView, { t, status: autoTriageStatus, initialCategory: 'status' }),
    )
    check(settingsStatusBento.includes('data-settings-bento="true"'), '[真实渲染] 设置页系统状态分类应渲染 4 格 Bento 运行状态卡')
    check(settingsAutoTriage.includes('role="switch"') && settingsAutoTriage.includes('aria-checked="true"'), '[真实渲染] AutoTriage 开关应使用 role="switch" 与 aria-checked')

    // AutoTriageField 3 步引导向导（离线提示 / 在线一键创建 / 已绑定任务下拉与测试投递）
    const wizardCreateHtml = renderToStaticMarkup(
      h(views.AutoTriageField, {
        t,
        status: { autoTriage: { enabled: false, scheduleId: '', scheduleAvailable: true, canCreateSchedule: true, minIntervalMs: 60_000 } },
        initialWizardState: { loaded: true, available: true, canCreate: true, tasks: [], boundTask: null },
      }),
    )
    check(
      wizardCreateHtml.includes('data-auto-triage-wizard="true"') &&
        wizardCreateHtml.includes('data-auto-triage-health="online"') &&
        wizardCreateHtml.includes('data-auto-triage-create-panel="true"') &&
        wizardCreateHtml.includes('data-auto-triage-create-btn="true"'),
      '[真实渲染] 自动总结向导未绑定时应默认展示一键创建专用任务面板',
    )

    const wizardBoundHtml = renderToStaticMarkup(
      h(views.AutoTriageField, {
        t,
        status: { autoTriage: { enabled: true, attached: true, scheduleId: 'sch_1', scheduleAvailable: true, canCreateSchedule: true, minIntervalMs: 60_000, submittedCount: 4 } },
        initialWizardState: {
          loaded: true,
          available: true,
          canCreate: true,
          tasks: [{ id: 'sch_1', title: '邮件自动总结', active: true, sessionId: 'sess_1' }],
          boundTask: { id: 'sch_1', title: '邮件自动总结', active: true, sessionId: 'sess_1' },
        },
      }),
    )
    check(
      wizardBoundHtml.includes('data-auto-triage-pick-panel="true"') &&
        wizardBoundHtml.includes('data-auto-triage-select="true"') &&
        wizardBoundHtml.includes('data-auto-triage-test-btn="true"') &&
        wizardBoundHtml.includes('邮件自动总结'),
      '[真实渲染] 自动总结向导已绑定时应展示任务下拉列表与测试投递按钮',
    )

    // 方案 A：ApprovalsRail 合流展示直发/失败报错 + 底部直达完整审计日志 + AuditLogSection
    const railAuditHtml = renderToStaticMarkup(
      h(views.ApprovalsRail, {
        t,
        open: true,
        onClose: () => {},
        onOpenFullAudit: () => {},
        status: {
          ...statusPayload,
          audit: {
            total: 2,
            recent: [
              {
                id: 'act_direct_1',
                source: 'direct',
                result: 'failed',
                subject: '人工直发失败邮件',
                to: 'client@example.com',
                error: 'SMTP 535 auth failed',
                timestamp: '2026-12-13T10:00:00Z',
              },
            ],
          },
        },
      }),
    )
    check(
      railAuditHtml.includes('人工直发失败邮件') &&
        railAuditHtml.includes('SMTP 535 auth failed') &&
        railAuditHtml.includes('t:mail.auditDirectSendLabel') &&
        railAuditHtml.includes('data-open-full-audit="true"'),
      '[真实渲染] ApprovalsRail 应合并展示人工直发、失败报错与底部完整审计日志入口',
    )

    const auditPanelHtml = renderToStaticMarkup(
      h(views.AuditLogSection, {
        t,
        initialAuditData: {
          total: 2,
          limit: 20,
          offset: 0,
          hasMore: false,
          items: [
            {
              id: 'act_1',
              source: 'direct',
              result: 'sent',
              subject: '季度更新',
              to: 'boss@example.com',
              accountAddress: 'me@example.com',
              contentHash: 'abcdef1234567890',
              timestamp: '2026-12-13T10:00:00Z',
              error: '',
            },
            {
              id: 'apr_2',
              source: 'agent',
              result: 'rejected',
              subject: '自动回复草稿',
              to: 'ext@example.com',
              accountAddress: 'me@example.com',
              contentHash: '1234567890abcdef',
              timestamp: '2026-12-13T09:50:00Z',
              error: '',
            },
          ],
        },
      }),
    )
    check(
      auditPanelHtml.includes('data-audit-log-section="true"') &&
        auditPanelHtml.includes('data-audit-source-filter="true"') &&
        auditPanelHtml.includes('data-audit-result-filter="true"') &&
        auditPanelHtml.includes('data-audit-export-json="true"') &&
        auditPanelHtml.includes('data-audit-export-csv="true"') &&
        auditPanelHtml.includes('季度更新') &&
        auditPanelHtml.includes('自动回复草稿'),
      '[真实渲染] 设置内 AuditLogSection 应展示来源/结果筛选、导出按钮与审计记录',
    )

    // ContactCardPopover 发件人名片浮窗：外域提示 + 查看往来邮件 + 写信/拉黑/添加联系人三栏动作
    const contactCardHtml = renderToStaticMarkup(
      h(views.ContactCardPopover, {
        t,
        rawAddress: '王总 <wang@partner.io>',
        accountAddress: 'me@company.com',
        onClose: () => {},
      }),
    )
    check(contactCardHtml.includes('data-contact-card-popover="true"'), '[真实渲染] ContactCardPopover 应正常渲染')
    check(contactCardHtml.includes('王总') && contactCardHtml.includes('wang@partner.io'), '[真实渲染] 名片浮窗应显示姓名与邮箱')
    check(contactCardHtml.includes('t:mail.cardExternalWarning'), '[真实渲染] 外域发件人名片应显示外域提示')
    check(
      contactCardHtml.includes('t:mail.cardViewHistory') &&
        contactCardHtml.includes('t:mail.cardCompose') &&
        contactCardHtml.includes('t:mail.cardBlock') &&
        contactCardHtml.includes('t:mail.cardAddContact'),
      '[真实渲染] 名片浮窗应具备查看往来邮件、写信、拉黑、添加联系人功能',
    )

    // LeftSidebar 折叠大图标精简侧栏（Icon Rail）
    const collapsedSidebarHtml = renderToStaticMarkup(
      h(views.LeftSidebar, {
        t,
        status: { ...statusPayload, accounts: twoAccounts, counters: { ...statusPayload.counters, unread: 7 } },
        tab: 'inbox',
        collapsed: true,
        onToggleCollapse: () => {},
      }),
    )
    check(collapsedSidebarHtml.includes('dm-sidebar-collapsed') && collapsedSidebarHtml.includes('data-sidebar-collapsed="true"'), '[真实渲染] 侧栏收起态应应用 dm-sidebar-collapsed 类')
    check(collapsedSidebarHtml.includes('dm-sidebar-rail-compose') && collapsedSidebarHtml.includes('dm-sidebar-rail-badge') && collapsedSidebarHtml.includes('>7<'), '[真实渲染] 收起态应显示圆形写信按钮与收件箱未读角标')
    check(collapsedSidebarHtml.includes('dm-sidebar-rail-divider') && collapsedSidebarHtml.includes('t:mail.sidebarExpand'), '[真实渲染] 收起态应包含分组分隔线与展开按钮')
    {
      // 解析非 @media 桌面端 .dm-sidebar 规则块，避免脆弱的整行子串否定匹配
      const desktopCssLines = source.split('\n').filter((line) => !line.includes('@media'))
      const desktopSidebarBlocks = []
      for (const line of desktopCssLines) {
        const re = /(?<![\w-])\.dm-sidebar\s*\{([^}]*)\}/g
        for (const match of line.matchAll(re)) desktopSidebarBlocks.push(match[1])
      }
      check(desktopSidebarBlocks.length >= 1, '[样式回归] 应能定位到桌面端 .dm-sidebar CSS 声明块')
      check(
        desktopSidebarBlocks.every((block) => {
          const zMatch = /z-index\s*:\s*(-?\d+)/i.exec(block)
          return !zMatch || Number(zMatch[1]) < 15
        }),
        `[样式回归] 桌面端 .dm-sidebar 不应设置 >=15 的 z-index（会遮挡 DSH .leadingSeat），实际: ${desktopSidebarBlocks.join(' | ')}`,
      )
      const darwinSidebarRule = /html\[data-platform="darwin"\]\s*\.dm-sidebar\s*\{([^}]*)\}/.exec(source)
      const darwinCollapsedTopbarRule =
        /html\[data-platform="darwin"\]\s*\.dm-sidebar\.dm-sidebar-collapsed\s*\+\s*div\s*>\s*\.dm-topbar\s*\{([^}]*)\}/.exec(source)
      check(
        Boolean(darwinSidebarRule && darwinSidebarRule[1].includes('--dsh-frame-top-clearance')) &&
          Boolean(darwinCollapsedTopbarRule && darwinCollapsedTopbarRule[1].includes('--dsh-frame-leading-clearance')),
        '[样式回归] macOS 侧栏与收起态顶栏应按 --dsh-frame-top-clearance / --dsh-frame-leading-clearance 让位',
      )
    }

    // 动态邮箱文件夹分类、嵌套树构造与侧栏可折叠「其它文件夹」渲染
    {
      const sampleRawFolders = [
        { name: 'INBOX', delimiter: '/', flags: [] },
        { name: '发件箱', delimiter: '/', flags: ['\\Sent'] },
        { name: 'Drafts', delimiter: '/', flags: ['\\Drafts'] },
        { name: 'Deleted Messages', delimiter: '/', flags: ['\\Trash'] },
        { name: 'Spam', delimiter: '/', flags: ['\\Junk'] },
        { name: '[Gmail]', delimiter: '/', flags: ['\\Noselect'] },
        { name: '[Gmail]/All Mail', delimiter: '/', flags: ['\\All'] },
        { name: '[Gmail]/Starred', delimiter: '/', flags: ['\\Flagged'] },
        { name: '所有邮件', delimiter: '/', flags: [] },
        { name: 'EmptyContainer', delimiter: '/', flags: ['\\Noselect'] },
        { name: 'Archive', delimiter: '/', flags: ['\\Archive'] },
        { name: '客户/华东', delimiter: '/', flags: [] },
        { name: '客户/华南', delimiter: '/', flags: [] },
      ]
      const classified = views.classifyMailboxFolders(sampleRawFolders)
      check(
        classified.system.sent === '发件箱' && classified.system.junk === 'Spam',
        `[动态文件夹] classifyMailboxFolders 应按 SPECIAL-USE 识别系统目录，实际 ${JSON.stringify(classified.system)}`,
      )
      const customNames = classified.customFolders.map((f) => f.name)
      check(
        !customNames.includes('[Gmail]') &&
          !customNames.includes('EmptyContainer') &&
          !customNames.includes('[Gmail]/All Mail') &&
          !customNames.includes('所有邮件') &&
          !customNames.includes('发件箱') &&
          customNames.includes('Archive') &&
          customNames.includes('客户/华东'),
        `[动态文件夹] 应过滤 \\Noselect、\\All 与 5 大系统目录并保留自定义文件夹，实际 ${JSON.stringify(customNames)}`,
      )
      const tree = views.buildMailboxFolderTree(classified.customFolders)
      const gmailNode = tree.find((n) => n.label === '[Gmail]')
      const clientNode = tree.find((n) => n.label === '客户')
      const archiveNode = tree.find((n) => n.label === 'Archive')
      check(
        Boolean(gmailNode) && !gmailNode.selectable && gmailNode.children.length === 1 && gmailNode.children[0].label === 'Starred' && gmailNode.children[0].icon === 'sparkles',
        '[动态文件夹] buildMailboxFolderTree 应保留含子节点的 \\Noselect 父目录并为 \\Flagged 选配图标',
      )
      check(
        !tree.some((n) => n.label === 'EmptyContainer'),
        '[动态文件夹] buildMailboxFolderTree 应裁剪无子节点的 \\Noselect 空容器',
      )
      check(
        Boolean(clientNode) && clientNode.children.length === 2 && Boolean(archiveNode) && archiveNode.icon === 'archive',
        '[动态文件夹] 应按 delimiter 构造多级树并为 \\Archive 选配归档图标',
      )

      const dynamicStatus = {
        ...statusPayload,
        accounts: twoAccounts,
        foldersByAccount: {
          a1: sampleRawFolders,
          a2: [
            { name: 'INBOX', delimiter: '/', flags: [] },
            { name: '财务报销', delimiter: '/', flags: [] },
          ],
        },
        counters: {
          ...statusPayload.counters,
          unread: 5,
          unreadByFolder: {
            a1: { '客户/华东': 4 },
            a2: { 财务报销: 2 },
          },
        },
      }
      const expandedOtherFoldersHtml = renderToStaticMarkup(
        h(views.LeftSidebar, {
          t,
          status: dynamicStatus,
          tab: 'customFolder',
          activeCustomFolder: { accountId: 'a1', folderName: '客户/华东', label: '华东', icon: 'folder' },
          onRefreshFolders: () => {},
        }),
      )
      check(
        expandedOtherFoldersHtml.includes('data-mail-other-folders="true"') &&
          expandedOtherFoldersHtml.includes('t:mail.navGroupOtherFolders') &&
          expandedOtherFoldersHtml.includes('t:mail.refreshFolders'),
        '[真实渲染] 侧栏应渲染可折叠「其它文件夹」分组与刷新按钮',
      )
      check(
        expandedOtherFoldersHtml.includes('data-custom-folder="客户/华东"') &&
          expandedOtherFoldersHtml.includes('Archive') &&
          expandedOtherFoldersHtml.includes('财务报销') &&
          !expandedOtherFoldersHtml.includes('All Mail') &&
          expandedOtherFoldersHtml.includes('>4<') &&
          expandedOtherFoldersHtml.includes('>2<'),
        '[真实渲染] 「其它文件夹」应列出各账户自定义文件夹树与未读角标并隐藏 All Mail',
      )

      const collapsedOtherFoldersHtml = renderToStaticMarkup(
        h(views.LeftSidebar, {
          t,
          status: dynamicStatus,
          tab: 'customFolder',
          collapsed: true,
          onToggleCollapse: () => {},
        }),
      )
      check(
        collapsedOtherFoldersHtml.includes('data-mail-other-folders-rail="true"') && collapsedOtherFoldersHtml.includes('>6<'),
        '[真实渲染] 收起精简侧栏应显示「其它文件夹」汇总图标与总未读角标（4+2=6）',
      )

      const customTopBarHtml = renderToStaticMarkup(
        h(views.TopBar, {
          t,
          status: dynamicStatus,
          tab: 'customFolder',
          activeCustomFolder: { accountId: 'a1', folderName: '客户/华东', label: '华东', icon: 'folder' },
        }),
      )
      check(customTopBarHtml.includes('华东'), '[真实渲染] TopBar 应展示当前选中的自定义文件夹名称')

      const customFolderViewHtml = renderToStaticMarkup(
        h(views.MailFolderView, {
          t,
          status: dynamicStatus,
          storageKey: 'customFolder',
          exactFolder: '客户/华东',
          fixedAccountId: 'a1',
          titleKey: 'navGroupOtherFolders',
          emptyHintKey: 'customFolderEmptyHint',
          composeMode: 'reply',
          agentChat: true,
        }),
      )
      check(customFolderViewHtml.includes('客户/华东'), '[真实渲染] MailFolderView 应支持 exactFolder 直接渲染自定义文件夹标题')
    }

    // ApprovalsRail 受控抽屉：关闭时不占阅读宽度，展开时不带硬编码十六进制色值
    const closedRail = renderToStaticMarkup(h(views.ApprovalsRail, { t, status: statusPayload, open: false, onClose: () => {} }))
    check(closedRail === '', '[真实渲染] 审批抽屉关闭时不应占据布局宽度')
    check(!historyMarkup.includes('#3fb950') && !historyMarkup.includes('#f85149'), '[DSH 样式] 审批状态徽章不得硬编码十六进制色值')

    // 头像圆标与相对时间
    const avatarHtml = renderToStaticMarkup(h(views.AvatarBadge, { label: 'Alice Chen <alice@example.com>' }))
    check(avatarHtml.includes('>AC<') && avatarHtml.includes('dm-avatar'), '[真实渲染] AvatarBadge 应提取双字母首字')
    check(views.formatRelativeDate(new Date().toISOString(), t).includes(':'), '[时间] 当日邮件应格式化为 HH:mm')

    // i18n 完整性与侧栏分组 key 校验（防止出现 draftsMail/Summarize 等漏译或拼写回归）
    const zhKeys = Object.keys(views.messages.zh || {})
    const enKeys = Object.keys(views.messages.en || {})
    const missingInZh = enKeys.filter((k) => !Object.hasOwn(views.messages.zh, k))
    const missingInEn = zhKeys.filter((k) => !Object.hasOwn(views.messages.en, k))
    check(missingInZh.length === 0, `[i18n] messages.zh 缺少 key: ${missingInZh.join(', ')}`)
    check(missingInEn.length === 0, `[i18n] messages.en 缺少 key: ${missingInEn.join(', ')}`)
    for (const group of views.NAV_GROUPS || []) {
      check(Object.hasOwn(views.messages.zh, group.titleKey), `[i18n] NAV_GROUPS 分组标题缺少中文 key: ${group.titleKey}`)
      for (const item of group.items || []) {
        check(Object.hasOwn(views.messages.zh, item.key), `[i18n] NAV_GROUPS 导航项缺少中文 key: ${item.key}`)
        check(Object.hasOwn(views.messages.en, item.key), `[i18n] NAV_GROUPS 导航项缺少英文 key: ${item.key}`)
      }
    }

    // 待跟进计数：todos.pending 与 attachments.pending 按 messageId 去重
    check(
      views.countPendingTodoItems({
        todos: { pending: [{ messageId: 'm1' }] },
        attachments: { pending: [{ id: 'a1', messageId: 'm1' }, { id: 'a2', messageId: 'm2' }] },
        counters: { pendingAi: 0 },
      }) === 2,
      '[待跟进计数] 应合并去重邮件待办与附件待办',
    )

    // ---- 日历与 CalDAV 全套 UI 静态渲染 & 纯函数校验 -------------------------
    {
      // 1) zh / en 字典键严格对称
      const zhKeys = Object.keys(views.messages.zh || {}).sort()
      const enKeys = Object.keys(views.messages.en || {}).sort()
      const missingInEn = zhKeys.filter((k) => !Object.hasOwn(views.messages.en, k))
      const missingInZh = enKeys.filter((k) => !Object.hasOwn(views.messages.zh, k))
      check(
        missingInEn.length === 0 && missingInZh.length === 0,
        `[i18n 严格对称] zh/en 字典键必须完全一致，缺 en=${JSON.stringify(missingInEn)} 缺 zh=${JSON.stringify(missingInZh)}`,
      )

      // 2) 纯函数：月网格、RRULE 往返、重叠分栏
      const grid = views.calMonthGridRange(new Date('2026-12-10T00:00:00Z'))
      check(grid && grid.days.length === 42 && grid.days[0].date.getDay() === 1, '[日历工具] 月视图网格应为周一起始的 42 天')
      const builtRrule = views.calBuildRrule({ preset: 'weekdays', endMode: 'count', count: 12 })
      check(builtRrule === 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;COUNT=12', `[日历工具] RRULE 构造异常: ${builtRrule}`)
      const parsedRrule = views.calParseRrule(builtRrule)
      check(
        parsedRrule.preset === 'weekdays' && parsedRrule.endMode === 'count' && parsedRrule.count === 12,
        `[日历工具] RRULE 解析往返异常: ${JSON.stringify(parsedRrule)}`,
      )
      const laidOut = views.calLayoutDayEvents([
        { id: 'e1', startAt: '2026-12-10T09:00:00Z', endAt: '2026-12-10T10:30:00Z' },
        { id: 'e2', startAt: '2026-12-10T09:30:00Z', endAt: '2026-12-10T11:00:00Z' },
        { id: 'e3', startAt: '2026-12-10T14:00:00Z', endAt: '2026-12-10T15:00:00Z' },
      ])
      check(
        laidOut.length === 3 && laidOut[0].colCount === 2 && laidOut[1].colCount === 2 && laidOut[2].colCount === 1,
        `[日历工具] 重叠日程应分 2 栏、非重叠保持 1 栏，实际 ${JSON.stringify(laidOut)}`,
      )

      const calStatus = {
        ...statusPayload,
        accounts: [{ id: 'acc_1', address: 'me@example.com' }],
        calendar: {
          pendingInvites: 3,
          config: { caldavSyncIntervalMs: 300000, remindersEnabled: true, desktopNotifications: false },
          presets: [
            { id: 'aliyun', name: '阿里邮箱', caldavUrl: 'https://caldav.mxhichina.com/', hint: '授权码' },
            { id: 'qq', name: 'QQ 邮箱', caldavUrl: 'https://dav.qq.com/', hint: '授权码' },
          ],
          sources: [
            { id: 'local_default', name: '本地日历', kind: 'local', color: '#3b82f6', enabled: true, readOnly: false },
            { id: 'src_dav', name: '公司日历', kind: 'caldav', color: '#10b981', enabled: true, readOnly: false, lastSyncAt: '2026-12-10T08:00:00Z' },
          ],
        },
      }
      const todayDate = new Date()
      const todayY = todayDate.getFullYear()
      const todayM = String(todayDate.getMonth() + 1).padStart(2, '0')
      const todayD = String(todayDate.getDate()).padStart(2, '0')
      const sampleEvents = [
        {
          id: 'ev_1',
          sourceId: 'local_default',
          title: 'Q4 架构评审',
          startAt: `${todayY}-${todayM}-${todayD}T02:00:00Z`,
          endAt: `${todayY}-${todayM}-${todayD}T03:00:00Z`,
          color: '#f59e0b',
          location: '3F 会议室',
          meetingUrl: 'https://meeting.example.com/123',
          attendees: [{ email: 'alice@example.com', name: 'Alice', status: 'accepted' }],
          sourceMessageId: 'msg_1',
          rrule: 'FREQ=WEEKLY;COUNT=5',
          hasConflict: true,
          syncState: 'conflict',
        },
        {
          id: 'ev_2',
          sourceId: 'src_dav',
          title: '全天发布会',
          startAt: `${todayY}-${todayM}-${todayD}T00:00:00Z`,
          endAt: `${todayY}-${todayM}-${todayD}T23:59:59Z`,
          allDay: true,
        },
      ]

      // 3) 左侧栏（展开 + 折叠）渲染日历入口与 pendingInvites 角标
      const sidebarExpCal = renderToStaticMarkup(h(views.LeftSidebar, { t, status: calStatus, tab: 'calendar', collapsed: false }))
      check(sidebarExpCal.includes('t:mail.calendar') && sidebarExpCal.includes('>3<'), '[日历侧栏] 展开侧栏应显示日历入口与待处理邀请角标 3')
      const sidebarColCal = renderToStaticMarkup(h(views.LeftSidebar, { t, status: calStatus, tab: 'calendar', collapsed: true }))
      check(sidebarColCal.includes('aria-label="t:mail.calendar"') && sidebarColCal.includes('>3<'), '[日历侧栏] 折叠侧栏应显示日历图标与角标 3')

      // 4) CalendarView 四视图（月/周/日/日程列表）+ 右侧 AI 协作区 + 双层颜色与调色盘入口
      for (const mode of ['month', 'week', 'day', 'agenda']) {
        const html = renderToStaticMarkup(
          h(views.CalendarView, { t, status: calStatus, initialView: mode, initialEvents: sampleEvents }),
        )
        check(html.includes(`data-cal-view="${mode}"`), `[日历视图] 应正常渲染 ${mode} 视图`)
        check(html.includes('data-cal-toolbar="true"') && html.includes('t:mail.calNewEvent'), `[日历视图] ${mode} 视图应包含工具栏与新建按钮`)
        check(html.includes('t:mail.calImportIcs') && html.includes('t:mail.calExportIcs') && html.includes('t:mail.calSync'), `[日历视图] ${mode} 视图应包含导入/导出/同步按钮`)
        check(
          html.includes('data-cal-source-color-btn="local_default"') &&
            html.includes('data-cal-source-color-btn="src_dav"'),
          `[日历视图] ${mode} 视图筛选条应为每个日历渲染调色盘色块按钮`,
        )
        check(
          html.includes('--dm-cal-bg:#3b82f6') &&
            html.includes('--dm-ev-accent:#f59e0b') &&
            html.includes('--dm-cal-bg:#10b981') &&
            html.includes('--dm-ev-accent:#10b981'),
          `[日历视图] ${mode} 视图应将日历底色(--dm-cal-bg)与日程强调竖条(--dm-ev-accent)分离渲染`,
        )
      }

      // 4b) CalendarColorPickerPopover 调色盘浮层与色值工具函数
      check(
        views.calNormalizeHexColor('#F0A', '') === '#ff00aa' &&
          views.calNormalizeHexColor('invalid', '#3b82f6') === '#3b82f6' &&
          views.calPickDistinctSourceColor(calStatus.calendar.sources) === '#ec4899',
        '[日历调色工具] 应正确归一化色值并跳过已用颜色分配区分色',
      )
      const colorPopHtml = renderToStaticMarkup(
        h(views.CalendarColorPickerPopover, {
          t,
          title: '公司日历',
          color: '#10b981',
          anchorRect: { left: 120, bottom: 100 },
          onSelect: () => {},
          onClose: () => {},
        }),
      )
      check(
        colorPopHtml.includes('data-cal-color-popover="true"') &&
          colorPopHtml.includes('data-cal-color-wheel="true"') &&
          colorPopHtml.includes('data-cal-color-hex="true"') &&
          colorPopHtml.includes('data-cal-color-apply="true"') &&
          colorPopHtml.includes('data-cal-color-preview="true"') &&
          colorPopHtml.includes('data-cal-swatch="#ec4899"'),
        '[日历调色盘] 应渲染预设色板、自定义选色器、Hex 输入、应用按钮与实时预览条',
      )

      // 5) CalendarEventEditorModal（新建与重复日程编辑）
      const editorHtml = renderToStaticMarkup(
        h(views.CalendarEventEditorModal, { t, status: calStatus, initial: sampleEvents[0], accountId: 'acc_1' }),
      )
      check(
        editorHtml.includes('data-cal-editor-modal="true"') &&
          editorHtml.includes('Q4 架构评审') &&
          editorHtml.includes('t:mail.calDeleteOccurrence') &&
          editorHtml.includes('t:mail.calDeleteSeries') &&
          editorHtml.includes('t:mail.calSendInviteCheck') &&
          editorHtml.includes('data-cal-accent-default="true"') &&
          editorHtml.includes('data-cal-accent-custom="true"') &&
          editorHtml.includes('data-cal-editor-color-preview="true"') &&
          editorHtml.includes('--dm-cal-bg:#3b82f6') &&
          editorHtml.includes('--dm-ev-accent:#f59e0b'),
        '[日历编辑弹窗] 应渲染标题、重复删除选项、发送会议邀请勾选框及强调竖条实时预览',
      )

      // 6) CalendarEventDetailCard（详情、会议链接、来源邮件、412 冲突解决）
      const detailCalHtml = renderToStaticMarkup(
        h(
          views.MailActionsContext.Provider,
          { value: { openSourceMessage: () => {} } },
          h(views.CalendarEventDetailCard, {
            t,
            event: sampleEvents[0],
            sourceMessage: { id: 'msg_1', subject: '评审议程邮件' },
            sourcesById: { local_default: calStatus.calendar.sources[0] },
            onEdit: () => {},
            onDelete: () => {},
          }),
        ),
      )
      check(
        detailCalHtml.includes('data-cal-detail-card="true"') &&
          detailCalHtml.includes('t:mail.calJoinMeeting') &&
          detailCalHtml.includes('t:mail.calOpenSourceEmail') &&
          detailCalHtml.includes('data-cal-sync-conflict="true"') &&
          detailCalHtml.includes('t:mail.calKeepLocal') &&
          detailCalHtml.includes('t:mail.calKeepRemote') &&
          detailCalHtml.includes('data-cal-detail-accent="#f59e0b"') &&
          detailCalHtml.includes('data-cal-detail-source-color="#3b82f6"'),
        '[日历详情卡] 应渲染加入会议、查看来源邮件、412 冲突解决及强调竖条/日历底色标记',
      )

      // 7) MessageDetail「转为日程」按钮 + MeetingInviteCard
      const msgDetailCal = renderToStaticMarkup(
        h(views.MessageDetail, {
          t,
          message: { id: 'msg_1', subject: '项目启动会', fromAddr: 'pm@example.com', date: '2026-12-10', text: '周四下午两点开会' },
        }),
      )
      check(
        msgDetailCal.includes('data-mail-to-calendar="true"') && msgDetailCal.includes('t:mail.calConvertFromEmail'),
        '[邮件详情] 应渲染「转为日程」快捷按钮',
      )
      const inviteHtml = renderToStaticMarkup(
        h(
          views.MailActionsContext.Provider,
          { value: { openCalendarEvent: () => {} } },
          h(views.MeetingInviteCard, {
            t,
            message: { id: 'msg_1' },
            initialInvites: [
              {
                id: 'inv_1',
                uid: 'u1@example.com',
                method: 'REQUEST',
                title: '客户对齐会',
                startAt: '2026-12-11T06:00:00Z',
                endAt: '2026-12-11T07:00:00Z',
                location: '腾讯会议',
                meetingUrl: 'https://meeting.tencent.com/dm/abc',
                organizerEmail: 'boss@example.com',
                attendees: [{ email: 'me@example.com' }],
                linkedEventId: 'ev_1',
              },
            ],
          }),
        ),
      )
      check(
        inviteHtml.includes('data-mail-invite-card="true"') &&
          inviteHtml.includes('客户对齐会') &&
          inviteHtml.includes('t:mail.calInviteAccept') &&
          inviteHtml.includes('t:mail.calInviteTentative') &&
          inviteHtml.includes('t:mail.calInviteDecline') &&
          inviteHtml.includes('t:mail.calInviteViewInCal'),
        '[会议邀请卡] 应渲染接受/暂定/拒绝与在日历中查看按钮',
      )

      // 8) 设置页「日历与同步」分类（含四源日历导入向导与全远端源同步按钮）
      const settingsCalHtml = renderToStaticMarkup(
        h(views.SettingsView, { t, status: calStatus, initialCategory: 'calendar' }),
      )
      check(
        settingsCalHtml.includes('t:mail.settingsCatCalendar') &&
          settingsCalHtml.includes('data-cal-settings-prefs="true"') &&
          settingsCalHtml.includes('data-cal-settings-sources="true"') &&
          settingsCalHtml.includes('data-cal-source-color-btn="local_default"') &&
          settingsCalHtml.includes('data-cal-source-color-btn="src_dav"') &&
          settingsCalHtml.includes('data-cal-add-tabs="true"') &&
          settingsCalHtml.includes('data-cal-add-tab="google"') &&
          settingsCalHtml.includes('data-cal-add-tab="graph"') &&
          settingsCalHtml.includes('data-cal-add-tab="ics_url"') &&
          settingsCalHtml.includes('阿里邮箱') &&
          settingsCalHtml.includes('QQ 邮箱') &&
          settingsCalHtml.includes('t:mail.calSettingsReuseAccount'),
        '[日历设置] 应渲染提醒偏好、日历源列表（含调色盘入口）、四源添加页签与 CalDAV 预设',
      )

      // 8b) Google / Exchange / .ics 三种新日历源设置页签与徽标、只读日程详情保护
      const multiCalStatus = {
        ...calStatus,
        accounts: [
          { id: 'acc_g', address: 'alice@gmail.com', provider: 'gmail', authType: 'oauth2', protocol: 'imap' },
          { id: 'acc_m', address: 'bob@contoso.com', provider: 'microsoft', authType: 'oauth2', protocol: 'graph' },
        ],
        calendar: {
          ...calStatus.calendar,
          sources: [
            ...calStatus.calendar.sources,
            { id: 'src_g', name: 'Alice Gmail', kind: 'google', color: '#4285f4', enabled: true, readOnly: false },
            { id: 'src_ms', name: 'Exchange 日历', kind: 'graph', color: '#0078d4', enabled: true, readOnly: false },
            { id: 'src_ics', name: '节假日订阅', kind: 'ics_url', color: '#ec4899', enabled: true, readOnly: true },
          ],
        },
      }
      const googleTabHtml = renderToStaticMarkup(
        h(views.CalendarSettingsSection, { t, status: multiCalStatus, initialAddKind: 'google' }),
      )
      check(
        googleTabHtml.includes('data-cal-add-panel="google"') &&
          googleTabHtml.includes('alice@gmail.com') &&
          googleTabHtml.includes('t:mail.calSettingsDiscoverGoogle') &&
          googleTabHtml.includes('data-cal-source-kind-badge="google"') &&
          googleTabHtml.includes('data-cal-source-kind-badge="graph"') &&
          googleTabHtml.includes('data-cal-source-kind-badge="ics_url"') &&
          googleTabHtml.includes('data-cal-sync-source="src_g"') &&
          googleTabHtml.includes('data-cal-sync-source="src_ms"') &&
          googleTabHtml.includes('data-cal-sync-source="src_ics"'),
        '[日历设置] Google 页签应展示已授权 Gmail 账户，且所有远端日历源均显示正确徽标与同步按钮',
      )
      const googleEmptyHtml = renderToStaticMarkup(
        h(views.CalendarSettingsSection, { t, status: calStatus, initialAddKind: 'google' }),
      )
      check(
        googleEmptyHtml.includes('t:mail.calSettingsNoGoogleOAuth') &&
          googleEmptyHtml.includes('t:mail.calSettingsSwitchToIcs'),
        '[日历设置] 未绑定 Google OAuth 账户时应引导切换至 .ics 订阅链接',
      )
      const graphTabHtml = renderToStaticMarkup(
        h(views.CalendarSettingsSection, { t, status: multiCalStatus, initialAddKind: 'graph' }),
      )
      check(
        graphTabHtml.includes('data-cal-add-panel="graph"') &&
          graphTabHtml.includes('bob@contoso.com') &&
          graphTabHtml.includes('t:mail.calSettingsDiscoverGraph'),
        '[日历设置] Microsoft 365 / Exchange 页签应展示已授权 Graph 账户与发现按钮',
      )
      const icsTabHtml = renderToStaticMarkup(
        h(views.CalendarSettingsSection, { t, status: multiCalStatus, initialAddKind: 'ics_url' }),
      )
      check(
        icsTabHtml.includes('data-cal-add-panel="ics_url"') &&
          icsTabHtml.includes('t:mail.calSettingsProbeIcs') &&
          icsTabHtml.includes('t:mail.calSettingsSubscribeDirect'),
        '[日历设置] .ics 订阅页签应展示测试预览与直接订阅按钮',
      )
      const roDetailHtml = renderToStaticMarkup(
        h(
          views.MailActionsContext.Provider,
          { value: { openSourceMessage: () => {} } },
          h(views.CalendarEventDetailCard, {
            t,
            event: { ...sampleEvents[1], sourceId: 'src_ics' },
            sourcesById: { src_ics: multiCalStatus.calendar.sources[4] },
            onEdit: () => {},
            onDelete: () => {},
          }),
        ),
      )
      check(
        roDetailHtml.includes('data-cal-detail-readonly="true"') &&
          roDetailHtml.includes('t:mail.calExportEvent') &&
          !roDetailHtml.includes('t:mail.calEditEvent') &&
          !roDetailHtml.includes('t:mail.calDeleteEvent'),
        '[日历详情卡] 只读日历日程应显示只读徽标并隐藏编辑与删除按钮',
      )

      // 9) CalendarReminderToast 浮窗
      const reminderHtml = renderToStaticMarkup(
        h(views.CalendarReminderToast, {
          t,
          reminders: [
            {
              eventId: 'ev_1',
              title: '产品周会',
              startAt: '2026-12-10T02:00:00Z',
              endAt: '2026-12-10T03:00:00Z',
              location: 'Zoom',
              meetingUrl: 'https://zoom.us/j/123',
              minutesUntilStart: 10,
            },
          ],
          onSnooze: () => {},
          onView: () => {},
          onDismiss: () => {},
        }),
      )
      check(
        reminderHtml.includes('data-cal-reminder-stack="true"') &&
          reminderHtml.includes('产品周会') &&
          reminderHtml.includes('t:mail.calReminderSnooze5') &&
          reminderHtml.includes('t:mail.calJoinMeeting'),
        '[日程提醒浮窗] 应渲染会议标题、稍后 5 分钟与加入会议按钮',
      )
    }
}
