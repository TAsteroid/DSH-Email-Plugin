import {
  check,
  renderToStaticMarkup,
  statusPayload,
  t,
} from './shared.mjs'

export async function checkCoreViews({ views, h }) {
    const loading = renderToStaticMarkup(h(views.MailPanel, { t }))
    check(loading.includes('t:mail.loading'), '[真实渲染] 面板首屏应为加载态')
    check(loading.includes('t:mail.title'), '[真实渲染] 面板应包含标题')

    const emptySidebar = renderToStaticMarkup(h(views.LeftSidebar, { t, status: statusPayload, tab: 'inbox' }))
    check(emptySidebar.includes('t:mail.noAccount'), '[真实渲染] 统一左侧栏无账户时应显示空账户态')
    check(emptySidebar.includes('t:mail.composeNew'), '[真实渲染] 统一左侧栏应有「撰写新邮件」主按钮')
    check(
      !emptySidebar.includes('t:mail.navGroupAi') &&
        !emptySidebar.includes('t:mail.todo') &&
        emptySidebar.includes('t:mail.navGroupMail') &&
        emptySidebar.includes('t:mail.navGroupTools') &&
        emptySidebar.includes('t:mail.knowledge'),
      '[真实渲染] 统一左侧栏应移除 AI 协作与待跟进，并保留邮箱文件夹与工作区（含知识库）',
    )

    const emptyInbox = renderToStaticMarkup(h(views.InboxView, { t, status: statusPayload }))
    check(emptyInbox.includes('t:mail.noMessages'), '[真实渲染] 空收件箱文案缺失')
    check(emptyInbox.includes('t:mail.aiPanel'), '[真实渲染] 右侧 AI 分析卡片缺失')

    const sidebarWithAccount = renderToStaticMarkup(
      h(views.LeftSidebar, {
        t,
        status: { ...statusPayload, accounts: [{ id: 'a1', address: 'me@example.com' }] },
        tab: 'inbox',
      }),
    )
    check(sidebarWithAccount.includes('me@example.com'), '[真实渲染] 有账户时左侧栏应显示账户地址')
    check(!sidebarWithAccount.includes('t:mail.noAccount'), '[真实渲染] 有账户时不应再显示空账户态')

    const settingsGeneral = renderToStaticMarkup(h(views.SettingsView, { t, status: statusPayload, initialCategory: 'general' }))
    check(settingsGeneral.includes('data-settings-layout="true"'), '[真实渲染] 设置页应使用左右两栏布局')
    for (const catKey of ['settingsCatGeneral', 'settingsCatAccounts', 'settingsCatAi', 'settingsCatStorage', 'settingsCatStatus']) {
      check(settingsGeneral.includes(`t:mail.${catKey}`), `[真实渲染] 设置页左侧导航缺少分类 ${catKey}`)
    }
    check(settingsGeneral.includes('t:mail.settingsSyncInterval'), '[真实渲染] 通用分类应显示自动同步间隔')
    check(/value="5"/.test(settingsGeneral), '[真实渲染] 同步间隔应回显 5 分钟')
    check(settingsGeneral.includes('t:mail.settingsSyncIntervalHint'), '[真实渲染] 同步间隔应有 0=关闭 的说明')

    const settingsStatus = renderToStaticMarkup(h(views.SettingsView, { t, status: statusPayload, initialCategory: 'status' }))
    check(settingsStatus.includes('C:\\data\\mail.db'), '[真实渲染] 系统状态分类应回显 Core 数据库路径')
    check(settingsStatus.includes('t:mail.settingsCredsValue'), '[真实渲染] 系统状态分类应说明凭据存储')
    check(settingsStatus.includes('data-settings-bento="true"'), '[真实渲染] 系统状态分类应渲染 4 格 Bento 运行状态卡')

    const macStatusPayload = {
      ...statusPayload,
      core: {
        ...statusPayload.core,
        python: '/Users/alice/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3',
        dbPath: '/Users/alice/.dsh/dsh-mail/data/mail.db',
        dataDir: '/Users/alice/.dsh/dsh-mail/data',
        platform: 'darwin',
        credentialStore: 'macos-keychain',
      },
    }
    const macSettingsStatus = renderToStaticMarkup(h(views.SettingsView, { t, status: macStatusPayload, initialCategory: 'status' }))
    check(macSettingsStatus.includes('t:mail.settingsCredsValueMac'), '[真实渲染·macOS] 系统状态分类应显示 macOS 钥匙串凭据存储文案')
    const macSettingsAccounts = renderToStaticMarkup(h(views.SettingsView, { t, status: macStatusPayload, initialCategory: 'accounts' }))
    check(macSettingsAccounts.includes('t:mail.passwordHintMac'), '[真实渲染·macOS] 添加账户表单应显示 macOS 钥匙串密码提示文案')
    const macGmailOAuthForm = renderToStaticMarkup(
      h(views.AccountForm, { t, initialPreset: 'gmail', initialGmailAuthMode: 'oauth2', credentialStore: 'macos-keychain' }),
    )
    check(macGmailOAuthForm.includes('t:mail.accountOAuthGoogleGuideMac'), '[真实渲染·macOS] Gmail OAuth 引导应显示 macOS 钥匙串文案')

    const settingsStorage = renderToStaticMarkup(h(views.SettingsView, { t, status: statusPayload, initialCategory: 'storage' }))
    check(settingsStorage.includes('t:mail.backupTitle'), '[真实渲染] 数据与存储分类应有备份区')
    check(settingsStorage.includes('t:mail.backupNow'), '[真实渲染] 数据与存储分类应有立即备份按钮')

    const settingsAccountsEmpty = renderToStaticMarkup(h(views.SettingsView, { t, status: statusPayload, initialCategory: 'accounts' }))
    check(settingsAccountsEmpty.includes('t:mail.accountAdd'), '[真实渲染] 无账户时账户分类应默认展开添加账户表单')
    check(settingsAccountsEmpty.includes('t:mail.passwordHint'), '[真实渲染] 设置页应说明密码如何保存')
    check(settingsAccountsEmpty.includes('type="password"'), '[真实渲染] 密码输入框应为 password 类型')
    check(settingsAccountsEmpty.includes('t:mail.accountsEmpty'), '[真实渲染] 无账户时应显示空态')
    check(settingsAccountsEmpty.includes('t:mail.protocolLabel'), '[真实渲染] 应有收信协议选择')
    check(settingsAccountsEmpty.includes('t:mail.protocolImap'), '[真实渲染] 协议应有 IMAP 选项')
    check(settingsAccountsEmpty.includes('t:mail.protocolPop3'), '[真实渲染] 协议应有 POP3 选项')
    check(settingsAccountsEmpty.includes('t:mail.smtpSection'), '[真实渲染] 应有 SMTP 发信分组')
    check(settingsAccountsEmpty.includes('t:mail.smtpHost'), '[真实渲染] 应有 SMTP 服务器输入')
    check(settingsAccountsEmpty.includes('t:mail.usernameHint'), '[真实渲染] 应说明用户名默认等于邮箱地址')
    check(settingsAccountsEmpty.includes('t:mail.smtpSecurity'), '[真实渲染] 应有 SMTP 加密选择')

    const withAccountSettings = renderToStaticMarkup(
      h(views.SettingsView, {
        t,
        initialCategory: 'accounts',
        status: {
          ...statusPayload,
          accounts: [{ id: 'a1', address: 'me@example.com', imapHost: 'imap.example.com', imapPort: 993, imapSecurity: 'ssl', hasCredential: true }],
        },
      }),
    )
    check(withAccountSettings.includes('me@example.com'), '[真实渲染] 账户分类应列出已配置账户')
    check(withAccountSettings.includes('t:mail.accountTest'), '[真实渲染] 账户行应有测试连接按钮')
    check(withAccountSettings.includes('t:mail.settingsAddAccountToggle'), '[真实渲染] 已有账户时应折叠新增表单并显示展开按钮')

    const pane = renderToStaticMarkup(h(views.EmptyPane, { title: 'X', hint: 'Y' }))
    check(pane.includes('X') && pane.includes('Y'), '[真实渲染] EmptyPane 应渲染标题与提示')

    const icon = renderToStaticMarkup(h(views.MailIcon, { size: 20 }))
    check(icon.includes('width="20"'), '[真实渲染] 侧栏图标应接收 size')
    check(icon.includes('svg'), '[真实渲染] 侧栏图标应为 svg')

    // 统一左侧栏后，收件箱为列表｜阅读两栏（1 条分隔条）
    const separators = (emptyInbox.match(/role="separator"/g) || []).length
    check(separators === 1, `[真实渲染] 收件箱应有 1 个分隔条（列表｜阅读），实际 ${separators}`)
    if (views.LAYOUT) {
      check(emptyInbox.includes(`width:${views.LAYOUT.LIST_DEFAULT}px`), '[真实渲染] 列表列应使用默认宽度')

      const { clampWidth, LAYOUT } = views
      check(clampWidth('rail', 50, 320, 1200) === LAYOUT.RAIL_MIN, 'rail 过窄时应抬到下限')
      check(clampWidth('rail', 9999, 320, 1200) === LAYOUT.RAIL_MAX, 'rail 过宽时应压到上限')
      check(clampWidth('list', 100, 200, 1200) === LAYOUT.LIST_MIN, 'list 过窄时应抬到下限')
      check(clampWidth('list', 9999, 200, 1200) === LAYOUT.LIST_MAX, 'list 过宽时应压到上限')
      check(clampWidth('rail', 300, 320, 700) === LAYOUT.RAIL_MIN, '容器过窄时 rail 应让位给阅读区')
      check(clampWidth('list', 600, 200, 700) === LAYOUT.LIST_MIN, '容器过窄时 list 应让位给阅读区')
    } else {
      failures.push('client 模块没有导出 LAYOUT 常量')
    }

    // 各页骨架：统一左侧栏后均为两栏（恰好 1 条分隔条）
    const viewCases = [
      ['待跟进', views.TodoView, 't:mail.aiEmptyTitle', 1],
      ['草稿箱', views.DraftsView, 't:mail.draftDetailTitle', 1],
      ['知识库', views.KnowledgeView, 't:mail.kbDocs', 1],
    ]
    for (const [label, View, needle, expectedSplitters] of viewCases) {
      const markup = renderToStaticMarkup(h(View, { t, status: statusPayload }))
      check(markup.includes(needle), `[真实渲染] ${label} 应包含 ${needle}`)
      const splitters = (markup.match(/role="separator"/g) || []).length
      check(splitters === expectedSplitters, `[真实渲染] ${label} 应有 ${expectedSplitters} 条分隔条，实际 ${splitters}`)
    }

    // 审批栏：直接显示审批历史，按钮用于收起/展开
    const railPending = renderToStaticMarkup(h(views.ApprovalsRail, { t, status: statusPayload }))
    check(railPending.includes('t:mail.approvalHistory'), '[真实渲染] 审批栏应显示「审批历史」')
    check(railPending.includes('t:mail.approvalHistoryEmpty'), '[真实渲染] 审批历史空态缺失')
    check(
      railPending.includes('aria-label="t:mail.collapseHistory"') && railPending.includes('aria-expanded="true"'),
      '[真实渲染] 展开状态应有收起按钮',
    )
    check(
      railPending.includes('role="separator"') && railPending.includes('aria-orientation="vertical"'),
      '[真实渲染] 审批栏应可拖动改宽度',
    )

    const railBusy = renderToStaticMarkup(
      h(views.ApprovalsRail, {
        t,
        status: { ...statusPayload, counters: { ...statusPayload.counters, pendingApprovals: 4 } },
      }),
    )
    check(!railBusy.includes('>4<'), '[真实渲染] 审批栏不再显示红色数量气泡')

    const railHistory = renderToStaticMarkup(
      h(views.ApprovalsRail, {
        t,
        status: {
          ...statusPayload,
          approvals: {
            pending: [],
            history: [
              { id: 'apr_h1', subject: '报价回复', to: 'x@b.com', status: 'approved', decidedVia: 'prompt', decidedBy: 'user' },
            ],
          },
        },
      }),
    )
    check(railHistory.includes('t:mail.decidedByUser'), '[真实渲染] 历史应显示批准方式')
    check(!railHistory.includes('t:mail.back'), '[真实渲染] 不再有返回按钮')

    const pageMarkup = renderToStaticMarkup(h(views.MailPanel, { t }))
    check(pageMarkup.includes('dsh-mail-select'), '[真实渲染] 加密方式下拉框应带 dsh-mail-select 类（暗色靠它）')
    check(pageMarkup.includes('color-scheme'), '[真实渲染] 应注入 color-scheme 规则')
    check(pageMarkup.includes('role="separator"') === false, '[真实渲染] 首屏加载态不应有分隔条')

    // 收件箱：邮件列表与正文
    const sampleMessages = [
      { id: 'm1', subject: '合同确认', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z' },
      { id: 'm2', subject: '(no subject)', fromAddr: 'c@d.com', date: '2026-11-03T08:00:00Z' },
    ]
    const listMarkup = renderToStaticMarkup(
      h(views.MessageList, { t, messages: sampleMessages, selectedId: 'm1', onSync: () => {}, syncing: false }),
    )
    check(listMarkup.includes('合同确认'), '[真实渲染] 邮件列表应显示主题')
    check(listMarkup.includes('a@b.com'), '[真实渲染] 邮件列表应显示发件人')
    check(listMarkup.includes('>2<'), '[真实渲染] 邮件列表应显示数量')
    check((listMarkup.match(/aria-pressed="true"/g) || []).length === 1, '[真实渲染] 应只有一封被选中')
    check(listMarkup.includes('t:mail.syncNow'), '[真实渲染] 列表头应有同步按钮占位')

    const emptyListMarkup = renderToStaticMarkup(h(views.MessageList, { t, messages: [], selectedId: null }))
    check(emptyListMarkup.includes('t:mail.noMessages'), '[真实渲染] 空列表应显示空态')

    const detailMarkup = renderToStaticMarkup(
      h(views.MessageDetail, {
        t,
        message: { id: 'm1', subject: '合同确认', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z', text: '正文第一行\n第二行' },
      }),
    )
    check(detailMarkup.includes('合同确认'), '[真实渲染] 正文应显示主题')
    check(detailMarkup.includes('正文第一行'), '[真实渲染] 正文应显示内容')

    const detailWithAgent = renderToStaticMarkup(
      h(views.MessageDetail, {
        t,
        message: { id: 'm1', subject: '合同确认', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z', text: '正文' },
        agentChat: true,
        onAgentSend: () => {},
      }),
    )
    check(detailWithAgent.includes('t:mail.agentChatSend'), '[真实渲染] 邮件详情应有「在会话中讨论」')

    const htmlMessage = { id: 'm1', subject: '主题', fromAddr: 'a@b.com', date: '2026-11-06', text: '这是 HTML 正文', html: '<p>这是 <b>HTML</b> 正文</p>' }
    const htmlDetail = renderToStaticMarkup(h(views.MessageDetail, { t, message: htmlMessage }))
    check(htmlDetail.includes('allow-same-origin'), '[真实渲染] 详情页默认应渲染 HTML iframe')
    check(htmlDetail.includes('#0f1115'), '[真实渲染] HTML 邮件画布应为深色')
    check(!views.sanitizeEmailHtml('<div style=\"background:#fff;color:#000\">x</div>').includes('background'), '[HTML] 应剥掉行内背景色')
    check(htmlDetail.includes('background-color:transparent !important'), '[真实渲染] HTML 邮件应按深色主题强制背景')
    check(htmlDetail.includes('t:mail.bodyViewText'), '[真实渲染] 详情页应提供纯文本切换')
    const plainDetail = renderToStaticMarkup(h(views.MessageDetail, { t, message: { ...htmlMessage, html: '' } }))
    check(!plainDetail.includes('allow-same-origin'), '[真实渲染] 无 HTML 时不应渲染 iframe')

    const fromPlain = views.htmlFromPlainDraft(`回复内容\n\n------------------ 原邮件 ------------------\n原文`, '<p>SIG</p>')
    check(fromPlain.includes('<p>SIG</p>') && fromPlain.includes('<blockquote'), '[HTML] 初始 HTML 应带签名与引用块')
    check(fromPlain.indexOf('<p>SIG</p>') < fromPlain.indexOf('<blockquote'), '[HTML] 签名应在引用之前')
    check(fromPlain.includes('回复内容<br><br><br><p>SIG</p>'), '[HTML] 签名上方应留三行空行')
    check(views.plainFromHtml('<p>你好<br>世界</p>').includes('你好'), '[HTML] 应能从 HTML 提取纯文本')

    const composeRich = renderToStaticMarkup(h(views.ComposeModal, { t, initial: { mode: 'reply', to: 'a@b.com', cc: '', subject: 'Re: x', body: '正文' }, onClose: () => {} }))
    check(composeRich.includes('t:mail.composeInsertSignature'), '[真实渲染] 编辑器应有「插入签名」')
    check(composeRich.includes('t:mail.composeSourceOn'), '[真实渲染] 编辑器应有「HTML 源码」切换')
    check(composeRich.toLowerCase().includes('contenteditable'), '[真实渲染] 编辑器应为富文本可编辑区')
    const noSelectionMarkup = renderToStaticMarkup(h(views.MessageDetail, { t, message: null }))
    check(noSelectionMarkup.includes('t:mail.selectMessage'), '[真实渲染] 未选中时应显示占位')

    // 删除确认弹窗
    const confirmMarkup = renderToStaticMarkup(
      h(views.ConfirmDialog, {
        t,
        title: 't:mail.confirmDeleteTitle',
        body: 't:mail.confirmDeleteToTrash',
        confirmLabel: 't:mail.deleteConfirm',
        onConfirm: () => {},
        onCancel: () => {},
      }),
    )
    check(confirmMarkup.includes('t:mail.deleteConfirm'), '[真实渲染] 确认弹窗应有确认按钮')
    check(confirmMarkup.includes('t:mail.cancel'), '[真实渲染] 确认弹窗应有取消按钮')
    check(confirmMarkup.includes('role="dialog"'), '[真实渲染] 确认弹窗应有 dialog 角色')

    // 回复 / 回复全部 / 转发 / 发送 的预填规则
    const baseMessage = {
      id: 'm1',
      subject: '项目 A',
      fromAddr: 'a@b.com',
      toAddr: 'me@b.com',
      ccAddr: 'c@b.com',
      date: '2026-11-04T09:00:00Z',
      text: '正文内容',
    }
    const replyDraft = views.buildCompose('reply', baseMessage, t)
    check(replyDraft.to === 'a@b.com' && replyDraft.cc === '', '[撰写] 回复应只填发件人')
    check(replyDraft.subject === 'Re: 项目 A', '[撰写] 回复主题应加 Re:')
    check(replyDraft.body.includes('原邮件'), '[撰写] 回复应带原文引用')

    const replyAllDraft = views.buildCompose('replyAll', baseMessage, t)
    check(replyAllDraft.cc.includes('me@b.com') && replyAllDraft.cc.includes('c@b.com'), '[撰写] 回复全部应带上原收件人与抄送')

    const quoteLine = '------------------ 原邮件 ------------------'
    const replyWithSig = views.withSignature(`好的，我确认。\n\n${quoteLine}\n发件人: a@b.com\n原文`, 'Alice Chen\nTel 123')
    const sigAt = replyWithSig.indexOf('Alice Chen')
    const quoteAt = replyWithSig.indexOf(quoteLine)
    check(sigAt >= 0 && quoteAt >= 0 && sigAt < quoteAt, '[签名] 回复时签名应在引用原文之前')
    check(replyWithSig.split('Alice Chen').length - 1 === 1, '[签名] 签名只应出现一次')
    check(views.withSignature('正文', 'Alice Chen').trimEnd().endsWith('Alice Chen'), '[签名] 新邮件签名应在末尾')
    check(views.withSignature(`正文\n\n${quoteLine}\n原文`, 'Alice Chen').includes('Alice Chen'), '[签名] 回复应插入签名')
    const forwardDraft = views.buildCompose('forward', baseMessage, t)
    check(forwardDraft.subject === 'Fwd: 项目 A' && forwardDraft.to === '', '[撰写] 转发应加 Fwd: 且收件人为空')

    const sendDraft = views.buildCompose('send', baseMessage, t)
    check(sendDraft.to === 'me@b.com' && sendDraft.body === '正文内容', '[撰写] 草稿发送应沿用原收件人与正文')

    check(
      views.buildCompose('reply', { ...baseMessage, subject: 'Re: 已有前缀' }, t).subject === 'Re: 已有前缀',
      '[撰写] 已有 Re: 前缀时不应重复添加',
    )

    const composeMarkup = renderToStaticMarkup(h(views.ComposeModal, { t, initial: replyDraft, onClose: () => {} }))
    check(composeMarkup.includes('t:mail.composeTo'), '[真实渲染] 编辑页应有收件人')
    check(composeMarkup.includes('t:mail.composeBody'), '[真实渲染] 编辑页应有正文')
    check(composeMarkup.includes('a@b.com'), '[真实渲染] 编辑页应回显预填收件人')
    check(composeMarkup.includes('t:mail.composeSubmit'), '[真实渲染] 编辑页应有发送按钮')
    check(!composeMarkup.includes('t:mail.composeSendBlocked'), '[真实渲染] 人类编辑页已支持直接发送，不应再显示旧版先审批误导提示')
    check(
      composeMarkup.includes('data-compose-recipients="true"') &&
        composeMarkup.includes('data-recipient-field="to"') &&
        composeMarkup.includes('data-recipient-field="cc"') &&
        composeMarkup.includes('data-recipient-chip="true"'),
      '[真实渲染-收件人芯片] 编辑页应渲染上下全宽收件人/抄送芯片栏',
    )

    // 收件人芯片解析、去重、格式校验与序列化
    check(
      views.isValidEmailAddress('alice@example.com') === true &&
        views.isValidEmailAddress('test@t') === false &&
        views.isValidEmailAddress('not-an-email') === false,
      '[收件人芯片] 邮箱格式校验应拦住缺失顶级域名等非法地址',
    )
    const parsedChips = views.parseRecipientTokens(
      '"Song, Serena" <serena@example.com>, Bob <bob@example.org>; bob@example.org；test@t',
    )
    check(parsedChips.length === 3, `[收件人芯片] 应正确拆出 3 个去重后的芯片（尊重带逗号引号显示名），实际 ${parsedChips.length}`)
    check(
      parsedChips[0].name === 'Song, Serena' &&
        parsedChips[0].email === 'serena@example.com' &&
        parsedChips[0].valid === true &&
        parsedChips[1].label === 'Bob' &&
        parsedChips[1].valid === true &&
        parsedChips[2].raw === 'test@t' &&
        parsedChips[2].valid === false,
      '[收件人芯片] 合法芯片应显示姓名、非法芯片应标 valid=false',
    )
    const formattedHeader = views.formatRecipients(parsedChips.slice(0, 2))
    check(
      formattedHeader === '"Song, Serena" <serena@example.com>, Bob <bob@example.org>',
      `[收件人芯片] 序列化邮件头应保留引号与标准格式，实际 ${formattedHeader}`,
    )

    const invalidChipMarkup = renderToStaticMarkup(
      h(views.ComposeModal, {
        t,
        initial: { mode: 'new', to: 'Wendy Franks <wendy@example.com>, test@t', cc: 'cc@example.com', subject: 'Hi', body: '' },
        onClose: () => {},
      }),
    )
    check(
      invalidChipMarkup.includes('Wendy Franks') &&
        invalidChipMarkup.includes('data-recipient-valid="true"') &&
        invalidChipMarkup.includes('data-recipient-valid="false"') &&
        invalidChipMarkup.includes('t:mail.composeEditRecipient') &&
        invalidChipMarkup.includes('t:mail.composeRemoveRecipient') &&
        invalidChipMarkup.includes('data-contact-picker-trigger="to"') &&
        invalidChipMarkup.includes('data-contact-picker-trigger="cc"'),
      '[真实渲染-收件人芯片] 应展示紧凑显示名芯片、非法地址红标、编辑铅笔、移除按钮及通讯录直选按钮',
    )

    // 联想候选过滤（排除已选收件人 + 按关键字匹配 + 保留通讯录/历史来源标签）
    const filteredSuggestions = views.filterRecipientSuggestions(
      [
        { email: 'wendy@example.com', name: 'Wendy Franks', source: 'contact', groupName: '客户' },
        { email: 'allam@partner.org', name: 'Amr Allam', source: 'history' },
        { email: 'allam@partner.org', name: 'Duplicate', source: 'history' },
        { email: 'other@test.com', name: 'Other Person', source: 'contact' },
      ],
      views.parseRecipientTokens('wendy@example.com'),
      'all',
    )
    check(
      filteredSuggestions.length === 1 &&
        filteredSuggestions[0].email === 'allam@partner.org' &&
        filteredSuggestions[0].source === 'history',
      `[收件人联想] 应排除已选地址并去重匹配关键字，实际 ${JSON.stringify(filteredSuggestions)}`,
    )

    const pickerMarkup = renderToStaticMarkup(
      h(views.ContactPickerModal, {
        t,
        targetLabel: t('composeTo'),
        contacts: [
          { id: 'c1', name: 'Alice', email: 'alice@example.com', company: 'Acme', groupId: 'g1' },
          { id: 'c2', name: 'Blocked User', email: 'spam@bad.org', company: '', groupId: '__blacklist__' },
        ],
        groups: [{ id: 'g1', name: 'VIP' }],
        initialEmails: ['alice@example.com'],
        onApply: () => {},
        onClose: () => {},
      }),
    )
    check(
      pickerMarkup.includes('data-contact-picker="true"') &&
        pickerMarkup.includes('Alice') &&
        pickerMarkup.includes('VIP') &&
        !pickerMarkup.includes('Blocked User'),
      '[真实渲染-通讯录选择器] 应渲染分组筛选与可选联系人，并排除黑名单',
    )

    // 密送与分别发送入口及带初始密送时的展开渲染
    check(
      invalidChipMarkup.includes('data-separate-send-toggle="true"') &&
        invalidChipMarkup.includes('t:mail.composeSeparateSend') &&
        invalidChipMarkup.includes('data-bcc-toggle="true"') &&
        invalidChipMarkup.includes('t:mail.composeAddBcc') &&
        !invalidChipMarkup.includes('data-recipient-field="bcc"'),
      '[真实渲染-密送/分别发送] 默认应显示「分别发送」与「添加密送」且密送行收起',
    )
    const withBccMarkup = renderToStaticMarkup(
      h(views.ComposeModal, {
        t,
        initial: { mode: 'new', to: 'a@example.com', cc: '', bcc: 'Secret <secret@example.org>', subject: 'Hi', body: '' },
        onClose: () => {},
      }),
    )
    check(
      withBccMarkup.includes('data-recipient-field="bcc"') &&
        withBccMarkup.includes('t:mail.composeRemoveBcc') &&
        withBccMarkup.includes('data-contact-picker-trigger="bcc"') &&
        withBccMarkup.includes('Secret'),
      '[真实渲染-密送] 有初始密送时应展开密送行、显示「删除密送」与密送通讯录直选按钮',
    )

    // 分别发送部分失败：继续尝试其余收件人并返回准确成功/失败清单（便于只留失败项重发）
    const separateTargets = views.parseRecipientTokens('ok1@example.com, fail@example.com, ok2@example.com')
    const separateOutcome = await views.runSeparateSend(separateTargets, async (chip) => {
      if (chip.email === 'fail@example.com') throw new Error('550 mailbox unavailable')
    })
    check(
      separateOutcome.total === 3 &&
        separateOutcome.succeeded.length === 2 &&
        separateOutcome.failed.length === 1 &&
        separateOutcome.failed[0].recipient.email === 'fail@example.com' &&
        separateOutcome.failed[0].error.includes('550'),
      `[分别发送] 部分失败应继续发送其余收件人并仅把失败项归入 failed，实际 ${JSON.stringify(separateOutcome)}`,
    )

    // 引用原邮件拆分、干净回复编辑区与默认折叠引用条
    const splitRes = views.splitComposeQuote(`收到，明天确认。\n${replyDraft.body}`)
    check(
      splitRes.replyText === '收到，明天确认。' &&
        splitRes.quotedText.includes('正文内容') &&
        splitRes.quoteMeta.from === 'a@b.com' &&
        splitRes.quoteMeta.date === '2026-11-04T09:00:00Z' &&
        splitRes.quoteMeta.subject === '项目 A',
      `[引用折叠] splitComposeQuote 应正确拆出用户回复、引用原文与原邮件元信息，实际 ${JSON.stringify(splitRes)}`,
    )
    const noQuoteSplit = views.splitComposeQuote('纯新邮件正文')
    check(
      noQuoteSplit.replyText === '纯新邮件正文' && noQuoteSplit.quotedText === '',
      '[引用折叠] 无引用分隔线时 quotedText 应为空',
    )
    check(
      views.buildReplyEditorHtml('', '') === '' &&
        views.buildReplyEditorHtml('', '<p>SIG</p>').includes('<p>SIG</p>') &&
        !views.buildReplyEditorHtml('', '<p>SIG</p>').includes('<blockquote') &&
        views.buildReplyEditorHtml('第一行', '<p>SIG</p>').startsWith('第一行<br><br><br><p>SIG</p>'),
      '[引用折叠] buildReplyEditorHtml 应保持上方留白且绝不混入引用 blockquote',
    )
    const payloadWithQuote = views.composeFinalDraftPayload({
      replyHtml: '<div>好的，已确认。</div>',
      replyText: '好的，已确认。',
      quotedText: splitRes.quotedText,
      includeQuote: true,
    })
    const roundTripSegs = views.splitQuoted(payloadWithQuote.body)
    check(
      payloadWithQuote.body.includes('------------------ 原邮件 ------------------') &&
        payloadWithQuote.bodyHtml.includes('<div>好的，已确认。</div>') &&
        payloadWithQuote.bodyHtml.includes('<blockquote') &&
        roundTripSegs.length === 2 &&
        roundTripSegs[0].body.includes('好的，已确认。'),
      `[引用折叠] includeQuote=true 时应合成可被 splitQuoted 闭环拆分的纯文本与 HTML，实际段数 ${roundTripSegs.length}`,
    )
    const payloadWithoutQuote = views.composeFinalDraftPayload({
      replyHtml: '<div>仅发送新回复</div>',
      replyText: '仅发送新回复',
      quotedText: splitRes.quotedText,
      includeQuote: false,
    })
    check(
      payloadWithoutQuote.body === '仅发送新回复' &&
        !payloadWithoutQuote.body.includes('原邮件') &&
        !payloadWithoutQuote.bodyHtml.includes('<blockquote'),
      '[引用折叠] includeQuote=false 时应彻底移除引用原文',
    )
    check(
      composeMarkup.includes('data-compose-quote-box="true"') &&
        composeMarkup.includes('data-compose-quote-toggle="true"') &&
        composeMarkup.includes('aria-expanded="false"') &&
        composeMarkup.includes('t:mail.composeShowQuote') &&
        composeMarkup.includes('t:mail.composeRemoveQuote') &&
        composeMarkup.includes('data-placeholder="t:mail.composeReplyPlaceholder"') &&
        !composeMarkup.includes('data-compose-quote-preview="true"') &&
        !composeMarkup.includes('正文内容'),
      '[真实渲染-引用折叠] 回复弹窗应默认折叠引用条（显示引用）且不把引用原文塞进可见编辑区',
    )
    check(
      !invalidChipMarkup.includes('data-compose-quote-box="true"') &&
        invalidChipMarkup.includes('data-placeholder="t:mail.composeBodyPlaceholder"'),
      '[真实渲染-引用折叠] 新建无引用邮件不应渲染引用折叠条并应显示正文占位提示',
    )

    // 审批栏：待审批项要能批准发送 / 拒绝
    const pendingStatus = {
      ...statusPayload,
      approvals: {
        pending: [{ id: 'apr_1', subject: '报价回复', to: 'x@b.com', expiresAt: '2026-11-05T10:00:00Z' }],
        history: [],
      },
      counters: { ...statusPayload.counters, pendingApprovals: 1 },
    }
    const railWithPending = renderToStaticMarkup(h(views.ApprovalsRail, { t, status: pendingStatus }))
    check(!railWithPending.includes('报价回复'), '[真实渲染] 审批栏不应显示待审批项（只展示历史）')
    check(!railWithPending.includes('t:mail.copySendCommand'), '[真实渲染] 未选中时不应展开复制指令')

    // 审批历史要显示批准方式
    const historyStatus = {
      ...statusPayload,
      approvals: {
        pending: [],
        history: [
          { id: 'apr_h1', subject: '报价回复', to: 'x@b.com', status: 'approved', decidedVia: 'prompt', decidedBy: 'user' },
          { id: 'apr_h2', subject: '另一封', to: 'y@b.com', status: 'approved', decidedVia: 'policy-never', decidedBy: '' },
          { id: 'apr_h3', subject: '过期的一封', to: 'z@b.com', status: 'expired', decidedVia: '', decidedBy: '' },
        ],
      },
    }
    const historyMarkup = renderToStaticMarkup(
      h(views.ApprovalsRail, { t, status: historyStatus, initialMode: 'history' }),
    )
    check(historyMarkup.includes('t:mail.decidedByUser'), '[真实渲染] 历史应显示「用户批准」')
    check(historyMarkup.includes('t:mail.decidedByPolicy'), '[真实渲染] 历史应显示「策略放行」')
    check(historyMarkup.includes('t:mail.approvalStateApproved'), '[真实渲染] 已批准条目应有状态角标')
    check(historyMarkup.includes('t:mail.approvalStateExpired'), '[真实渲染] 已过期条目应有状态角标')
    check(!historyMarkup.includes('t:mail.copySendCommand'), '[真实渲染] 历史条目未选中时不显示复制指令')
    check(!railWithPending.includes('t:mail.rejectApproval'), '[真实渲染] 审批栏不应再有「拒绝」（发信走 DSH 弹窗）')

    const agentMarkup = renderToStaticMarkup(h(views.AgentMailComposer, { t, message: baseMessage }))
    check(agentMarkup.includes('t:mail.agentChatTitle'), '[真实渲染] 详情页应有 Agent 区')
    check(agentMarkup.includes('t:mail.agentChatCopy'), '[真实渲染] Agent 区应有复制提示词')

    const detailWithActions = renderToStaticMarkup(
      h(views.MessageDetail, {
        t,
        message: baseMessage,
        actions: [{ key: 'reply', label: '回复', onClick: () => {} }],
        agentChat: true,
      }),
    )
    check(detailWithActions.includes('回复'), '[真实渲染] 详情页应渲染操作按钮')
    check(detailWithActions.includes('t:mail.agentChatTitle'), '[真实渲染] 详情页右侧应渲染 Agent 协作区')
    check(
      detailWithActions.includes('data-mail-agent-split="true"') &&
        detailWithActions.includes('data-mail-agent-layout="side"') &&
        detailWithActions.includes('data-mail-agent-dock') &&
        detailWithActions.indexOf('data-mail-scroll') < detailWithActions.indexOf('data-mail-agent-dock'),
      '[真实渲染] Agent 协作区应与邮件正文左右分屏展示',
    )
    check(
      detailWithActions.includes('data-mail-agent-toggle="true"') && detailWithActions.includes('t:mail.agentPaneToggle'),
      '[真实渲染] 详情页应渲染「AI 协作」展开/收起按钮',
    )
    check(
      detailWithActions.includes('data-mail-agent-collapse="true"'),
      '[真实渲染] AI 协作侧栏头部应有收起按钮',
    )
    check(
      detailWithActions.includes('aria-orientation="vertical"'),
      '[真实渲染] 左右分屏 AI 协作区应有可左右拖动的宽度手柄',
    )
    check(detailWithActions.includes('t:mail.agentChatResize'), '[真实渲染] 宽度手柄应带可访问标签')

    // 引用拆分与气泡
    const quotedBody = [
      '这是当前这封邮件的新内容。',
      '',
      '------------------ 原始邮件 ------------------',
      '发件人: "Serena SONG" <s@b.com>',
      '发送时间: 2026年10月9日 21:25',
      '收件人: me@b.com',
      '主题: Re: 测试',
      '',
      '这是被引用的历史内容。',
      '',
      'QUOTED-TAIL-MARKER 引用末尾的独有内容',
    ].join('\n')
    const segments = views.splitQuoted(quotedBody)
    check(segments.length === 2, `[拆分] 应切成 2 段，实际 ${segments.length}`)
    check(segments[0] && segments[0].quoted === false && segments[0].body.includes('新内容'), '[拆分] 第 0 段是当前邮件')
    check(segments[1] && segments[1].quoted === true, '[拆分] 第 1 段应标记为引用')
    check(segments[1] && String(segments[1].header.from).includes('Serena'), '[拆分] 应解析出引用发件人')
    check(segments[1] && String(segments[1].header.date).includes('2026'), '[拆分] 应解析出引用日期')
    check(segments[1] && segments[1].body.includes('被引用的历史内容'), '[拆分] 引用正文应保留')
    check(!(segments[1] && segments[1].body.includes('发件人:')), '[拆分] 头部不应混进正文')

    const bubbleMarkup = renderToStaticMarkup(
      h(views.ThreadBubbles, {
        t,
        message: { id: 'm1', text: quotedBody, fromAddr: 'me@b.com', date: '2026-11-04' },
        accountAddress: 'me@b.com',
      }),
    )
    check(bubbleMarkup.includes('新内容'), '[气泡] 最新一封应展开')
    check(!bubbleMarkup.includes('QUOTED-TAIL-MARKER'), '[气泡] 历史引用默认折叠（只给预览，不渲染全文）')
    check(bubbleMarkup.includes('t:mail.clickToExpand'), '[气泡] 折叠气泡应有展开提示')
    check(bubbleMarkup.includes('Serena'), '[气泡] 折叠时仍显示对方与时间')
    check(
      bubbleMarkup.indexOf('新内容') >= 0 &&
        bubbleMarkup.indexOf('新内容') < bubbleMarkup.indexOf('Serena'),
      '[气泡] 最新一封应排在最上方',
    )

    // 回归测试 1：Outlook 下划线分隔多轮引用
    const outlookUnderscore = [
      '最新回复内容。',
      '________________________________',
      'From: Alice <alice@example.com>',
      'Sent: Monday, November 9, 2026 8:27 PM',
      'To: Bob <bob@example.com>',
      'Subject: Re: Project',
      '',
      '第一轮历史回复。',
      '________________________________',
      'From: Bob <bob@example.com>',
      'Sent: Tuesday, October 27, 2026 6:10 PM',
      'To: Alice <alice@example.com>',
      'Subject: Project',
      '',
      '最早一封邮件。',
    ].join('\n')
    const outlookSegs = views.splitQuoted(outlookUnderscore)
    check(outlookSegs.length === 3, `[拆分-下划线] 应切成 3 段，实际 ${outlookSegs.length}`)
    check(
      outlookSegs[1] &&
        outlookSegs[1].header.from === 'Alice <alice@example.com>' &&
        outlookSegs[1].header.date === 'Monday, November 9, 2026 8:27 PM' &&
        !outlookSegs[0].body.includes('____'),
      '[拆分-下划线] 应吸收下划线分隔行并提取发件人与日期',
    )

    // 回归测试 2：第 0 行纯转发 + 内部无分隔线裸抬头 + ThreadBubbles 纯转发首段展开展示
    const pureForwardText = [
      '------------------------------------------------------------------',
      'From:External Partner <partner@example.org>',
      'Send Time:2026年12月4日(周五) 15:48',
      'To:Colleague <colleague@example.com>',
      'Subject:Re: Schedule',
      '',
      'FORWARDED-TOP-BODY 外部伙伴转发正文。',
      '',
      'From: Colleague <colleague@example.com>',
      'Sent: 03 December 2026 06:44',
      'To: External Partner <partner@example.org>',
      'Subject: Schedule',
      '',
      '嵌套更早的历史邮件首行。',
      '',
      'NESTED-QUOTED-TAIL 嵌套更早的历史邮件末尾独有内容。',
    ].join('\n')
    const pureFwdSegs = views.splitQuoted(pureForwardText)
    check(pureFwdSegs.length === 2, `[拆分-纯转发] 应切成 2 段，实际 ${pureFwdSegs.length}`)
    check(
      pureFwdSegs[0] &&
        pureFwdSegs[0].quoted === true &&
        pureFwdSegs[0].header.from === 'External Partner <partner@example.org>' &&
        pureFwdSegs[0].header.date === '2026年12月4日(周五) 15:48' &&
        pureFwdSegs[0].body.startsWith('FORWARDED-TOP-BODY'),
      '[拆分-纯转发] 第 0 段应标记 quoted 且干净提取原发件人与正文',
    )
    check(
      pureFwdSegs[1] &&
        pureFwdSegs[1].header.from === 'Colleague <colleague@example.com>' &&
        pureFwdSegs[1].body.includes('NESTED-QUOTED-TAIL'),
      '[拆分-纯转发] 内部无分隔线的裸抬头也应拆成第 2 段',
    )
    const pureFwdMarkup = renderToStaticMarkup(
      h(views.ThreadBubbles, {
        t,
        message: { id: 'm-fwd', text: pureForwardText, fromAddr: 'colleague@example.com', date: '2026-12-05' },
        accountAddress: 'me@example.com',
      }),
    )
    check(
      pureFwdMarkup.includes('t:mail.forwardedFrom External Partner') &&
        pureFwdMarkup.includes('FORWARDED-TOP-BODY') &&
        !pureFwdMarkup.includes('NESTED-QUOTED-TAIL'),
      '[气泡-纯转发] 首段应默认展开并显示 转发自 <原发件人>，嵌套历史段保持折叠',
    )

    // 回归测试 3：带客户端标签横线 + 全角空格中文抬头（日　期 / 抄　送 / 主　题）
    const cnFullWidthForward = [
      '示例邮箱------------------------------------------------------------------',
      '发件人：王先生<wang@example.cn>',
      '日\u3000期：2026年12月09日 11:11:49',
      '收件人：李女士<li@example.cn>',
      '抄\u3000送：张先生<zhang@example.cn>',
      '主\u3000题：项目合作方案',
      '',
      '李总好，以下是方案说明。',
    ].join('\n')
    const cnSegs = views.splitQuoted(cnFullWidthForward)
    check(cnSegs.length === 1, `[拆分-中文全角] 应产出 1 段，实际 ${cnSegs.length}`)
    check(
      cnSegs[0] &&
        cnSegs[0].quoted === true &&
        cnSegs[0].header.from === '王先生<wang@example.cn>' &&
        cnSegs[0].header.date === '2026年12月09日 11:11:49' &&
        cnSegs[0].header.cc === '张先生<zhang@example.cn>' &&
        cnSegs[0].header.subject === '项目合作方案' &&
        cnSegs[0].body === '李总好，以下是方案说明。',
      '[拆分-中文全角] 应吸收标签横线并完整剥离含全角空格的中文邮件头',
    )

    // 回归测试 4：Samsung/Android 单行扁平化抬头（横线后紧跟 From:/Date:/To:/Subject: 与长正文）
    const inlineFlattened = [
      'Noted with thanks, please call me.',
      `-------- Original message --------From: Alice <alice@example.com> Date: 27/11/2026  16:14  (GMT+08:00) To: Bob <bob@example.com> Subject: Cooperation Proposal Dear Bob, ${'A'.repeat(160)}`,
    ].join('\n')
    const inlineSegs = views.splitQuoted(inlineFlattened)
    check(inlineSegs.length === 2, `[拆分-单行内联] 应切成 2 段，实际 ${inlineSegs.length}`)
    check(
      inlineSegs[1] &&
        inlineSegs[1].header.from === 'Alice <alice@example.com>' &&
        inlineSegs[1].header.date === '27/11/2026  16:14  (GMT+08:00)' &&
        inlineSegs[1].body.includes('Dear Bob,') &&
        inlineSegs[1].body.includes('A'.repeat(160)),
      '[拆分-单行内联] 应提取内联 From/Date 且完整保留同行的长正文',
    )

    // 回归测试 5：Gmail 嵌套 `> `、折行 `On ... \nwrote:`、`> *From:*` 粗体抬头与美式无逗号 `\u202f` 归因行
    const gmailNested = [
      'Thanks, confirmed.',
      '',
      'On Mon, 30 Nov 2026 at 08:31, Alice <alice@example.com>',
      'wrote:',
      '',
      '> Hi Bob, following up on the proposal.',
      '>',
      '> ------------------------------',
      '> *From:* Bob <bob@example.com>',
      '> *Sent:* Wednesday, November 25, 2026 5:08 PM',
      '> *To:* Alice <alice@example.com>',
      '> *Subject:* Re: Proposal',
      '>',
      '> Looks good to me.',
      '>',
      '> On Mon, Nov 16, 2026 at 8:51\u202fAM Alice <alice@example.com>',
      '> wrote:',
      '> Please find attached the draft.',
    ].join('\n')
    const gmailSegs = views.splitQuoted(gmailNested)
    check(gmailSegs.length === 4, `[拆分-Gmail嵌套] 应切成 4 段，实际 ${gmailSegs.length}`)
    check(
      gmailSegs[1] &&
        gmailSegs[1].header.from === 'Alice <alice@example.com>' &&
        gmailSegs[1].header.date === 'Mon, 30 Nov 2026 at 08:31' &&
        gmailSegs[1].body.startsWith('Hi Bob'),
      '[拆分-Gmail嵌套] 折行 On...wrote: 应正确提取发件人与日期',
    )
    check(
      gmailSegs[2] &&
        gmailSegs[2].header.from === 'Bob <bob@example.com>' &&
        gmailSegs[2].header.date === 'Wednesday, November 25, 2026 5:08 PM' &&
        gmailSegs[2].body === 'Looks good to me.',
      '[拆分-Gmail嵌套] `> *From:*` 粗体抬头应正确解析并吸收前导横线',
    )
    check(
      gmailSegs[3] &&
        gmailSegs[3].header.from === 'Alice <alice@example.com>' &&
        gmailSegs[3].header.date === 'Mon, Nov 16, 2026 at 8:51 AM' &&
        gmailSegs[3].body === 'Please find attached the draft.',
      '[拆分-Gmail嵌套] 美式无逗号 + \\u202f 窄空格归因行应正确提取发件人与日期',
    )

    // 回归测试 6：中文归因行 `在 ... 写道：` 提取发件人与时间
    const zhAttribution = [
      '收到，明天确认。',
      '',
      '在 2026年11月30日 08:31，张三 <zhangsan@example.cn> 写道：',
      '> 请确认会议纪要。',
    ].join('\n')
    const zhAttrSegs = views.splitQuoted(zhAttribution)
    check(
      zhAttrSegs.length === 2 &&
        zhAttrSegs[1].header.from === '张三 <zhangsan@example.cn>' &&
        zhAttrSegs[1].header.date === '2026年11月30日 08:31' &&
        zhAttrSegs[1].body === '请确认会议纪要。',
      '[拆分-中文归因] 应从 `在 ... 写道：` 中提取发件人与日期',
    )

    // 回归测试 7：正文/签名内部装饰横线不得触发误切
    const decorativeRules = [
      '第一段正文。',
      '----------',
      '第二段正文，仅用装饰线隔开。',
      '________________________________',
      '公司免责声明（无邮件头）。',
    ].join('\n')
    const decoSegs = views.splitQuoted(decorativeRules)
    check(
      decoSegs.length === 1 && decoSegs[0].quoted === false && decoSegs[0].body.includes('公司免责声明'),
      `[拆分-防误切] 装饰横线后无邮件头时不得切分，实际 ${decoSegs.length} 段`,
    )

    // 回归测试 8：插件自身 buildCompose 产出的「原邮件 + 时间:」往返闭环
    const selfDraft = views.buildCompose(
      'reply',
      {
        fromAddr: 'Alice <alice@example.com>',
        date: '2026-12-09 10:00',
        subject: '季度同步',
        text: '这是原始邮件正文。',
      },
      t,
    )
    const selfRoundTrip = views.splitQuoted(`好的，已收到。\n${selfDraft.body}`)
    check(
      selfRoundTrip.length === 2 &&
        selfRoundTrip[1].header.from === 'Alice <alice@example.com>' &&
        selfRoundTrip[1].header.date === '2026-12-09 10:00' &&
        selfRoundTrip[1].body === '这是原始邮件正文。',
      '[拆分-自产闭环] buildCompose 生成的「原邮件 + 时间:」应可被 splitQuoted 完整拆分',
    )

    // 统一左侧栏分组顺序：邮箱文件夹（收件箱 < 发件箱 < 草稿箱 < 已删除 < 垃圾邮件）< 工作区（知识库 < 模板 < 通讯录）< 设置
    const inboxAt = pageMarkup.indexOf('t:mail.inbox')
    const sentAt = pageMarkup.indexOf('t:mail.sent')
    const draftsAt = pageMarkup.indexOf('t:mail.drafts')
    check(
      inboxAt >= 0 && sentAt > inboxAt && draftsAt > sentAt,
      '[真实渲染] 导航顺序应为 收件箱 < 发件箱 < 草稿箱',
    )

    const sentMarkup = renderToStaticMarkup(h(views.SentView, { t, status: statusPayload }))
    check(sentMarkup.includes('t:mail.sent'), '[真实渲染] 发件箱页应渲染')
    const draftsMailMarkup = renderToStaticMarkup(
      h(views.DraftsMailView, {
        t,
        status: statusPayload,
        initialLocalDrafts: [
          {
            id: 'dft_local_1',
            accountId: 'acc_1',
            to: '',
            subject: '半成品本地草稿',
            updatedAt: '2026-12-13T10:00:00Z',
            status: 'draft',
          },
        ],
        initialSelectedLocalDraft: {
          id: 'dft_local_1',
          accountId: 'acc_1',
          to: '',
          cc: '',
          bcc: 'hidden@example.com',
          subject: '半成品本地草稿',
          body: '草稿正文',
          bodyHtml: '<p><strong>富文本草稿</strong></p>',
          updatedAt: '2026-12-13T10:00:00Z',
          status: 'draft',
        },
      }),
    )
    check(
      draftsMailMarkup.includes('t:mail.localDrafts') && draftsMailMarkup.includes('t:mail.serverDrafts'),
      '[真实渲染] 草稿箱应分两组展示「本地草稿」与「服务器草稿」',
    )
    check(
      draftsMailMarkup.includes('data-local-draft-detail="dft_local_1"') &&
        draftsMailMarkup.includes('data-resume-draft-btn="true"') &&
        draftsMailMarkup.includes('t:mail.draftNoRecipient'),
      '[真实渲染] 选中本地草稿时应渲染详情预览、继续编辑按钮与空收件人提示',
    )

    // ComposeModal 回填已有本地草稿（含 draftId + bodyHtml + bcc）：不得重复拆分引用块
    const resumedComposeMarkup = renderToStaticMarkup(
      h(views.ComposeModal, {
        t,
        accountId: 'acc_1',
        initial: {
          mode: 'send',
          draftId: 'dft_local_1',
          accountId: 'acc_1',
          to: 'alice@example.com',
          cc: 'bob@example.com',
          bcc: 'secret@example.com',
          subject: '续编主题',
          body: '回复内容\n\n------------------ 原邮件 ------------------\n发件人: x@y.com\n正文',
          bodyHtml: '<p><b>回复内容</b></p><blockquote>原邮件</blockquote>',
        },
        onClose: () => {},
      }),
    )
    check(
      resumedComposeMarkup.includes('data-draft-id="dft_local_1"') &&
        resumedComposeMarkup.includes('data-has-initial-html="true"') &&
        resumedComposeMarkup.includes('secret@example.com') &&
        !resumedComposeMarkup.includes('data-compose-quote-box="true"'),
      '[真实渲染] ComposeModal 回填富文本本地草稿时应保留 draftId/bcc 且不重复拆分引用原邮件',
    )

    // 发件箱 / 草稿箱专属悬浮泡泡与对手方邮箱解析
    const sentChipsPlain = views.buildMailSuggestionChips(t, { id: 's1', attachmentCount: 0 }, null, 'sent')
    const sentChipsAttach = views.buildMailSuggestionChips(t, { id: 's2', attachmentCount: 1 }, null, 'sent')
    check(
      sentChipsPlain.length === 4 &&
        sentChipsPlain.map((c) => c.label).includes('t:mail.agentChipSentCheckProgress') &&
        sentChipsPlain.map((c) => c.label).includes('t:mail.agentChipSentFollowUp') &&
        sentChipsPlain.map((c) => c.label).includes('t:mail.agentChipSentCommitments') &&
        sentChipsPlain.map((c) => c.label).includes('t:mail.agentChipSentToTemplate'),
      '[AI泡泡-发件箱] 无附件时应返回 4 个发件箱专属建议泡泡',
    )
    check(
      sentChipsAttach.length === 5 && sentChipsAttach[4].label === 't:mail.agentChipSentAttachments',
      '[AI泡泡-发件箱] 带附件时应自动追加「核对附件要点」泡泡',
    )

    const draftChipsPlain = views.buildMailSuggestionChips(t, { id: 'd1', attachmentCount: 0 }, null, 'drafts')
    const draftChipsAttach = views.buildMailSuggestionChips(t, { id: 'd2', attachments: [{ id: 'a1' }] }, null, 'drafts')
    check(
      draftChipsPlain.length === 4 &&
        draftChipsPlain.map((c) => c.label).includes('t:mail.agentChipDraftPolish') &&
        draftChipsPlain.map((c) => c.label).includes('t:mail.agentChipDraftPrecheck') &&
        draftChipsPlain.map((c) => c.label).includes('t:mail.agentChipDraftComplete') &&
        draftChipsPlain.map((c) => c.label).includes('t:mail.agentChipDraftTranslate'),
      '[AI泡泡-草稿箱] 无附件时应返回 4 个草稿箱专属建议泡泡',
    )
    check(
      draftChipsAttach.length === 5 && draftChipsAttach[4].label === 't:mail.agentChipDraftAttachments',
      '[AI泡泡-草稿箱] 带附件时应自动追加「核对正文与附件」泡泡',
    )

    check(
      views.extractMessageCounterpartyEmail(
        { fromAddr: 'Me <me@example.com>', toAddr: 'Client A <client@example.org>, CC <cc@example.org>' },
        'sent',
      ) === 'client@example.org' &&
        views.extractMessageCounterpartyEmail(
          { fromAddr: 'Me <me@example.com>', toAddr: '' },
          'drafts',
        ) === 'me@example.com' &&
        views.extractMessageCounterpartyEmail(
          { fromAddr: 'Vendor <vendor@example.net>', toAddr: 'Me <me@example.com>' },
          'inbox',
        ) === 'vendor@example.net',
      '[AI上下文] 发件箱/草稿箱应优先提取收件人首地址作为对手方邮箱，收件箱仍取发件人',
    )

    const sentDetailMarkup = renderToStaticMarkup(
      h(views.MessageDetail, {
        t,
        message: {
          id: 'sent_m1',
          subject: 'Proposal Sent',
          fromAddr: 'me@example.com',
          toAddr: 'partner@example.org',
          date: '2026-12-08',
          text: 'Sent body',
          attachmentCount: 1,
        },
        accountAddress: 'me@example.com',
        accountId: 'a1',
        agentChat: true,
        folderRole: 'sent',
        agentStorageKey: 'agentSideSent',
      }),
    )
    check(
      sentDetailMarkup.includes('t:mail.agentChipSentCheckProgress') &&
        sentDetailMarkup.includes('t:mail.agentChipSentFollowUp') &&
        sentDetailMarkup.includes('t:mail.agentChipSentAttachments') &&
        !sentDetailMarkup.includes('t:mail.agentChipDraftReply'),
      '[真实渲染-发件箱AI] MessageDetail(folderRole=sent) 应渲染发件箱专属悬浮泡泡而非收件箱回复泡泡',
    )

    const draftDetailMarkup = renderToStaticMarkup(
      h(views.MessageDetail, {
        t,
        message: {
          id: 'draft_m1',
          subject: 'Draft Follow-up',
          fromAddr: 'me@example.com',
          toAddr: 'buyer@example.org',
          date: '2026-12-09',
          text: 'Draft outline',
        },
        accountAddress: 'me@example.com',
        accountId: 'a1',
        agentChat: true,
        folderRole: 'drafts',
        agentStorageKey: 'agentSideDrafts',
      }),
    )
    check(
      draftDetailMarkup.includes('t:mail.agentChipDraftPolish') &&
        draftDetailMarkup.includes('t:mail.agentChipDraftPrecheck') &&
        draftDetailMarkup.includes('t:mail.agentChipDraftComplete') &&
        !draftDetailMarkup.includes('t:mail.agentChipSummarize'),
      '[真实渲染-草稿箱AI] MessageDetail(folderRole=drafts) 应渲染草稿箱专属悬浮泡泡而非收件箱总结泡泡',
    )

    check(pageMarkup.indexOf('t:mail.todo') < 0, '[真实渲染] 侧栏待跟进页签应已移除')
    check(pageMarkup.includes('t:mail.searchPlaceholder'), '[真实渲染] 顶栏应有搜索框')
    const orderKeys = ['t:mail.inbox', 't:mail.sent', 't:mail.drafts', 't:mail.deleted', 't:mail.junk', 't:mail.knowledge', 't:mail.templates', 't:mail.contacts', 't:mail.settings']
    const positions = orderKeys.map((key) => pageMarkup.indexOf(key))
    check(pageMarkup.indexOf('t:mail.historyMail') < 0, '[真实渲染] 历史邮件页签已移除')
    check(pageMarkup.indexOf('t:mail.ai') < 0, '[真实渲染] AI 工作台页签已移除')
    check(
      positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1])),
      '[真实渲染] 统一左侧栏分组顺序应为 收件箱 < 发件箱 < 草稿箱 < 已删除 < 垃圾邮件 < 知识库 < 模板 < 通讯录 < 设置',
    )

    // 账户显示名优先（统一由 LeftSidebar 托管账户切换器）
    const twoAccounts = [
      { id: 'a1', address: 'one@b.com', displayName: '工作邮箱' },
      { id: 'a2', address: 'two@b.com', displayName: '' },
    ]
    const sidebarWithNames = renderToStaticMarkup(
      h(views.LeftSidebar, { t, status: { ...statusPayload, accounts: twoAccounts }, tab: 'inbox' }),
    )
    check(sidebarWithNames.includes('工作邮箱'), '[真实渲染] 左侧栏账户选择器有显示名称时应显示名称')
    check(!sidebarWithNames.includes('one@b.com'), '[真实渲染] 有显示名称时不再显示地址')
    check(sidebarWithNames.includes('two@b.com'), '[真实渲染] 没有显示名称时回落到地址')
    check(sidebarWithNames.includes('t:mail.allAccounts'), '[真实渲染] 左侧栏账户选择器应有「全部账户」')

    // 左侧栏按选中账户精确展示未读角标（全账户 12，a1=3，a2=0 时角标消失）
    const multiUnreadStatus = {
      ...statusPayload,
      accounts: twoAccounts,
      counters: { ...statusPayload.counters, unread: 12, unreadByAccount: { a1: 3, a2: 0 } },
    }
    const sidebarAcc1 = renderToStaticMarkup(h(views.LeftSidebar, { t, status: multiUnreadStatus, tab: 'inbox', accountId: 'a1' }))
    check(sidebarAcc1.includes('>3<') && !sidebarAcc1.includes('>12<'), '[真实渲染] 选中单账户时收件箱角标应仅显示该账户未读数')
    const sidebarAcc2 = renderToStaticMarkup(h(views.LeftSidebar, { t, status: multiUnreadStatus, tab: 'inbox', accountId: 'a2' }))
    check(!sidebarAcc2.includes('>12<') && !sidebarAcc2.includes('>3<'), '[真实渲染] 选中无未读账户时收件箱角标应隐藏')

    // MessageList 使用数据库真实 totalCount/totalUnread，并在存在未读时展示「全部已读」按钮
    const listWithHiddenUnread = renderToStaticMarkup(
      h(views.MessageList, {
        t,
        messages: [{ id: 'm1', subject: '已读邮件', fromAddr: 'a@b.com', date: '2026-12-04T08:00:00Z', seen: true }],
        totalCount: 150,
        totalUnread: 12,
        onMarkAllRead: () => {},
      }),
    )
    check(listWithHiddenUnread.includes('>150<'), '[真实渲染] 全部页签应显示本地总邮件数而非截断后的 100')
    check(listWithHiddenUnread.includes('>12<'), '[真实渲染] 仅未读页签应显示数据库真实未读数（含超过首屏的未读）')
    check(listWithHiddenUnread.includes('data-mail-mark-all-read="true"'), '[真实渲染] 存在未读邮件时应渲染「全部已读」按钮')

    // 独立 AccountRail 组件仍保留兼容并带 aria-pressed
    const accountRailMarkup = renderToStaticMarkup(
      h(views.AccountRail, { t, accounts: twoAccounts, accountId: null, onSelect: () => {} }),
    )
    check(
      (accountRailMarkup.match(/aria-pressed="(true|false)"/g) || []).length >= 2,
      '[真实渲染] AccountRail 应渲染为可点击按钮（带 aria-pressed）',
    )

    const todoWithAccounts = renderToStaticMarkup(
      h(views.TodoView, { t, status: { ...statusPayload, accounts: twoAccounts } }),
    )
    check(todoWithAccounts.includes('工作邮箱'), '[真实渲染] 待跟进分组标题应显示账户名称')
    const todoSplitters = (todoWithAccounts.match(/role="separator"/g) || []).length
    check(todoSplitters === 1, `[真实渲染] 待跟进统一左侧栏后应为列表｜工作卡 1 处分隔条，实际 ${todoSplitters}`)

    // 其它视图：发件箱为两栏（1 处垂直分隔条）；模板与通讯录默认展开右侧 AI 协作分屏（共 2 处垂直分隔条）
    for (const [label, View, expectedSplitters] of [
      ['发件箱', views.SentView, 1],
      ['模板', views.TemplatesView, 2],
      ['通讯录', views.ContactsView, 2],
    ]) {
      const markup = renderToStaticMarkup(
        h(View, { t, status: { ...statusPayload, accounts: twoAccounts }, accountId: null, onSelectAccount: () => {} }),
      )
      const verticalSplitters = (markup.match(/aria-orientation="vertical"/g) || []).length
      check(
        verticalSplitters === expectedSplitters,
        `[真实渲染] ${label} 应有 ${expectedSplitters} 处垂直分隔条，实际 ${verticalSplitters}`,
      )
    }

    // 收件箱 / 待跟进 / 联系人 统一左右分屏与展开/收起状态持久化回归校验
    {
      const prevStorage = globalThis.localStorage
      const mem = new Map()
      globalThis.localStorage = {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, String(v)),
        removeItem: (k) => mem.delete(k),
      }
      try {
        const todoSample = {
          messageId: 'msg_todo_split',
          accountId: 'a1',
          subject: '项目合作方案',
          fromAddr: 'partner@example.com',
          date: '2026-12-07T09:00:00Z',
          bodyExcerpt: '请确认本周五的会议安排。',
          attachments: [],
        }
        const aiCardSample = { id: 'ai_1', title: '待跟进事项', summary: '需要跟进报价' }

        // 1) 展开态（默认）
        globalThis.localStorage.setItem('dsh-mail:agentPaneOpen', '1')
        const openInbox = renderToStaticMarkup(
          h(views.MessageDetail, { t, message: baseMessage, agentChat: true, onAgentSend: () => {} }),
        )
        const openTodo = renderToStaticMarkup(
          h(views.MailTodoCard, { t, item: todoSample, onSummary: () => {}, onDone: () => {}, onAgentSend: () => {} }),
        )
        const openAiCard = renderToStaticMarkup(
          h(views.AiCard, { t, item: aiCardSample, onAct: () => {}, fluid: true }),
        )
        const openContacts = renderToStaticMarkup(
          h(views.ContactsView, { t, status: { ...statusPayload, accounts: twoAccounts } }),
        )
        for (const [name, html] of [
          ['收件箱', openInbox],
          ['待跟进邮件卡', openTodo],
          ['待跟进AI卡', openAiCard],
          ['联系人', openContacts],
        ]) {
          check(
            html.includes('data-mail-agent-split="true"') &&
              html.includes('data-mail-agent-open="true"') &&
              html.includes('data-mail-agent-toggle="true"') &&
              html.includes('aria-expanded="true"'),
            `[左右分屏展开态] ${name} 应渲染左右分屏容器与已展开的 AI 协作按钮`,
          )
        }

        // 2) 收起态（点击 AI 协作按钮或侧栏收起按钮写入 '0' 后）
        globalThis.localStorage.setItem('dsh-mail:agentPaneOpen', '0')
        const closedInbox = renderToStaticMarkup(
          h(views.MessageDetail, { t, message: baseMessage, agentChat: true, onAgentSend: () => {} }),
        )
        const closedTodo = renderToStaticMarkup(
          h(views.MailTodoCard, { t, item: todoSample, onSummary: () => {}, onDone: () => {}, onAgentSend: () => {} }),
        )
        const closedAiCard = renderToStaticMarkup(
          h(views.AiCard, { t, item: aiCardSample, onAct: () => {}, fluid: true }),
        )
        const closedContacts = renderToStaticMarkup(
          h(views.ContactsView, { t, status: { ...statusPayload, accounts: twoAccounts } }),
        )
        for (const [name, html] of [
          ['收件箱', closedInbox],
          ['待跟进邮件卡', closedTodo],
          ['待跟进AI卡', closedAiCard],
          ['联系人', closedContacts],
        ]) {
          check(
            html.includes('data-mail-agent-split="true"') &&
              html.includes('data-mail-agent-open="false"') &&
              html.includes('data-mail-agent-toggle="true"') &&
              html.includes('aria-expanded="false"') &&
              html.includes('aria-hidden="true"') &&
              !html.includes('dm-agent-split-handle'),
            `[左右分屏收起态] ${name} 收起后应隐藏右侧 AI 协作栏与拖动分隔条，且按钮标记为未展开`,
          )
        }
        const closedContactsSplitters = (closedContacts.match(/aria-orientation="vertical"/g) || []).length
        check(closedContactsSplitters === 1, `[左右分屏收起态] 联系人收起 AI 协作区后应恢复 1 处垂直分隔条，实际 ${closedContactsSplitters}`)
      } finally {
        if (prevStorage === undefined) delete globalThis.localStorage
        else globalThis.localStorage = prevStorage
      }
    }

    check(pageMarkup.includes('t:mail.composeNew'), '[真实渲染] 面板应有新建邮件主按钮')

    // 附件并入所属邮件：不再单独成项
    const todoWithAttachment = renderToStaticMarkup(
      h(views.TodoView, {
        t,
        status: {
          ...statusPayload,
          accounts: twoAccounts,
          todos: {
            pending: [
              { messageId: 'msg_1', accountId: 'a1', subject: '报价回复', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z', hasSummary: false },
            ],
          },
          attachments: {
            pending: [
              { id: 'att_1', messageId: 'msg_1', accountId: 'a1', filename: '报价表.xlsx', subject: '报价回复', contentType: 'application/vnd.ms-excel', size: 2048 },
            ],
          },
        },
      }),
    )
    check(todoWithAttachment.includes('报价回复'), '[真实渲染] 待跟进应列出待处理邮件')
    check(!todoWithAttachment.includes('报价表.xlsx'), '[真实渲染] 附件不应单独成为一项')

    const mailTodoCardWithFiles = renderToStaticMarkup(
      h(views.MailTodoCard, {
        t,
        item: {
          subject: '报价回复',
          fromAddr: 'a@b.com',
          date: '2026-11-04T09:12:00Z',
          attachments: [{ id: 'att_1', filename: '报价表.xlsx', size: 2048, fetchedAt: '' }],
        },
        busy: false,
        onSummary: () => {},
        onDone: () => {},
        onFetchAttachment: () => {},
        onDismissAttachment: () => {},
        fetchingId: '',
        results: {},
      }),
    )
    check(mailTodoCardWithFiles.includes('报价表.xlsx'), '[真实渲染] 附件应挂在邮件卡片里')
    check(mailTodoCardWithFiles.includes('t:mail.attachmentAnalyze'), '[真实渲染] 附件应有下载按钮')
    check(mailTodoCardWithFiles.includes('t:mail.todoDone'), '[真实渲染] 附件应有已处理按钮')

    // 邮件事项：总结 / 已处理
    const todoWithMail = renderToStaticMarkup(
      h(views.TodoView, {
        t,
        status: {
          ...statusPayload,
          accounts: twoAccounts,
          todos: {
            pending: [
              { messageId: 'msg_1', accountId: 'a1', subject: '报价回复', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z', hasSummary: false },
            ],
          },
        },
      }),
    )
    check(todoWithMail.includes('报价回复'), '[真实渲染] 待跟进应列出待处理邮件')

    const mailTodoCard = renderToStaticMarkup(
      h(views.MailTodoCard, {
        t,
        item: { subject: '报价回复', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z' },
        busy: false,
        onSummary: () => {},
        onDone: () => {},
      }),
    )
    check(mailTodoCard.includes('t:mail.todoSummary'), '[真实渲染] 邮件事项应有总结按钮')
    check(mailTodoCard.includes('t:mail.todoDone'), '[真实渲染] 邮件事项应有已处理按钮')

    const attachmentCard = renderToStaticMarkup(
      h(views.AttachmentCard, {
        t,
        item: { title: '报价表.xlsx', subject: '报价回复', size: 2048, contentType: 'application/vnd.ms-excel' },
        fetching: false,
        result: null,
        onFetch: () => {},
      }),
    )
    check(attachmentCard.includes('t:mail.attachmentAnalyze'), '[真实渲染] 附件卡片应有下载并分析按钮')
    check(attachmentCard.includes('t:mail.attachmentHint'), '[真实渲染] 附件卡片应说明下载后才能分析')

    // 通讯录：可折叠分类（内置未分类/黑名单不可删 + 自定义分类）+ 新建名片导入提示 + 选中联系人内联实时 Agent 协作栏
    const sampleContacts = [
      { id: 'c1', name: '张三', email: 'zhang@example.com', company: '星辰科技', title: '总监', groupId: 'grp_vip' },
      { id: 'c2', name: '李四', email: 'li@example.com', groupId: '' },
      { id: 'c3', name: '广告号', email: 'spam@bad.com', groupId: '__blacklist__' },
    ]
    const sampleContactGroups = [{ id: 'grp_vip', name: '重要客户' }]
    const contactsNewMarkup = renderToStaticMarkup(
      h(views.ContactsView, { t, status: statusPayload, initialContacts: sampleContacts, initialGroups: sampleContactGroups }),
    )
    for (const key of ['contactName', 'contactEmail', 'contactPhone', 'contactCompany', 'contactTitle', 'contactNotes', 'contactGroupLabel']) {
      check(contactsNewMarkup.includes(`t:mail.${key}`), `[真实渲染] 通讯录缺少字段 ${key}`)
    }
    check(contactsNewMarkup.includes('t:mail.contactGroupUncategorized') && contactsNewMarkup.includes('t:mail.contactGroupBlacklist'), '[真实渲染] 通讯录左侧应展示内置分类「未分类」与「黑名单」')
    check(contactsNewMarkup.includes('重要客户'), '[真实渲染] 通讯录左侧应展示自定义分类')
    check((contactsNewMarkup.match(/data-contact-group-builtin="true"/g) || []).length === 2, '[真实渲染] 通讯录应将未分类与黑名单标记为内置不可删分类')
    check(contactsNewMarkup.includes('t:mail.contactNewAiHint'), '[真实渲染] 新建联系人态应显示名片/图文拖入 AI 建档提示')
    check(
      contactsNewMarkup.includes('t:mail.contactNewChipCard') &&
        contactsNewMarkup.includes('t:mail.contactNewChipText') &&
        contactsNewMarkup.includes('t:mail.contactNewChipFromMail'),
      '[真实渲染] 新建联系人态应提供名片识别快捷泡泡',
    )

    const contactsMarkup = renderToStaticMarkup(
      h(views.ContactsView, {
        t,
        status: statusPayload,
        initialContacts: sampleContacts,
        initialGroups: sampleContactGroups,
        initialSelectedId: 'c1',
      }),
    )
    check(contactsMarkup.includes('data-mail-agent-dock="true"'), '[真实渲染] 通讯录应挂载内联实时 Agent 协作栏')
    check(contactsMarkup.includes('t:mail.contactChatTitle'), '[真实渲染] 通讯录应有 Agent 区标题')
    check(contactsMarkup.includes('t:mail.contactChatCopy'), '[真实渲染] 通讯录 Agent 区应保留复制提示词按钮')
    check(contactsMarkup.includes('t:mail.agentChatSend'), '[真实渲染] 通讯录 Agent 区应有发送按钮')
    for (const chipKey of ['contactChipHistory', 'contactChipDraftEmail', 'contactChipFollowUp']) {
      check(contactsMarkup.includes(`t:mail.${chipKey}`), `[真实渲染] 通讯录 Agent 区缺少快捷芯片 ${chipKey}`)
    }
    check(!contactsMarkup.includes('t:mail.contactChatHint'), '[真实渲染] 通讯录不应再渲染旧版静态提示文案')
    check(
      !String(views.messages.zh.contactChatHint || '').includes('没有向运行中的 Agent 注入消息') &&
        !String(views.messages.en.contactChatHint || '').includes('no public API to inject'),
      '[i18n] contactChatHint 不得再残留「无公开接口」过时文案',
    )

    // 模板：本地保存 + 右侧 AI 协作分屏 + 导出（Markdown/JSON）
    const templatesMarkup = renderToStaticMarkup(h(views.TemplatesView, { t, status: statusPayload }))
    check(templatesMarkup.includes('t:mail.templateName'), '[真实渲染] 模板页应有名称字段')
    check(templatesMarkup.includes('t:mail.templateSave'), '[真实渲染] 模板页应有保存按钮')
    check(templatesMarkup.includes('data-mail-agent-dock="true"'), '[真实渲染] 模板页应挂载右侧 AI 协作分屏')
    check(templatesMarkup.includes('t:mail.templateExportMd') && templatesMarkup.includes('t:mail.templateExportJson'), '[真实渲染] 模板页应有导出 Markdown/JSON 按钮')

    // 搜索结果空态
    const searchMarkup = renderToStaticMarkup(h(views.SearchView, { t, query: '合同', status: statusPayload }))
    check(searchMarkup.includes('t:mail.searchResults'), '[真实渲染] 搜索页应有结果标题')
    check(searchMarkup.includes('t:mail.searchEmpty'), '[真实渲染] 无结果时应有空态')

    const selectMarkup = renderToStaticMarkup(
      h(views.MessageList, {
        t,
        messages: [{ id: 'm1', subject: 'A', fromAddr: 'a@b.com', date: '2026-11-06', seen: true }],
        selectedId: null,
        selection: { selected: [], has: () => false, toggle: () => {}, toggleAll: () => {}, clear: () => {}, count: 0 },
        actions: [h('button', { key: 'probe', type: 'button' }, 'BULK_ACTION')],
      }),
    )
    check(selectMarkup.includes('t:mail.selectAll'), '[真实渲染] 多选工具条应有「全选」')
    check(selectMarkup.includes('BULK_ACTION'), '[真实渲染] 批量动作按钮应显示在列表标题行')
    check(selectMarkup.includes('type="checkbox"'), '[真实渲染] 多选应渲染复选框')

    const unreadMarkup = renderToStaticMarkup(
      h(views.MessageList, {
        t,
        messages: [
          { id: 'm1', subject: '未读邮件', fromAddr: 'a@b.com', date: '2026-11-06', seen: false },
          { id: 'm2', subject: '已读邮件', fromAddr: 'c@d.com', date: '2026-11-05', seen: true },
        ],
        selectedId: 'm1',
      }),
    )
    check(unreadMarkup.includes('data-unread="true"'), '[真实渲染] 未读邮件应有未读标记')
    check(unreadMarkup.includes('dm-avatar'), '[真实渲染] 邮件列表应渲染发件人头像圆标')
    check(unreadMarkup.includes('t:mail.filterAll') && unreadMarkup.includes('t:mail.filterUnread'), '[真实渲染] 邮件列表头应有全部/仅未读分段切换')

    const todoMarkup = renderToStaticMarkup(
      h(views.MailTodoCard, {
        t,
        item: { messageId: 'msg_1', subject: '主题', fromAddr: 'a@b.com', date: '2026-11-06', bodyExcerpt: '这是邮件正文内容', attachments: [] },
        onSummary: () => {},
        onDone: () => {},
        onAgentSend: () => {},
      }),
    )
    check(todoMarkup.includes('这是邮件正文内容'), '[真实渲染] 待办卡片应显示邮件正文')
    check(todoMarkup.includes('t:mail.agentChatSend'), '[真实渲染] 待办卡片应有 Agent 对话框')

    const kbMarkup = renderToStaticMarkup(h(views.KnowledgeView, { t, status: statusPayload }))
    const accountRowMarkup = renderToStaticMarkup(
      h(views.AccountRow, {
        t,
        account: { id: 'acc_1', address: 'a@b.com', imapHost: 'imap', imapPort: 993, imapSecurity: 'ssl', hasCredential: true, signatureHtml: '' },
        onChanged: () => {},
      }),
    )
    check(accountRowMarkup.includes('t:mail.accountSignature'), '[真实渲染] 账户行应有签名按钮')

    const formMarkup = renderToStaticMarkup(h(views.AccountForm, { t }))
    check(formMarkup.includes('t:mail.accountPasswordField'), '[真实渲染] 新增账户的密码字段应标为「密码」')
    check(!formMarkup.includes('t:mail.accountPassword\b'), '[真实渲染] 新增账户不应显示「改密码」')
    check(
      formMarkup.includes('t:mail.accountPresetCustom') &&
        formMarkup.includes('t:mail.accountPresetGmail') &&
        formMarkup.includes('t:mail.accountPresetMicrosoft'),
      '[真实渲染] AccountForm 应展示自定义/Gmail/Microsoft 三个服务商预设页签',
    )

    const gmailAppMarkup = renderToStaticMarkup(
      h(views.AccountForm, { t, initialPreset: 'gmail', initialGmailAuthMode: 'app_password' }),
    )
    check(
      gmailAppMarkup.includes('t:mail.accountGmailAppPasswordLabel') &&
        gmailAppMarkup.includes('t:mail.accountGmailServerPresetSummary') &&
        gmailAppMarkup.includes('t:mail.accountShowAdvancedServer'),
      '[真实渲染] AccountForm Gmail 应用密码预设应显示 16 位密码指引与折叠高级服务器入口',
    )

    const gmailOAuthMarkup = renderToStaticMarkup(
      h(views.AccountForm, { t, initialPreset: 'gmail', initialGmailAuthMode: 'oauth2' }),
    )
    check(
      gmailOAuthMarkup.includes('t:mail.accountOAuthClientId') &&
        gmailOAuthMarkup.includes('t:mail.accountOAuthClientSecret') &&
        gmailOAuthMarkup.includes('t:mail.accountOAuthGoogleSignIn'),
      '[真实渲染] AccountForm Gmail OAuth 模式应显示 Client ID/Secret 与 Google 登录按钮',
    )

    const gmailOAuthRowMarkup = renderToStaticMarkup(
      h(views.AccountRow, {
        t,
        account: {
          id: 'acc_g_oauth',
          address: 'alice@gmail.com',
          provider: 'gmail',
          authType: 'oauth2',
          oauthConfig: { provider: 'google', clientId: 'gid-ui-1' },
          imapHost: 'imap.gmail.com',
          imapPort: 993,
          imapSecurity: 'ssl',
          hasCredential: true,
          signatureHtml: '',
        },
        onChanged: () => {},
      }),
    )
    check(
      gmailOAuthRowMarkup.includes('t:mail.accountBadgeGmailOAuth') &&
        gmailOAuthRowMarkup.includes('t:mail.accountReauthorize') &&
        !gmailOAuthRowMarkup.includes('>t:mail.accountPassword<'),
      '[真实渲染] OAuth2 账户卡片应显示 Gmail · OAuth 2.0 徽标并将改密码替换为重新授权按钮',
    )

    const gmailAppRowMarkup = renderToStaticMarkup(
      h(views.AccountRow, {
        t,
        account: {
          id: 'acc_g_app',
          address: 'bob@gmail.com',
          provider: 'gmail',
          authType: 'password',
          imapHost: 'imap.gmail.com',
          imapPort: 993,
          imapSecurity: 'ssl',
          hasCredential: true,
          signatureHtml: '',
        },
        onChanged: () => {},
      }),
    )
    check(
      gmailAppRowMarkup.includes('t:mail.accountBadgeGmailAppPassword') &&
        gmailAppRowMarkup.includes('t:mail.accountPassword'),
      '[真实渲染] Gmail 应用密码账户卡片应显示 Gmail · App Password 徽标并保留改密码按钮',
    )

    const msFormMarkup = renderToStaticMarkup(h(views.AccountForm, { t, initialPreset: 'microsoft' }))
    check(
      msFormMarkup.includes('data-microsoft-oauth-panel="true"') &&
        msFormMarkup.includes('t:mail.accountOAuthMsClientId') &&
        msFormMarkup.includes('t:mail.accountOAuthMsTenantId') &&
        msFormMarkup.includes('value="common"') &&
        msFormMarkup.includes('t:mail.accountOAuthMsSignIn'),
      '[真实渲染] AccountForm Microsoft 365 预设应显示 Entra ID Client ID、Tenant ID(common) 与 Microsoft 登录按钮',
    )

    const msGraphRowMarkup = renderToStaticMarkup(
      h(views.AccountRow, {
        t,
        account: {
          id: 'acc_ms_graph',
          address: 'carol@contoso.com',
          displayName: 'Carol M365',
          protocol: 'graph',
          provider: 'microsoft',
          authType: 'oauth2',
          oauthConfig: { provider: 'microsoft', clientId: 'ms-ui-cid-1', tenantId: 'common' },
          imapHost: '',
          imapPort: 0,
          imapSecurity: 'ssl',
          hasCredential: true,
          signatureHtml: '',
        },
        onChanged: () => {},
      }),
    )
    check(
      msGraphRowMarkup.includes('t:mail.accountBadgeMicrosoftOAuth') &&
        msGraphRowMarkup.includes('t:mail.accountGraphEndpoint') &&
        msGraphRowMarkup.includes('data-account-endpoint="graph"') &&
        !msGraphRowMarkup.includes(':0 ·') &&
        msGraphRowMarkup.includes('t:mail.accountReauthorize') &&
        !msGraphRowMarkup.includes('>t:mail.accountPassword<'),
      '[真实渲染] Microsoft Graph 账户卡片应显示 Graph 端点与 Microsoft 365 徽标、不显示 :0 且展示重新授权按钮',
    )

    // Sidebar 对 protocol === 'graph' 账户应正常渲染动态文件夹树与刷新入口（与 IMAP 一致）
    const graphPanelStatus = {
      ...statusPayload,
      accounts: [
        {
          id: 'acc_ms_graph',
          address: 'carol@contoso.com',
          displayName: 'Carol M365',
          protocol: 'graph',
          provider: 'microsoft',
          authType: 'oauth2',
          imapHost: '',
          imapPort: 0,
          imapSecurity: 'ssl',
          hasCredential: true,
        },
      ],
      foldersByAccount: {
        acc_ms_graph: [
          { name: 'INBOX', delimiter: '/', flags: [], remoteId: 'fid_inbox' },
          { name: 'Sent Items', delimiter: '/', flags: ['\\Sent'], remoteId: 'fid_sent' },
          { name: 'Deleted Items', delimiter: '/', flags: ['\\Trash'], remoteId: 'fid_trash' },
          { name: 'Projects/2026', delimiter: '/', flags: [], remoteId: 'fid_proj' },
        ],
      },
    }
    const graphSidebarMarkup = renderToStaticMarkup(
      h(views.LeftSidebar, { t, status: graphPanelStatus, tab: 'inbox', onRefreshFolders: () => {} }),
    )
    check(
      graphSidebarMarkup.includes('data-mail-other-folders="true"') &&
        graphSidebarMarkup.includes('Projects') &&
        graphSidebarMarkup.includes('2026') &&
        graphSidebarMarkup.includes('t:mail.refreshFolders'),
      '[真实渲染] Sidebar 应对 Microsoft Graph 账户渲染自定义文件夹树与刷新入口',
    )

    check(kbMarkup.includes('t:mail.kbViewByType') && kbMarkup.includes('t:mail.kbViewByFolder'), '[真实渲染] 知识库应显示按类型分类与文件夹视图并行切换器')
    check(kbMarkup.includes('t:mail.kbViewDetails') && kbMarkup.includes('t:mail.kbViewLarge') && kbMarkup.includes('t:mail.kbViewMedium') && kbMarkup.includes('t:mail.kbViewSmall'), '[真实渲染] 知识库右侧工具栏应支持详细信息与大/中/小图标 4 种视图切换')
    check(kbMarkup.includes('t:mail.kbAiCollab'), '[真实渲染] 知识库右侧工具栏应有 AI 协作按钮')
    check(kbMarkup.includes('t:mail.kbSelectAll'), '[真实渲染] 知识库右侧工具栏应有全选按钮')

    for (const key of ['kbSummaries', 'kbDocs', 'kbSheets', 'kbImages', 'kbCalendar', 'kbArchives', 'kbVideos', 'kbOther']) {
      check(kbMarkup.includes(`t:mail.${key}`), `[真实渲染] 知识库左侧类型切换缺少 ${key}`)
    }

    const kbFolderMarkup = renderToStaticMarkup(
      h(views.KnowledgeView, {
        t,
        status: statusPayload,
        initialViewMode: 'folder',
        initialFolders: [
          { id: 'kbf_1', name: '重点项目合同', parentId: '', itemCount: 1 },
          { id: 'kbf_1_sub', name: '补充协议', parentId: 'kbf_1', itemCount: 0 },
          { id: 'kbf_2', name: '财务发票', parentId: '', itemCount: 0 },
        ],
        initialFolderLinks: [{ folderId: 'kbf_1', itemKind: 'attachment', itemId: 'att_1' }],
        initialSummaries: [{ id: 'sum_1', subject: '周会纪要', category: '会议安排', summary: '要点', createdAt: '2026-12-01' }],
        initialAttachments: [{ id: 'att_1', filename: '合作协议.pdf', size: 4096, fetchedAt: '2026-12-01', subject: '合同', fromAddr: 'a@b.com' }],
      }),
    )
    check(kbFolderMarkup.includes('data-kb-folder-view="true"'), '[真实渲染] 知识库文件夹视图应正常渲染')
    check(kbFolderMarkup.includes('t:mail.kbFolderAll') && kbFolderMarkup.includes('t:mail.kbFolderUnfiled'), '[真实渲染] 文件夹视图应包含全部资料与未归类')
    check(kbFolderMarkup.includes('重点项目合同') && kbFolderMarkup.includes('财务发票') && kbFolderMarkup.includes('t:mail.clickToExpand'), '[真实渲染] 文件夹视图应列出自定义文件夹树并显示可展开子文件夹箭头')
    check(kbFolderMarkup.includes('t:mail.kbFolderCreate'), '[真实渲染] 文件夹视图应有新建文件夹控件')
    check(kbFolderMarkup.includes('t:mail.kbMoveTo'), '[真实渲染] 文件夹视图工具栏应有「移动至」按钮')
    check(kbFolderMarkup.includes('合作协议.pdf') && kbFolderMarkup.includes('周会纪要'), '[真实渲染] 文件夹视图应同时展示附件与总结')
    check(kbFolderMarkup.includes('draggable="true"'), '[真实渲染] 知识库条目应支持拖拽归类')

    // 知识库「按实体」聚合视图
    const kbEntityMarkup = renderToStaticMarkup(
      h(views.KnowledgeView, {
        t,
        status: statusPayload,
        initialViewMode: 'entity',
        initialEntities: [
          {
            id: 'ent_acme',
            kind: 'company',
            name: 'Acme Corp',
            aliases: ['Acme'],
            email: '',
            company: '',
            notes: '重点客户',
            messageCount: 3,
            summaryCount: 2,
          },
          {
            id: 'ent_alpha',
            kind: 'project',
            name: 'Project Alpha',
            aliases: [],
            email: '',
            company: 'Acme Corp',
            notes: '',
            messageCount: 2,
            summaryCount: 1,
          },
        ],
        initialEntityDetail: {
          entity: {
            id: 'ent_acme',
            kind: 'company',
            name: 'Acme Corp',
            aliases: ['Acme'],
            email: '',
            company: '',
            notes: '重点客户',
            messageCount: 3,
            summaryCount: 2,
          },
          summaries: [{ id: 'sum_1', subject: 'Q4 报价评审', category: '报价询价', summary: '双方确认价格区间', createdAt: '2026-12-10' }],
          messages: [{ id: 'msg_1', subject: 'Q4 报价评审', fromAddr: 'alice@acme.example', date: '2026-12-10', folder: 'INBOX' }],
          attachments: [{ id: 'att_1', filename: '报价表.xlsx', size: 8192, fetchedAt: '2026-12-10' }],
          contacts: [{ id: 'con_1', name: 'Alice', email: 'alice@acme.example', role: 'Sales' }],
        },
      }),
    )
    check(
      kbEntityMarkup.includes('data-kb-entity-view="true"') &&
        kbEntityMarkup.includes('data-kb-entity-tab="true"') &&
        kbEntityMarkup.includes('data-kb-entity-rebuild="true"') &&
        kbEntityMarkup.includes('data-kb-entity-detail="ent_acme"') &&
        kbEntityMarkup.includes('data-kb-entity-ai-btn="true"') &&
        kbEntityMarkup.includes('Acme Corp') &&
        kbEntityMarkup.includes('Project Alpha') &&
        kbEntityMarkup.includes('报价表.xlsx') &&
        kbEntityMarkup.includes('alice@acme.example'),
      '[真实渲染] 知识库按实体视角应展示公司/项目列表、重建按钮与跨邮件聚合详情',
    )

    // AI 卡片：上半内容 + 下半对话 + 三个动作
    const cardMarkup = renderToStaticMarkup(
      h(views.AiCard, { t, item: { id: 'i1', title: '示例事项', summary: '摘要' }, onAct: () => {} }),
    )
    for (const key of ['actDone', 'actLater', 'actDelete', 'cardPendingContent', 'cardChat', 'cardChatPlaceholder']) {
      check(cardMarkup.includes(`t:mail.${key}`), `[真实渲染] AI 卡片缺少 ${key}`)
    }

    // 顶栏精简：移除待跟进后不再展示 pendingAi 红标
    const busyTopBar = renderToStaticMarkup(
      h(views.TopBar, {
        t,
        status: { ...statusPayload, counters: { ...statusPayload.counters, pendingAi: 3 } },
        onRefresh: () => {},
      }),
    )
    check(!busyTopBar.includes('t:mail.pendingAi'), '[真实渲染] 删除待跟进后顶栏不应再显示 pendingAi 角标')

  return { baseMessage, twoAccounts, agentMarkup, historyMarkup }
}
