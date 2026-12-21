import {
  check,
  failures,
  fetchCalls,
  findButtonByText,
  flush,
  loadClient,
  makeFakeCtx,
  pendingEffects,
  reactShim,
  render,
  shimState,
  statusPayload,
  t,
  texts,
  walk,
} from './shared.mjs'

export /** 轻量 hooks 运行时仅覆盖真实 SSR 无法驱动的交互流转（effect 拉取、多选操作、角标同步、移动工具条、超时防清空）。 */
async function runInteractivePass() {
  const dictionaries = []
  const registrations = []
  const { module } = loadClient((name) => {
    if (name === 'react') return reactShim
    throw new Error(`未预期的外部模块: ${name}`)
  })
  module.apply(makeFakeCtx(dictionaries, registrations))
  const main = registrations.find((entry) => entry.options.name === 'main')
  const Panel = main.component

  let tree = render(reactShim.createElement(Panel, { t }))
  for (let pass = 0; pass < 8 && (pendingEffects.length > 0 || shimState.dirty); pass += 1) {
    for (const effect of pendingEffects.splice(0)) {
      try {
        effect()
      } catch (error) {
        failures.push(`effect 抛异常: ${error.message}`)
      }
    }
    await flush()
    await flush()
    tree = render(reactShim.createElement(Panel, { t }))
  }

  const inboxCall = fetchCalls.find((entry) => entry.url.includes('/messages'))
  check(Boolean(inboxCall), '收件箱应请求 /messages')
  check(
    Boolean(inboxCall) && inboxCall.body.includes('"folder":"INBOX"'),
    '收件箱请求必须限定 folder=INBOX（不带会把已发送也列出来）',
  )

  // 交互切 tab：点击设置并切到「系统状态」子分类
  const settingsButton = findButtonByText(tree, 't:mail.settings')
  check(Boolean(settingsButton), '找不到设置 tab 按钮')
  if (settingsButton) {
    settingsButton.props.onClick()
    for (let pass = 0; pass < 8 && (pendingEffects.length > 0 || shimState.dirty); pass += 1) {
      pendingEffects.splice(0).forEach((effect) => effect())
      await flush()
      tree = render(reactShim.createElement(Panel, { t }))
    }
    const statusCatBtn = findButtonByText(tree, 't:mail.settingsCatStatus')
    check(Boolean(statusCatBtn), '设置页应能找到「系统状态」分类按钮')
    if (statusCatBtn) {
      statusCatBtn.props.onClick()
      tree = render(reactShim.createElement(Panel, { t }))
      check(texts(tree).includes('C:\\data\\mail.db'), '设置页切到系统状态后应回显真实 db 路径')
    }
  }

  // 回归测试：待跟进多选点击「已处理」（含仅由待处理附件带入的事项）必须同时调用 /todo/set 与 /attachments/dismiss
  const TodoView = module.__test && module.__test.TodoView
  check(Boolean(TodoView), '未导出 TodoView，无法做多选已处理回归测试')
  if (TodoView) {
    let refreshed = 0
    const todoStatus = {
      ...statusPayload,
      accounts: [{ id: 'a1', address: 'me@example.com' }],
      todos: {
        pending: [
          { messageId: 'msg_100', accountId: 'a1', subject: '报价邮件', fromAddr: 'sales@b.com', date: '2026-12-03' },
        ],
      },
      attachments: {
        pending: [
          { id: 'att_99', messageId: 'msg_99', accountId: 'a1', filename: 'invite.ics', subject: '会议邀请', fromAddr: 'boss@b.com', size: 2300 },
          { id: 'att_100', messageId: 'msg_100', accountId: 'a1', filename: 'quote.pdf', subject: '报价邮件', fromAddr: 'sales@b.com', size: 4096 },
        ],
      },
    }
    const renderTodo = () =>
      render(reactShim.createElement(TodoView, { t, status: todoStatus, onRefresh: () => (refreshed += 1) }))

    let todoTree = renderTodo()
    const checkboxes = []
    walk(todoTree, (el) => {
      if (el.type === 'input' && el.props && el.props.type === 'checkbox' && typeof el.props.onChange === 'function') {
        checkboxes.push(el)
      }
    })
    check(checkboxes.length >= 2, `[待跟进多选] 应渲染全选与逐条复选框，实际 ${checkboxes.length}`)
    if (checkboxes.length > 0) {
      // 点击第 1 个复选框（全选）
      checkboxes[0].props.onChange()
      todoTree = renderTodo()
      const bulkDoneBtn = findButtonByText(todoTree, 't:mail.todoDone')
      check(Boolean(bulkDoneBtn) && !bulkDoneBtn.props.disabled, '[待跟进多选] 勾选后「已处理」按钮应可用')
      if (bulkDoneBtn && typeof bulkDoneBtn.props.onClick === 'function') {
        const beforeCount = fetchCalls.length
        await bulkDoneBtn.props.onClick()
        const newCalls = fetchCalls.slice(beforeCount)
        const calledTodo99 = newCalls.some((c) => c.url.includes('/todo/set') && c.body.includes('"msg_99"'))
        const calledTodo100 = newCalls.some((c) => c.url.includes('/todo/set') && c.body.includes('"msg_100"'))
        const dismissed99 = newCalls.some((c) => c.url.includes('/attachments/dismiss') && c.body.includes('"att_99"'))
        const dismissed100 = newCalls.some((c) => c.url.includes('/attachments/dismiss') && c.body.includes('"att_100"'))
        check(calledTodo99 && calledTodo100, '[待跟进多选] 批量已处理应调用 /todo/set 处理所选邮件')
        check(dismissed99 && dismissed100, '[待跟进多选] 批量已处理必须同时调用 /attachments/dismiss 清理挂在邮件下的待处理附件')
        check(refreshed === 1, `[待跟进多选] 批量已处理完成后应触发 onRefresh，实际 ${refreshed}`)
      }
    }
  }

  // 回归测试：收件箱打开未读邮件 / 多选标为已读 / 多选标为未读，均应立刻同步插件左侧栏收件箱角标与 DSH 左侧栏邮箱角标
  const InboxView = module.__test && module.__test.InboxView
  const LeftSidebar = module.__test && module.__test.LeftSidebar
  const createBadgeStore = module.__test && module.__test.createBadgeStore
  check(Boolean(InboxView && LeftSidebar && createBadgeStore), '未导出 InboxView / LeftSidebar / createBadgeStore')
  if (InboxView && LeftSidebar && createBadgeStore) {
    const prevFetch = globalThis.fetch
    let serverMessages = [
      { id: 'm_unread_1', subject: '待读报价', fromAddr: 'boss@b.com', date: '2026-12-04T08:00:00Z', seen: false },
    ]
    let unreadCounter = 1
    let refreshCalls = 0
    const deltas = []
    const badgeStore = createBadgeStore()
    badgeStore.setCount(unreadCounter)

    const currentStatus = () => ({
      ...statusPayload,
      accounts: [{ id: 'a1', address: 'me@example.com' }],
      todos: { pending: [] },
      attachments: { pending: [] },
      counters: { ...statusPayload.counters, messages: serverMessages.length, unread: unreadCounter },
    })

    const applyDelta = (delta) => {
      deltas.push(delta)
      unreadCounter = Math.max(0, unreadCounter + delta)
      badgeStore.setCount(unreadCounter)
    }

    const onRefresh = async () => {
      refreshCalls += 1
      unreadCounter = serverMessages.filter((m) => m.seen === false).length
      badgeStore.setCount(unreadCounter)
    }

    globalThis.fetch = async (url, init) => {
      const u = String(url)
      const bodyStr = init && init.body ? String(init.body) : ''
      fetchCalls.push({ url: u, body: bodyStr })
      if (u.endsWith('/messages')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { messages: serverMessages.map((m) => ({ ...m })) } }) }
      }
      if (u.endsWith('/message')) {
        const parsed = bodyStr ? JSON.parse(bodyStr) : {}
        const found = serverMessages.find((m) => m.id === parsed.id) || serverMessages[0]
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { ...found, text: 'hello' } }) }
      }
      if (u.endsWith('/messages/read')) {
        const parsed = bodyStr ? JSON.parse(bodyStr) : {}
        serverMessages = serverMessages.map((m) => (m.id === parsed.id ? { ...m, seen: true } : m))
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { seen: true, remote: true } }) }
      }
      if (u.endsWith('/messages/seen')) {
        const parsed = bodyStr ? JSON.parse(bodyStr) : {}
        const idSet = new Set(parsed.ids || [])
        serverMessages = serverMessages.map((m) => (idSet.has(m.id) ? { ...m, seen: Boolean(parsed.seen) } : m))
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { updated: idSet.size, skipped: 0, remote: true } }) }
      }
      if (u.endsWith('/folders')) {
        const parsed = bodyStr ? JSON.parse(bodyStr) : {}
        if (!parsed.accountId) {
          return { ok: false, status: 400, json: async () => ({ ok: false, message: 'accountId is required' }) }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: {
              folders: [
                { name: '[Gmail]', delimiter: '/', flags: ['\\Noselect'] },
                { name: 'INBOX', delimiter: '/', flags: [] },
                { name: 'Archive', delimiter: '/', flags: [] },
                { name: '已发送', delimiter: '/', flags: ['\\Sent'] },
              ],
            },
          }),
        }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: currentStatus() }) }
    }

    try {
      const renderInbox = () =>
        render(
          reactShim.createElement(InboxView, {
            t,
            status: currentStatus(),
            onRefresh,
            onAdjustUnread: applyDelta,
            accountId: null,
          }),
        )

      let inboxTree = renderInbox()
      for (let pass = 0; pass < 6 && (pendingEffects.length > 0 || shimState.dirty); pass += 1) {
        pendingEffects.splice(0).forEach((effect) => effect())
        await flush()
        await flush()
        inboxTree = renderInbox()
      }

      // 1) 点击打开未读邮件 → 立刻标为已读并把两个角标归零
      const mailBtn = findButtonByText(inboxTree, '待读报价')
      check(Boolean(mailBtn), '[收件箱角标] 应渲染未读邮件行')
      if (mailBtn && typeof mailBtn.props.onClick === 'function') {
        await mailBtn.props.onClick()
        inboxTree = renderInbox()
        check(deltas[0] === -1, `[收件箱角标] 打开未读邮件应立刻乐观扣减未读数 -1，实际 ${deltas[0]}`)
        check(refreshCalls >= 1, `[收件箱角标] 打开未读邮件后应触发 onRefresh，实际 ${refreshCalls}`)
        check(badgeStore.getSnapshot() === 0, `[收件箱角标] 所有未读变已读后 DSH 侧栏角标应为 0，实际 ${badgeStore.getSnapshot()}`)
        const sidebarAfterRead = render(reactShim.createElement(LeftSidebar, { t, status: currentStatus(), tab: 'inbox' }))
        const inboxNavAfterRead = findButtonByText(sidebarAfterRead, 't:mail.inbox')
        check(
          Boolean(inboxNavAfterRead) && !texts(inboxNavAfterRead).includes('1'),
          '[收件箱角标] 所有未读变已读后插件左侧栏收件箱角标应消失',
        )
      }

      // 2) 勾选已读邮件 → 点击「标为未读」→ 两个角标立刻涨回 1
      const cbs1 = []
      walk(inboxTree, (el) => {
        if (el.type === 'input' && el.props && el.props.type === 'checkbox' && typeof el.props.onChange === 'function') {
          cbs1.push(el)
        }
      })
      check(cbs1.length >= 2, `[收件箱角标] 应渲染复选框，实际 ${cbs1.length}`)
      if (cbs1.length > 0) {
        cbs1[0].props.onChange()
        inboxTree = renderInbox()
        const markUnreadBtn = findButtonByText(inboxTree, 't:mail.markUnread')
        check(Boolean(markUnreadBtn) && !markUnreadBtn.props.disabled, '[收件箱角标] 勾选后「标为未读」按钮应可用')
        if (markUnreadBtn) {
          const prevRefreshes = refreshCalls
          await markUnreadBtn.props.onClick()
          inboxTree = renderInbox()
          check(deltas.includes(1), `[收件箱角标] 标为未读应立刻乐观增加未读数 +1，实际 ${JSON.stringify(deltas)}`)
          check(refreshCalls > prevRefreshes, '[收件箱角标] 标为未读完成后应触发 onRefresh')
          check(badgeStore.getSnapshot() === 1, `[收件箱角标] 标为未读后 DSH 侧栏角标应为 1，实际 ${badgeStore.getSnapshot()}`)
          const sidebarAfterUnread = render(reactShim.createElement(LeftSidebar, { t, status: currentStatus(), tab: 'inbox' }))
          const inboxNavAfterUnread = findButtonByText(sidebarAfterUnread, 't:mail.inbox')
          check(
            Boolean(inboxNavAfterUnread) && texts(inboxNavAfterUnread).includes('1'),
            '[收件箱角标] 标为未读后插件左侧栏收件箱角标应显示 1',
          )
        }
      }

      // 3) 再勾选未读邮件 → 点击「标为已读」→ 两个角标再次立刻归零
      const cbs2 = []
      walk(inboxTree, (el) => {
        if (el.type === 'input' && el.props && el.props.type === 'checkbox' && typeof el.props.onChange === 'function') {
          cbs2.push(el)
        }
      })
      if (cbs2.length > 0) {
        cbs2[0].props.onChange()
        inboxTree = renderInbox()
        const markReadBtn = findButtonByText(inboxTree, 't:mail.markRead')
        check(Boolean(markReadBtn) && !markReadBtn.props.disabled, '[收件箱角标] 勾选后「标为已读」按钮应可用')
        if (markReadBtn) {
          const prevRefreshes = refreshCalls
          await markReadBtn.props.onClick()
          check(refreshCalls > prevRefreshes, '[收件箱角标] 批量标为已读完成后应触发 onRefresh')
          check(badgeStore.getSnapshot() === 0, `[收件箱角标] 批量标为已读后 DSH 侧栏角标应归零，实际 ${badgeStore.getSnapshot()}`)
        }
      }

      // 4) 移动模式：全部账户下应加载真实服务器文件夹（排除 \Noselect），点击「移动到…」整排替换为「下拉框+移动+取消（仅 1 个取消）」，点取消返回正常菜单且保留勾选
      inboxTree = renderInbox()
      const cbs3 = []
      walk(inboxTree, (el) => {
        if (el.type === 'input' && el.props && el.props.type === 'checkbox' && typeof el.props.onChange === 'function') {
          cbs3.push(el)
        }
      })
      if (cbs3.length > 0) {
        cbs3[0].props.onChange()
        inboxTree = renderInbox()
        const moveTrigger = findButtonByText(inboxTree, 't:mail.moveTo')
        check(Boolean(moveTrigger) && !moveTrigger.props.disabled, '[移动菜单] 勾选邮件后「移动到…」按钮应可用')
        if (moveTrigger) {
          moveTrigger.props.onClick()
          inboxTree = renderInbox()
          let moveSelect = null
          const cancelButtons = []
          let hasMarkReadInMove = false
          let hasMoveBar = false
          walk(inboxTree, (el) => {
            if (el.props && el.props['data-mail-move-bar'] === 'true') hasMoveBar = true
            if (el.type === 'select' && el.props && el.props['data-mail-move-select'] === 'true') moveSelect = el
            if (el.type === 'button' && texts(el).includes('t:mail.cancel')) cancelButtons.push(el)
            if (el.type === 'button' && texts(el).includes('t:mail.markRead')) hasMarkReadInMove = true
          })
          const optionValues = []
          if (moveSelect) {
            walk(moveSelect, (el) => {
              if (el.type === 'option' && el.props) optionValues.push(el.props.value)
            })
          }
          check(hasMoveBar, '[移动菜单] 点击「移动到…」后应切换到专用移动工具条')
          check(
            optionValues.includes('INBOX') && optionValues.includes('Archive') && optionValues.includes('已发送') && !optionValues.includes('[Gmail]'),
            `[移动菜单] 全部账户模式下应拉取并解析真实可移动文件夹（排除 \\Noselect），实际 ${JSON.stringify(optionValues)}`,
          )
          check(cancelButtons.length === 1, `[移动菜单] 移动工具条中只能有 1 个取消按钮，实际 ${cancelButtons.length}`)
          check(!hasMarkReadInMove, '[移动菜单] 进入移动模式后应隐藏原正常工具条按钮（标为已读等）')
          if (cancelButtons.length === 1 && typeof cancelButtons[0].props.onClick === 'function') {
            cancelButtons[0].props.onClick()
            inboxTree = renderInbox()
            const restoredMarkRead = findButtonByText(inboxTree, 't:mail.markRead')
            check(Boolean(restoredMarkRead) && !restoredMarkRead.props.disabled, '[移动菜单] 点击取消后应返回正常工具条且保留已勾选邮件')
          }
        }
      }

      // 4) 模拟同步期间 /messages 瞬时失败：界面已加载的邮件绝不能被清空消失
      const okFetch = globalThis.fetch
      globalThis.fetch = async (url, init) => {
        if (String(url).endsWith('/messages')) {
          return { ok: false, status: 504, json: async () => ({ ok: false, error: { message: 'timeout' } }) }
        }
        return okFetch(url, init)
      }
      inboxTree = render(
        reactShim.createElement(InboxView, {
          t,
          status: currentStatus(),
          onRefresh,
          onAdjustUnread: applyDelta,
          syncTick: 1,
          accountId: null,
        }),
      )
      for (let pass = 0; pass < 4 && (pendingEffects.length > 0 || shimState.dirty); pass += 1) {
        pendingEffects.splice(0).forEach((effect) => effect())
        await flush()
        await flush()
        inboxTree = render(
          reactShim.createElement(InboxView, {
            t,
            status: currentStatus(),
            onRefresh,
            onAdjustUnread: applyDelta,
            syncTick: 1,
            accountId: null,
          }),
        )
      }
      check(
        Boolean(findButtonByText(inboxTree, '待读报价')),
        '[收件箱同步稳定性] /messages 瞬时失败或超时时，已加载邮件不得被清空消失',
      )
    } finally {
      globalThis.fetch = prevFetch
    }
  }

  // 回归测试：会议邀请卡片点击「接受」必须携带 X-DSH-Mail-UI: 1 请求头调用 /calendar/invites/rsvp
  const MeetingInviteCard = module.__test && module.__test.MeetingInviteCard
  check(Boolean(MeetingInviteCard), '未导出 MeetingInviteCard，无法校验 RSVP 直发请求头')
  if (MeetingInviteCard) {
    const prevFetch = globalThis.fetch
    let capturedRsvp = null
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      if (u.endsWith('/calendar/invites/rsvp')) {
        capturedRsvp = { url: u, headers: (init && init.headers) || {}, body: init && init.body ? JSON.parse(String(init.body)) : {} }
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { sent: true, event: { id: 'ev_rsvp_1' } } }) }
      }
      return prevFetch(url, init)
    }
    try {
      const renderInvite = () =>
        render(
          reactShim.createElement(MeetingInviteCard, {
            t,
            message: { id: 'm_inv_1' },
            initialInvites: [
              {
                id: 'inv_rsvp_1',
                uid: 'uid-rsvp-1',
                method: 'REQUEST',
                title: '季度复盘',
                startAt: '2026-12-12T02:00:00Z',
                endAt: '2026-12-12T03:00:00Z',
              },
            ],
          }),
        )
      let inviteTree = renderInvite()
      for (let pass = 0; pass < 3 && (pendingEffects.length > 0 || shimState.dirty); pass += 1) {
        pendingEffects.splice(0).forEach((effect) => effect())
        await flush()
        inviteTree = renderInvite()
      }
      const acceptBtn = findButtonByText(inviteTree, 't:mail.calInviteAccept')
      check(Boolean(acceptBtn), '[会议邀请交互] 应渲染「接受」按钮')
      if (acceptBtn && typeof acceptBtn.props.onClick === 'function') {
        await acceptBtn.props.onClick()
        check(
          Boolean(capturedRsvp) &&
            capturedRsvp.headers['X-DSH-Mail-UI'] === '1' &&
            capturedRsvp.body.inviteId === 'inv_rsvp_1' &&
            capturedRsvp.body.status === 'accepted',
          `[会议邀请交互] 点击接受必须带 X-DSH-Mail-UI: 1 调 /calendar/invites/rsvp，实际 ${JSON.stringify(capturedRsvp)}`,
        )
      }
    } finally {
      globalThis.fetch = prevFetch
    }
  }

  // 回归测试：草稿箱删除（单删 + 批量删）必须传 permanent: true；失败时必须关闭确认弹窗并在 banner 中展示错误，不得静默吞错
  const DraftsMailView = module.__test && module.__test.DraftsMailView
  check(Boolean(DraftsMailView), '未导出 DraftsMailView，无法校验草稿箱删除回归')
  if (DraftsMailView) {
    const prevFetch = globalThis.fetch
    let failServerDelete = true
    let serverDrafts = [
      {
        id: 'm_draft_1',
        accountId: 'a1',
        folder: 'Drafts',
        subject: '远端草稿',
        fromAddr: 'me@example.com',
        toAddr: 'bob@example.com',
        date: '2026-12-20T10:00:00Z',
        seen: true,
      },
    ]
    let localDrafts = [
      {
        id: 'd_local_1',
        accountId: 'a1',
        subject: '本地草稿',
        to: 'alice@example.com',
        updatedAt: '2026-12-20T10:05:00Z',
      },
    ]
    const deleteCalls = []
    const removeDraftCalls = []

    const draftsStatus = {
      ...statusPayload,
      accounts: [{ id: 'a1', address: 'me@example.com', enabled: true }],
      counters: { ...statusPayload.counters, accounts: 1, drafts: 1 },
    }

    globalThis.fetch = async (url, init) => {
      const u = String(url)
      const parsed = init && init.body ? JSON.parse(String(init.body)) : {}
      if (u.endsWith('/folders')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: {
              folders: [
                { name: 'INBOX', delimiter: '/', flags: [] },
                { name: 'Drafts', delimiter: '/', flags: ['\\Drafts'] },
                { name: 'Trash', delimiter: '/', flags: ['\\Trash'] },
              ],
            },
          }),
        }
      }
      if (u.endsWith('/messages')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { messages: serverDrafts.map((m) => ({ ...m })) } }) }
      }
      if (u.endsWith('/drafts')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { drafts: localDrafts.map((d) => ({ ...d })) } }) }
      }
      if (u.endsWith('/message')) {
        const found = serverDrafts.find((m) => m.id === parsed.id) || serverDrafts[0]
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { ...found, text: 'draft body' } }) }
      }
      if (u.endsWith('/messages/delete')) {
        deleteCalls.push(parsed)
        if (failServerDelete) {
          return { ok: false, status: 500, json: async () => ({ ok: false, message: 'server delete rejected' }) }
        }
        serverDrafts = serverDrafts.filter((m) => m.id !== parsed.id)
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { deleted: true, trashed: false } }) }
      }
      if (u.endsWith('/drafts/remove')) {
        removeDraftCalls.push(parsed)
        localDrafts = localDrafts.filter((d) => d.id !== parsed.id)
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { removed: true } }) }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: {} }) }
    }

    const findButtonsByText = (node, label) => {
      const out = []
      walk(node, (el) => {
        if (el.type !== 'button') return
        const own = (el.children ?? []).filter((child) => typeof child === 'string')
        if (own.includes(label) || texts(el).includes(label)) out.push(el)
      })
      return out
    }
    const findByProp = (node, propKey, propVal) => {
      let found = null
      walk(node, (el) => {
        if (!found && el.props && el.props[propKey] === propVal) found = el
      })
      return found
    }

    try {
      const renderDrafts = () =>
        render(
          reactShim.createElement(DraftsMailView, {
            t,
            status: draftsStatus,
            onRefresh: () => {},
            accountId: 'a1',
          }),
        )

      let draftsTree = renderDrafts()
      for (let pass = 0; pass < 6 && (pendingEffects.length > 0 || shimState.dirty); pass += 1) {
        pendingEffects.splice(0).forEach((effect) => effect())
        await flush()
        await flush()
        draftsTree = renderDrafts()
      }

      // 1) 选中远端草稿并点击详情页的「删除」→ 弹出确认框
      const draftRow = findButtonByText(draftsTree, '远端草稿')
      check(Boolean(draftRow), '[草稿箱删除] 应渲染远端草稿行')
      if (draftRow && typeof draftRow.props.onClick === 'function') {
        await draftRow.props.onClick()
        draftsTree = renderDrafts()
      }
      const enabledDeleteBtns = findButtonsByText(draftsTree, 't:mail.deleteMail').filter((b) => !b.props.disabled)
      check(enabledDeleteBtns.length >= 1, '[草稿箱删除] 选中远端草稿后详情区应有可点击的删除按钮')
      if (enabledDeleteBtns.length > 0) {
        enabledDeleteBtns[enabledDeleteBtns.length - 1].props.onClick()
        draftsTree = renderDrafts()
      }
      const dialogBeforeConfirm = findByProp(draftsTree, 'role', 'dialog')
      check(
        Boolean(dialogBeforeConfirm) && texts(dialogBeforeConfirm).some((s) => s.includes('t:mail.confirmDeleteServerDraftBody')),
        '[草稿箱删除] 删除远端草稿应弹出专用草稿删除确认框',
      )

      // 2) 服务端删除失败：必须带 permanent: true、关闭确认框，并通过 [data-folder-note="true"] 展示错误
      const confirmBtn = findButtonByText(draftsTree, 't:mail.deleteConfirm')
      check(Boolean(confirmBtn), '[草稿箱删除] 确认弹窗应有确认删除按钮')
      if (confirmBtn && typeof confirmBtn.props.onClick === 'function') {
        await confirmBtn.props.onClick()
        draftsTree = renderDrafts()
      }
      check(
        deleteCalls.length === 1 && deleteCalls[0].id === 'm_draft_1' && deleteCalls[0].permanent === true,
        `[草稿箱删除] 单删远端草稿必须传 permanent: true，实际 ${JSON.stringify(deleteCalls)}`,
      )
      check(
        !findByProp(draftsTree, 'role', 'dialog'),
        '[草稿箱删除] 删除失败后必须关闭 ConfirmDialog，不得继续遮挡错误提示',
      )
      const noteBanner = findByProp(draftsTree, 'data-folder-note', 'true')
      check(
        Boolean(noteBanner) && texts(noteBanner).some((s) => s.includes('server delete rejected')),
        '[草稿箱删除] 删除失败后必须在 [data-folder-note="true"] 横幅中展示错误详情',
      )
      if (noteBanner) {
        const dismissBtn = findButtonByText(noteBanner, '×')
        check(Boolean(dismissBtn), '[草稿箱删除] 错误横幅应有关闭按钮')
        if (dismissBtn && typeof dismissBtn.props.onClick === 'function') {
          dismissBtn.props.onClick()
          draftsTree = renderDrafts()
          check(!findByProp(draftsTree, 'data-folder-note', 'true'), '[草稿箱删除] 点击关闭后错误横幅应消失')
        }
      }

      // 3) 批量全选本地草稿 + 远端草稿，点击工具栏删除：本地删成功、远端删失败时必须展示失败提示，不得静默吞错
      const cbs = []
      walk(draftsTree, (el) => {
        if (el.type === 'input' && el.props && el.props.type === 'checkbox' && typeof el.props.onChange === 'function') {
          cbs.push(el)
        }
      })
      check(cbs.length >= 3, `[草稿箱批量删除] 应渲染全选 + 2 条草稿共 3 个复选框，实际 ${cbs.length}`)
      if (cbs.length > 0) {
        cbs[0].props.onChange()
        draftsTree = renderDrafts()
      }
      const bulkDeleteBtn = findButtonsByText(draftsTree, 't:mail.deleteMail')[0]
      check(Boolean(bulkDeleteBtn) && !bulkDeleteBtn.props.disabled, '[草稿箱批量删除] 勾选后工具栏删除按钮应可用')
      if (bulkDeleteBtn && typeof bulkDeleteBtn.props.onClick === 'function') {
        await bulkDeleteBtn.props.onClick()
        draftsTree = renderDrafts()
      }
      check(
        removeDraftCalls.some((c) => c.id === 'd_local_1'),
        `[草稿箱批量删除] 应调用 /drafts/remove 删除本地草稿，实际 ${JSON.stringify(removeDraftCalls)}`,
      )
      check(
        deleteCalls.length === 2 && deleteCalls[1].id === 'm_draft_1' && deleteCalls[1].permanent === true,
        `[草稿箱批量删除] 批量删除远端草稿必须传 permanent: true，实际 ${JSON.stringify(deleteCalls)}`,
      )
      const bulkNote = findByProp(draftsTree, 'data-folder-note', 'true')
      check(
        Boolean(bulkNote) &&
          texts(bulkNote).some((s) => s.includes('t:mail.bulkDeleteFailed') && s.includes('server delete rejected')),
        '[草稿箱批量删除] 部分删除失败时必须展示 bulkDeleteFailed 错误横幅而非静默吞错',
      )

      // 4) 服务端删除恢复正常后，单删远端草稿应成功并从列表移除
      failServerDelete = false
      const enabledDeleteBtns2 = findButtonsByText(draftsTree, 't:mail.deleteMail').filter((b) => !b.props.disabled)
      if (enabledDeleteBtns2.length > 0) {
        enabledDeleteBtns2[enabledDeleteBtns2.length - 1].props.onClick()
        draftsTree = renderDrafts()
      }
      const confirmBtn2 = findButtonByText(draftsTree, 't:mail.deleteConfirm')
      if (confirmBtn2 && typeof confirmBtn2.props.onClick === 'function') {
        await confirmBtn2.props.onClick()
        draftsTree = renderDrafts()
      }
      check(
        !findButtonByText(draftsTree, '远端草稿'),
        '[草稿箱删除] 删除成功后远端草稿应从列表移除',
      )
    } finally {
      globalThis.fetch = prevFetch
    }
  }
}
