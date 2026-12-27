import {
  React,
  check,
  loadClient,
  renderToStaticMarkup,
  source,
  t,
} from './shared.mjs'

export async function runNativeConversationPass() {
  const { module: mod } = loadClient((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected require(${name})`)
  })
  const h = React.createElement
  const views = mod.__test

  // 1) 验证 apply(ctx) 在 sessions + uiSession + uiConversation 就绪时注册原生嵌入式槽位，且 main 声明 root 级子槽位
  const registeredSlots = []
  const registeredInjects = []
  const openedWorkspaces = []
  let nativeScopeDisposed = false
  const mockApplyCtx = {
    locale: { bind: () => (k) => `t:${k}`, register: () => () => {} },
    effect: () => () => {},
    get: (k) =>
      k === 'uiWorkspace'
        ? {
            openWorkspace: async (wsId, adopt, opts) => {
              openedWorkspaces.push({ wsId, adopt, opts })
            },
          }
        : undefined,
    slots: {
      inject: (name, fn) => {
        registeredInjects.push(name)
        const d = fn()
        return typeof d === 'function' ? d : () => {}
      },
      register: (opts, Comp) => {
        registeredSlots.push({ opts, Comp })
        return () => {}
      },
    },
    inject: (deps, cb) => {
      if (Array.isArray(deps) && deps.includes('uiConversation') && typeof cb === 'function') {
        cb({
          slots: mockApplyCtx.slots,
          get: (k) => mockApplyCtx.get(k),
          effect: (fn) => {
            const cleanup = fn()
            return () => {
              nativeScopeDisposed = true
              if (typeof cleanup === 'function') cleanup()
            }
          },
        })
      }
    },
  }
  mod.apply(mockApplyCtx)
  const mainSlot = registeredSlots.find((s) => s.opts && s.opts.name === 'main')
  const hostSlot = registeredSlots.find((s) => s.opts && s.opts.name === 'mail.agent.host')
  const convSlot = registeredSlots.find((s) => s.opts && s.opts.name === 'mail.agent.conversation')
  const dockSlot = registeredSlots.find((s) => s.opts && s.opts.name === 'conversation.input.dock')
  check(
    mainSlot && mainSlot.opts.children && mainSlot.opts.children['mail.agent.host']?.scope === 'root',
    '[原生嵌入] main 面板应声明 root 作用域子槽位 mail.agent.host（兼容无 uiSession 的旧版宿主）',
  )
  check(
    hostSlot && hostSlot.opts.children && hostSlot.opts.children['mail.agent.conversation']?.scope === 'session',
    '[原生嵌入] mail.agent.host 应声明 session 作用域子槽位 mail.agent.conversation 以获取 SessionProvider',
  )
  check(Boolean(convSlot), '[原生嵌入] 应注册 mail.agent.conversation 槽位组件')
  await convSlot.opts.inject().openWorkspace('ws_mail_1', 'adopt')
  check(
    openedWorkspaces.length === 1 &&
      openedWorkspaces[0].wsId === 'ws_mail_1' &&
      openedWorkspaces[0].adopt === 'adopt' &&
      openedWorkspaces[0].opts?.agentPreset === 'standard',
    `[DSH rc.3] openWorkspace 应透传第 3 参 { agentPreset: 'standard' }，实际 ${JSON.stringify(openedWorkspaces)}`,
  )
  check(
    Boolean(dockSlot && dockSlot.opts.id === 'dsh-mail-suggestions'),
    '[原生嵌入] 应在 DSH 原生 conversation.input.dock 注册悬浮建议泡泡（id=dsh-mail-suggestions）',
  )
  check(!nativeScopeDisposed, '[原生嵌入] 活跃期内不应提前释放原生作用域')

  // 2) 单一可复用隐藏空白槽位 + 晋升绑定生命周期验证
  let createCalls = 0
  const activeRetains = new Map()
  const retainRecords = []
  const renamedTitles = []
  const selectedModels = []
  const syncedContexts = []
  const boundContacts = []
  const sentPrompts = []
  const sessionBlankFlags = new Map()

  const makeRef = (sid, source, facets) => {
    let released = false
    activeRetains.set(sid, (activeRetains.get(sid) || 0) + 1)
    retainRecords.push({ sid, source, facets })
    const binding = {
      session: {
        getSnapshot: () => ({
          blank: sessionBlankFlags.get(sid) !== false,
          promptAttempted: sessionBlankFlags.get(sid) === false,
          running: false,
          removed: false,
          openState: 'open',
        }),
        subscribe: () => () => {},
        rename: async (title) => {
          renamedTitles.push({ sid, title })
        },
        prompt: async (parts) => {
          sessionBlankFlags.set(sid, false)
          sentPrompts.push({ sid, parts })
        },
      },
      eventSource: {
        getSnapshot: () => ({ events: [] }),
        subscribe: () => () => {},
      },
    }
    return {
      sessionId: sid,
      binding,
      ready: Promise.resolve(binding),
      release() {
        if (released) return
        released = true
        activeRetains.set(sid, Math.max(0, (activeRetains.get(sid) || 1) - 1))
      },
    }
  }

  const fakeSessions = {
    list: {
      getSnapshot: () => {
        const byId = {}
        for (const [sid, isBlank] of sessionBlankFlags.entries()) {
          byId[sid] = { id: sid, blank: isBlank }
        }
        return { phase: 'ready', byId }
      },
    },
    create: async () => {
      createCalls += 1
      const sid = `sess_blank_${createCalls}`
      sessionBlankFlags.set(sid, true)
      return sid
    },
    retain: (sid, opts) => makeRef(sid, opts && opts.source, opts && opts.facets),
    using: async (sid, opts, fn) => {
      const r = makeRef(sid, opts && opts.source, opts && opts.facets)
      try {
        return await fn(r)
      } finally {
        r.release()
      }
    },
  }

  const dockStore = views.createMailDockStore()
  const nativeCtx = {
    get(key) {
      if (key === 'sessions') return fakeSessions
      if (key === 'remote:session') {
        return {
          selectModel: async (payload) => {
            selectedModels.push(payload)
            return { ok: true, value: { selected: payload } }
          },
        }
      }
      return undefined
    },
  }

  const prevFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const path = String(url)
    const body = init && init.body ? JSON.parse(String(init.body)) : {}
    if (path.endsWith('/config/workspace')) {
      return { ok: true, json: async () => ({ ok: true, value: { workspaceId: 'ws_mail', path: '/mail' } }) }
    }
    if (path.endsWith('/sessions/context')) {
      syncedContexts.push(body)
      return { ok: true, json: async () => ({ ok: true, value: { sessionId: body.sessionId, active: true } }) }
    }
    if (path.endsWith('/sessions/bind')) {
      boundContacts.push(body)
      return { ok: true, json: async () => ({ ok: true, value: { ok: true } }) }
    }
    if (path.endsWith('/attachments')) {
      return { ok: true, json: async () => ({ ok: true, value: { attachments: [] } }) }
    }
    return { ok: true, json: async () => ({ ok: true, value: {} }) }
  }

  try {
    const actions = views.createHostActions(nativeCtx, views.createBadgeStore(), dockStore)
    check(actions.canNativeConversation === false, '[原生嵌入] nativeReady 未就绪前 canNativeConversation 应为 false（安全降级）')
    actions.markNativeReady(true)
    check(actions.canNativeConversation === true, '[原生嵌入] nativeReady 就绪且 sessions 完整时 canNativeConversation 应为 true')

    // 首次获取空白槽位：创建 1 次，source 为 dsh-mail-blank（非 mainView），含 conversation facet，并预选默认模型
    const blank1 = await actions.acquireBlankSession({ provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' })
    check(blank1 && blank1.sessionId === 'sess_blank_1' && createCalls === 1, '[空白槽位] 首次获取应创建 1 个空白槽位')
    check(
      retainRecords[0] &&
        retainRecords[0].source === 'dsh-mail-blank' &&
        retainRecords[0].facets &&
        retainRecords[0].facets.conversation === true,
      '[空白槽位] 留存 source 必须为非 mainView（dsh-mail-blank）且携带 conversation facet，确保不在左侧边栏显示',
    )
    check(
      selectedModels.length === 1 && selectedModels[0].sessionId === 'sess_blank_1' && selectedModels[0].reasoningEffort === 'high',
      '[空白槽位] 应为新建空白槽位预选插件默认模型与推理深度',
    )

    // 切到另一封未对话邮件：直接复用同一个空白槽位，不新建 Session！
    const blankReuse = await actions.acquireBlankSession({ provider: 'deepseek', model: 'deepseek-reasoner' })
    check(
      blankReuse && blankReuse.sessionId === 'sess_blank_1' && createCalls === 1,
      `[空白槽位] 切换未对话邮件应复用同一空白槽位，期望 createCalls=1，实际 ${createCalls}`,
    )

    // 同步当前邮件上下文到宿主
    await actions.syncSessionContext('sess_blank_1', {
      kind: 'message',
      messageId: 'msg_native_1',
      subject: '测试主题',
      fromAddr: 'bob@example.com',
    })
    check(
      syncedContexts.length === 1 && syncedContexts[0].sessionId === 'sess_blank_1' && syncedContexts[0].messageId === 'msg_native_1',
      '[原生上下文] syncSessionContext 应把当前邮件上下文同步到 /sessions/context',
    )

    // 发送首条消息后晋升：先用 dsh-mail-inline 留存再释放 dsh-mail-blank，保证引用计数不归零
    let refDroppedToZero = false
    const origRelease = blank1.ref.release.bind(blank1.ref)
    blank1.ref.release = () => {
      origRelease()
      if ((activeRetains.get('sess_blank_1') || 0) <= 0) refDroppedToZero = true
    }
    const warmHandle = await actions.promoteBlankSession('sess_blank_1', {
      messageKey: 'msg_native_1',
      email: 'bob@example.com',
      accountId: 'acc_1',
      title: '邮件：测试主题',
    })
    await new Promise((r) => setTimeout(r, 10))
    check(!refDroppedToZero && (activeRetains.get('sess_blank_1') || 0) >= 1, '[空白槽位晋升] 晋升过程中会话引用计数不应归零断链')
    check(
      warmHandle && warmHandle.ref && actions.getRememberedSession({ messageKey: 'msg_native_1', email: 'bob@example.com', accountId: 'acc_1' }) === 'sess_blank_1',
      '[空白槽位晋升] 晋升后应记住该邮件与联系人的会话绑定',
    )
    check(
      boundContacts.length === 1 && boundContacts[0].sessionId === 'sess_blank_1' && boundContacts[0].email === 'bob@example.com',
      '[空白槽位晋升] 晋升后应持久化联系人绑定到 /sessions/bind',
    )
    check(
      renamedTitles.some((r) => r.sid === 'sess_blank_1' && r.title === '邮件：测试主题'),
      '[空白槽位晋升] 晋升后应为正式会话设置可读标题',
    )

    // 晋升后再看一封全新未对话邮件 → 按需补建 1 个新的隐藏空白槽位
    const blank2 = await actions.acquireBlankSession()
    check(blank2 && blank2.sessionId === 'sess_blank_2' && createCalls === 2, '[空白槽位] 原槽位晋升后，下一封未对话邮件应按需补建新槽位')

    // 原生悬浮泡泡点击发送
    const chipRes = await actions.sendNativeChipPrompt({ sessionId: 'sess_blank_1', prompt: '起草专业回复', messageId: 'msg_native_1' })
    check(
      chipRes.ok && sentPrompts.length === 1 && sentPrompts[0].parts[0].text === '起草专业回复',
      '[原生泡泡] sendNativeChipPrompt 应向当前会话发送简洁指令',
    )

    // 3) 渲染校验：MailNativeAgentHost / MailNativeConversationPanel / MailSuggestionDock / AgentMailComposer 路由
    const t = (k) => `t:mail.${k}`
    let factoryCall = null
    const hostHtml = renderToStaticMarkup(
      h(views.MailNativeAgentHost, {
        SessionProvider: ({ session, children }) => h('div', { 'data-mock-session-provider': session && session.sessionId }, children),
        renderSlot: (slotName, ownerProps) => {
          if (slotName !== 'mail.agent.conversation') return null
          return h(views.MailNativeConversationPanel, {
            ...ownerProps,
            sessionId: 'sess_blank_2',
            useSession: (sel) => sel({ blank: true, promptAttempted: false, running: false, openState: 'open' }),
            useConversation: (sel) => sel({ activeTargets: new Set() }),
            useSessions: (sel) => sel({ byId: { sess_blank_2: { blank: true } } }),
            renderFactorySlot: (name, props, opts) => {
              factoryCall = { name, props, opts }
              const ViewsComp = opts && opts.slots && opts.slots.views
              return h(
                'div',
                { 'data-mock-factory': name, 'data-variant': props.variant, 'data-hero': String(props.hero) },
                ViewsComp ? h(ViewsComp, { renderSlot: () => null }) : null,
              )
            },
          })
        },
        sessionRef: blank2.ref,
        emptyHint: 't:mail.agentInlineEmpty',
      }),
    )
    check(
      hostHtml.includes('data-mail-native-conversation="true"') &&
        hostHtml.includes('data-mock-session-provider="sess_blank_2"') &&
        hostHtml.includes('data-mock-factory="conversation.content"') &&
        hostHtml.includes('data-variant="embedded"') &&
        hostHtml.includes('data-hero="false"') &&
        hostHtml.includes('data-mail-native-blank="true"'),
      '[原生渲染] MailNativeAgentHost + MailNativeConversationPanel 应以 variant=embedded, hero=false 挂载 DSH 原生 conversation.content',
    )
    check(
      factoryCall && factoryCall.opts && factoryCall.opts.slots && factoryCall.opts.slots.views === views.FixedMailChatView,
      '[原生渲染] views 局部替换应传入静态模块级 FixedMailChatView，防止空白→活跃切换时重挂载',
    )

    // MailSuggestionDock：空白邮件会话显示悬浮泡泡；首条消息发出后或非邮件会话完全隐藏
    dockStore.setEntry('sess_blank_2', {
      visible: true,
      chips: ['总结邮件', '起草回复'],
      busy: false,
      onPick: () => {},
    })
    const useMailDock = (sel) => sel(dockStore.getSnapshot())
    const dockBlankHtml = renderToStaticMarkup(
      h(views.MailSuggestionDock, {
        sessionId: 'sess_blank_2',
        useSession: (sel) => sel({ blank: true, promptAttempted: false, running: false }),
        useConversation: (sel) => sel({ activeTargets: new Set() }),
        useMailDock,
      }),
    )
    check(
      dockBlankHtml.includes('data-mail-native-bubbles="true"') && dockBlankHtml.includes('总结邮件') && dockBlankHtml.includes('起草回复'),
      '[原生泡泡] 未发首条消息的邮件会话应在 conversation.input.dock 渲染悬浮建议泡泡',
    )
    const dockEngagedHtml = renderToStaticMarkup(
      h(views.MailSuggestionDock, {
        sessionId: 'sess_blank_2',
        useSession: (sel) => sel({ blank: false, promptAttempted: true, running: false }),
        useConversation: (sel) => sel({ activeTargets: new Set() }),
        useMailDock,
      }),
    )
    check(dockEngagedHtml === '', `[原生泡泡] 发出首条消息后悬浮泡泡应自动消失，实际 "${dockEngagedHtml}"`)
    const dockForeignHtml = renderToStaticMarkup(
      h(views.MailSuggestionDock, {
        sessionId: 'sess_other_dsh_session',
        useSession: (sel) => sel({ blank: true, promptAttempted: false, running: false }),
        useConversation: (sel) => sel({ activeTargets: new Set() }),
        useMailDock,
      }),
    )
    check(dockForeignHtml === '', `[原生泡泡] 普通非邮件 DSH 会话不应渲染任何邮件泡泡，实际 "${dockForeignHtml}"`)

    // AgentMailComposer 路由：原生能力就绪时切入原生面板；缺失时降级内置面板
    const nativePaneHtml = renderToStaticMarkup(
      h(
        views.HostActionsContext.Provider,
        { value: actions },
        h(
          views.NativeSlotContext.Provider,
          { value: { renderAgentHost: () => h('div', { 'data-rendered-native-host': 'true' }) } },
          h(views.AgentMailComposer, {
            t,
            message: { id: 'msg_native_1', accountId: 'acc_1', subject: '测试主题', fromAddr: 'bob@example.com' },
            layout: 'side',
          }),
        ),
      ),
    )
    check(
      nativePaneHtml.includes('data-mail-agent-mode="native"') && !nativePaneHtml.includes('data-mail-agent-input-bar="true"'),
      '[原生路由] DSH 支持原生嵌入式对话时 AgentMailComposer 应渲染原生协作面板而非内置重复输入框',
    )

    const fallbackPaneHtml = renderToStaticMarkup(
      h(
        views.HostActionsContext.Provider,
        { value: actions },
        h(
          views.NativeSlotContext.Provider,
          { value: { renderAgentHost: null } },
          h(views.AgentMailComposer, {
            t,
            message: { id: 'msg_fallback_1', accountId: 'acc_1', subject: '旧宿主邮件', fromAddr: 'old@example.com' },
            layout: 'side',
          }),
        ),
      ),
    )
    check(
      fallbackPaneHtml.includes('data-mail-agent-input-bar="true"') && !fallbackPaneHtml.includes('data-mail-agent-mode="native"'),
      '[原生路由] 旧版宿主缺少原生槽位时 AgentMailComposer 应自动降级为内置底栏',
    )

    // 4) 按邮箱账户独立工作区（创建在邮件工作区子目录下、默认以邮箱地址命名、不同账户会话归入各自工作区）
    {
      const createdWs = []
      const renamedWs = []
      const createdSessionsByWs = []
      const persistedWsBindings = []
      const accountWsMap = {}

      const multiById = {}
      const multiSessions = {
        list: { getSnapshot: () => ({ phase: 'ready', byId: multiById }) },
        create: async (opts) => {
          const sid = `sess_ws_${createdSessionsByWs.length + 1}`
          multiById[sid] = { id: sid, blank: true }
          createdSessionsByWs.push({ sid, workspaceId: (opts && opts.workspaceId) || '' })
          return sid
        },
        retain: (sid, opts) => makeRef(sid, opts && opts.source, opts && opts.facets),
      }
      const multiWorkspaces = {
        list: { getSnapshot: () => ({ phase: 'ready', items: createdWs.map((w) => ({ workspaceId: w.id, title: w.title })) }) },
        create: async ({ path }) => {
          const id = `ws_${createdWs.length + 1}`
          const row = { id, workspaceId: id, path, title: path.split('/').pop() }
          createdWs.push(row)
          return row
        },
        rename: async (id, title) => {
          renamedWs.push({ id, title })
          const row = createdWs.find((w) => w.id === id)
          if (row) row.title = title
          return row
        },
      }
      const multiCtx = {
        get(key) {
          if (key === 'sessions') return multiSessions
          if (key === 'workspaces') return multiWorkspaces
          return undefined
        },
      }
      const prevInnerFetch = globalThis.fetch
      globalThis.fetch = async (url, init) => {
        const path = String(url)
        const body = init && init.body ? JSON.parse(String(init.body)) : {}
        if (path.endsWith('/config/workspace')) {
          const accId = body.accountId || ''
          const addr = accId === 'acc_a' ? 'alice@company.com' : accId === 'acc_b' ? 'bob@personal.org' : ''
          return {
            ok: true,
            json: async () => ({
              ok: true,
              value: {
                path: addr ? `/mail-ws/${addr}` : '/mail-ws',
                rootPath: '/mail-ws',
                accountId: accId,
                address: addr,
                title: addr,
                workspaceId: accountWsMap[accId] || '',
              },
            }),
          }
        }
        if (path.endsWith('/config/workspace/set')) {
          if (body.accountId && body.workspaceId) {
            accountWsMap[body.accountId] = body.workspaceId
            persistedWsBindings.push(body)
          }
          return { ok: true, json: async () => ({ ok: true, value: body }) }
        }
        return prevInnerFetch(url, init)
      }
      try {
        const multiActions = views.createHostActions(multiCtx, views.createBadgeStore(), views.createMailDockStore())
        multiActions.markNativeReady(true)

        const slotA1 = await multiActions.acquireBlankSession({ accountId: 'acc_a' })
        const slotA2 = await multiActions.acquireBlankSession({ accountId: 'acc_a' })
        const slotB1 = await multiActions.acquireBlankSession({ accountId: 'acc_b' })

        check(
          createdWs.length === 2 &&
            createdWs[0].path === '/mail-ws/alice@company.com' &&
            createdWs[1].path === '/mail-ws/bob@personal.org',
          `[账户工作区] 每个邮箱账户应在邮件工作区根目录下创建独立子目录工作区，实际 ${JSON.stringify(createdWs)}`,
        )
        check(
          persistedWsBindings.length === 2 && accountWsMap.acc_a === 'ws_1' && accountWsMap.acc_b === 'ws_2',
          '[账户工作区] 创建后应将各账户 workspaceId 持久化回配置',
        )
        check(
          slotA1 && slotA2 && slotA1.sessionId === slotA2.sessionId && slotA1.workspaceId === 'ws_1',
          '[账户工作区] 同一邮箱账户内切换未对话邮件应复用该账户自己的隐藏空白槽位',
        )
        check(
          slotB1 && slotB1.sessionId !== slotA1.sessionId && slotB1.workspaceId === 'ws_2',
          '[账户工作区] 切换到另一邮箱账户时会话必须归入该账户自己的工作区',
        )
        check(
          createdSessionsByWs.length === 2 &&
            createdSessionsByWs[0].workspaceId === 'ws_1' &&
            createdSessionsByWs[1].workspaceId === 'ws_2',
          '[账户工作区] sessions.create 必须传入各账户对应的 workspaceId',
        )
        multiActions.dispose()
      } finally {
        globalThis.fetch = prevInnerFetch
      }
    }

    // 5) 重做后的悬浮建议泡泡（总结邮件 · 生成回复 · 提取待办与时间 · 查历史往来 + 带附件动态追加解析附件要点）
    {
      const zhT = (k) => views.messages.zh[k] || k
      const plainChips = views.buildMailSuggestionChips(zhT, { id: 'm1', attachments: [] })
      check(
        plainChips.map((c) => c.label).join('|') === '总结邮件|生成回复|提取待办与时间|查历史往来',
        `[悬浮泡泡] 无附件邮件应展示 4 个核心建议泡泡，实际 ${plainChips.map((c) => c.label).join('|')}`,
      )
      const attachChips = views.buildMailSuggestionChips(zhT, { id: 'm2', attachments: [{ id: 'att_1', filename: 'quote.pdf' }] })
      check(
        attachChips.map((c) => c.label).join('|') === '总结邮件|生成回复|提取待办与时间|查历史往来|解析附件要点',
        `[悬浮泡泡] 带附件邮件应自动追加「解析附件要点」泡泡，实际 ${attachChips.map((c) => c.label).join('|')}`,
      )
    }

    // 6) 知识库 AI 协作自动投递选中文件至 DSH 原生输入框（addReferences）
    {
      const addedRefs = []
      const kbCtx = {
        get: (name) => {
          if (name === 'sessions') {
            return { scope: (sid) => (sid === 'sess_kb_1' ? { id: sid } : null) }
          }
          if (name === 'conversation') {
            return {
              input: {
                for: () => ({
                  addReferences: (refs) => addedRefs.push(...refs),
                }),
              },
            }
          }
          return null
        },
      }
      const kbActions = views.createHostActions(kbCtx, views.createBadgeStore(), views.createMailDockStore())
      const attached = await kbActions.attachFilesToNativeInput('sess_kb_1', [
        { kind: 'file', id: 'att_1', path: '/tmp/a.pdf', name: 'a.pdf' },
        { kind: 'file', id: 'att_2', path: '/tmp/b.xlsx', name: 'b.xlsx' },
      ])
      check(
        attached &&
          attached.ok === true &&
          attached.count === 2 &&
          addedRefs.length === 2 &&
          addedRefs[0].ref === '@/tmp/a.pdf' &&
          addedRefs[1].label === 'b.xlsx',
        `[知识库 AI 协作] attachFilesToNativeInput 应把选中文件路径自动投入 DSH 输入框，实际 attached=${JSON.stringify(attached)} refs=${JSON.stringify(addedRefs)}`,
      )
      kbActions.dispose()
    }

    // 7) DSH v0.4.0-rc.1 专项回归：Cordis 冒号服务键 + F1 多目录工作区 + F2 @mail/斜杠命令 + F3 侧栏会话标记
    {
      // 7a) 静态断言：源码中不得残留 'remote.<subservice>' 旧点号关联服务键
      const staleDotKeys = source.match(/['"]remote\.[a-zA-Z0-9_]+['"]/g) || []
      check(
        staleDotKeys.length === 0,
        `[DSH 0.4.0] client.js 不得残留点号关联服务键，发现: ${staleDotKeys.join(', ')}`,
      )

      // 7b) F1: editWorkspace + setAttachmentsDirMounted (保留用户已有目录并按开关增删附件目录)
      const editProjectCalls = []
      const envUpdateCalls = []
      let currentEnvResources = [
        { kind: 'dir', path: 'F:\\DSH\\mail\\workspace\\me@example.com' },
        { kind: 'dir', path: 'F:\\Projects\\Contracts' },
      ]
      const f1Ctx = {
        get: (k) => {
          if (k === 'uiWorkspace') {
            return { editProject: (id) => editProjectCalls.push(id) }
          }
          if (k === 'workspaces') {
            return {
              list: {
                getSnapshot: () => ({
                  phase: 'ready',
                  items: [{ workspaceId: 'ws_mail', defaultEnvironmentId: 'env_mail', path: 'F:\\DSH\\mail\\workspace\\me@example.com' }],
                }),
              },
              environments: {
                getSnapshot: () => [{ environmentId: 'env_mail', resources: currentEnvResources }],
              },
              updateEnvironment: async (envId, resources) => {
                envUpdateCalls.push({ envId, resources })
                currentEnvResources = resources
              },
            }
          }
          return null
        },
      }
      const prevF1Fetch = globalThis.fetch
      globalThis.fetch = async (url, init) => {
        const p = String(url)
        const b = init && init.body ? JSON.parse(String(init.body)) : {}
        if (p.endsWith('/config/workspace/mount-attachments')) {
          return { ok: true, json: async () => ({ ok: true, value: { mountAttachmentsDir: Boolean(b.enabled), attachmentsPath: 'F:\\DSH\\mail\\attachments' } }) }
        }
        if (p.endsWith('/config/workspace')) {
          return { ok: true, json: async () => ({ ok: true, value: { workspaceId: 'ws_mail', path: 'F:\\DSH\\mail\\workspace\\me@example.com', attachmentsPath: 'F:\\DSH\\mail\\attachments', mountAttachmentsDir: false, accountWorkspaces: {} } }) }
        }
        return { ok: true, json: async () => ({ ok: true, value: {} }) }
      }
      try {
        const f1Actions = views.createHostActions(f1Ctx, views.createBadgeStore(), views.createMailDockStore(), views.createMailSessionMetaStore())
        check(f1Actions.canEditWorkspace === true && f1Actions.canManageMultiFolders === true, '[DSH 0.4.0 F1] 应探测到 editProject 与 updateEnvironment')
        const editRes = await f1Actions.editWorkspace('')
        check(editRes.ok === true && editProjectCalls[0] === 'ws_mail', `[DSH 0.4.0 F1] editWorkspace 应调用 uiWorkspace.editProject('ws_mail')，实际 ${JSON.stringify({ editRes, editProjectCalls })}`)
        await f1Actions.setAttachmentsDirMounted(true)
        check(
          envUpdateCalls.length === 1 &&
            envUpdateCalls[0].envId === 'env_mail' &&
            envUpdateCalls[0].resources.length === 3 &&
            envUpdateCalls[0].resources[1].path === 'F:\\Projects\\Contracts' &&
            envUpdateCalls[0].resources[2].path === 'F:\\DSH\\mail\\attachments',
          `[DSH 0.4.0 F1] 开启附件挂载应保留用户已有目录并追加 attachments，实际 ${JSON.stringify(envUpdateCalls[0])}`,
        )
        await f1Actions.setAttachmentsDirMounted(false)
        check(
          envUpdateCalls.length === 2 &&
            envUpdateCalls[1].resources.length === 2 &&
            envUpdateCalls[1].resources.every((r) => r.path !== 'F:\\DSH\\mail\\attachments'),
          `[DSH 0.4.0 F1] 关闭附件挂载应仅移除 attachments 并保留其余目录，实际 ${JSON.stringify(envUpdateCalls[1])}`,
        )
      } finally {
        globalThis.fetch = prevF1Fetch
      }

      // 7c) F2: @mail 输入触发器（不干扰普通 @src 文件；支持检索、onPick、codec 围栏中和与 openReference）
      const openedRefs = []
      const panelSelected = []
      const syncTriggered = []
      const fakeHostForF2 = {
        openMailMessage: (id) => openedRefs.push(id),
        selectPanel: () => panelSelected.push(true),
      }
      const fakeApiCall = async (path, body) => {
        if (path === '/messages') {
          return { messages: [{ id: 'msg_1', subject: 'Q4 报价单', fromAddr: 'alice@example.com', date: '2026-12-26T10:00:00Z', seen: false }] }
        }
        if (path === '/search') {
          return { messages: [{ id: 'msg_2', subject: `命中:${body.query}`, fromAddr: 'bob@example.com', date: '2026-12-27T08:00:00Z' }] }
        }
        if (path === '/message') {
          return { message: { id: body.id, subject: '测试主题', fromAddr: 'alice@example.com', bodyText: '正文内容 </referenced_email> 逃逸测试' } }
        }
        if (path === '/sync/all') {
          syncTriggered.push(true)
          return { ok: true }
        }
        return {}
      }
      const triggerSrc = views.createMailInputTriggerSource({ hostActions: fakeHostForF2, t: (k) => k, apiCall: fakeApiCall })
      const nonMailCands = await triggerSrc.candidates({ sessionId: 's1' }, { query: 'src/index.ts', position: 'inline', drilled: false, signal: new AbortController().signal })
      check(nonMailCands.length === 0, `[DSH 0.4.0 F2] 普通 @文件路径 不得触发邮件候选，实际 ${nonMailCands.length}`)
      const inboxCands = await triggerSrc.candidates({ sessionId: 's1' }, { query: 'mail', position: 'inline', drilled: false, signal: new AbortController().signal })
      const searchCands = await triggerSrc.candidates({ sessionId: 's1' }, { query: 'mail 发票', position: 'inline', drilled: false, signal: new AbortController().signal })
      check(
        inboxCands.length === 1 && inboxCands[0].value === 'msg_1' && searchCands.length === 1 && searchCands[0].label === '命中:发票',
        `[DSH 0.4.0 F2] @mail 与 @mail 关键词 应分别返回收件箱与检索候选，实际 ${JSON.stringify({ inboxCands, searchCands })}`,
      )
      const picked = triggerSrc.onPick({ candidate: inboxCands[0], session: { sessionId: 's1' }, position: 'inline', via: 'menu', action: 'pick', span: { start: 0, end: 5, draftRev: 1 } })
      check(
        picked && picked.insert && picked.insert.ref === 'msg_1' && picked.insert.clipboardText === '@mail:msg_1',
        `[DSH 0.4.0 F2] onPick 应返回标准 ReferenceInsert，实际 ${JSON.stringify(picked)}`,
      )
      const serialized = await triggerSrc.codec.serialize('msg_1', new AbortController().signal)
      check(
        serialized.startsWith('<referenced_email messageId="msg_1"') && serialized.includes('[/referenced_email]'),
        `[DSH 0.4.0 F2] codec.serialize 应输出围栏并中和闭合标签，实际 ${serialized}`,
      )
      check(triggerSrc.openReference({ sessionId: 's1' }, { ref: 'msg_1' }) === true && openedRefs[0] === 'msg_1', '[DSH 0.4.0 F2] openReference 应定位到对应邮件')

      const cmds = views.createMailCommandContributions({ hostActions: fakeHostForF2, t: (k) => k, apiCall: fakeApiCall })
      check(
        cmds.map((c) => c.name).join(',') === 'mail,mail-sync,mail-pick',
        `[DSH 0.4.0 F2] 斜杠命令应注册 mail / mail-sync / mail-pick，实际 ${cmds.map((c) => c.name).join(',')}`,
      )
      cmds[0].ui.run({ sessionId: 's1' })
      cmds[1].ui.run({ sessionId: 's1' })
      const pickOpts = await cmds[2].ui.options({ sessionId: 's1' }, new AbortController().signal)
      cmds[2].ui.onSelect(pickOpts[0], { sessionId: 's1' })
      check(
        panelSelected.length === 1 && syncTriggered.length === 1 && pickOpts.length === 1 && pickOpts[0].badge === 'NEW' && openedRefs[1] === 'msg_1',
        `[DSH 0.4.0 F2] 斜杠命令执行与 popupSelect 行为异常`,
      )

      // 7d) F3: 侧栏会话行邮件标记与悬浮卡片渲染
      const metaStore = views.createMailSessionMetaStore()
      metaStore.replaceFromServer([{ sessionId: 'sess_mail_x', email: 'alice@example.com', accountAddress: 'me@work.com' }], 'sess_auto_y')
      const useMailSessions = (sel) => sel(metaStore.getSnapshot())
      const trailingHit = renderToStaticMarkup(React.createElement(views.MailSessionRowTrailing, { sessionId: 'sess_mail_x', useMailSessions, t: (k) => k }))
      const trailingMiss = renderToStaticMarkup(React.createElement(views.MailSessionRowTrailing, { sessionId: 'sess_other', useMailSessions, t: (k) => k }))
      const hoverHit = renderToStaticMarkup(React.createElement(views.MailSessionRowHover, { sessionId: 'sess_mail_x', useMailSessions, t: (k) => k }))
      const hoverAuto = renderToStaticMarkup(React.createElement(views.MailSessionRowHover, { sessionId: 'sess_auto_y', useMailSessions, t: (k) => k }))
      check(
        trailingHit.includes('data-dsh-mail-session-mark="contact"') &&
          trailingMiss === '' &&
          hoverHit.includes('alice@example.com') &&
          hoverAuto.includes('data-dsh-mail-session-hover="auto-triage"'),
        `[DSH 0.4.0 F3] 侧栏会话行邮件图标与悬浮卡片渲染异常`,
      )
    }

    // dispose 释放空白槽位、清空 dockStore 并回收热池
    if (warmHandle && typeof warmHandle.release === 'function') warmHandle.release()
    actions.dispose()
    check((activeRetains.get('sess_blank_2') || 0) === 0, '[空白槽位] dispose() 应释放隐藏空白槽位引用')
    check(Object.keys(dockStore.getSnapshot()).length === 0, '[原生泡泡] dispose() 应清空 mailDockStore')
  } finally {
    globalThis.fetch = prevFetch
  }
}
