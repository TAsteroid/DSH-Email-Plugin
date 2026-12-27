import {
  React,
  check,
  loadClient,
  renderToStaticMarkup,
  statusPayload,
  t,
} from './shared.mjs'

export async function runInlineAgentPass() {
  const { module: realModule } = loadClient((name) => {
    if (name === 'react') return React
    throw new Error(`未预期的外部模块: ${name}`)
  })
  const views = realModule.__test

  // 1) extractInlineSessionState：按真实 DSH 0.2.3 SessionEventWindow / SessionEventLikeEntry 结构解析
  const parsed = views.extractInlineSessionState(
    {
      entries: [
        { event: { seq: 1, type: 'user/message', time: 100, data: { message: { content: [{ type: 'text', text: '总结这封邮件' }] } } } },
        { event: { seq: 2, type: 'tool/call', time: 110, data: { callId: 'c1', name: 'mail_triage_context' } } },
        { event: { seq: 3, type: 'tool/result', time: 120, data: { message: { toolCallId: 'c1', isError: false } } } },
        { event: { seq: 4, type: 'assistant/message', time: 130, data: { message: { content: [{ type: 'text', text: '要点：1. 合同周五截止。' }] } } } },
        { event: { seq: 5, type: 'user/message', time: 200, data: { message: { content: '帮我起草回复' } } } },
        { event: { seq: 6, type: 'tool/call', time: 210, data: { callId: 'c2', name: 'mail_draft_create' } } },
        { event: { seq: 7, type: 'tool/result', time: 220, data: { message: { toolCallId: 'c2', isError: true } } } },
        { event: { seq: 8, type: 'assistant/live-chunk', time: 230, data: { attemptId: 'a1', chunk: { type: 'text-delta', delta: '正在起草' } } } },
        { event: { seq: 9, type: 'assistant/live-chunk', time: 235, data: { attemptId: 'a1', chunk: { type: 'text-delta', delta: '回复草稿…' } } } },
      ],
    },
    {
      running: true,
      openState: 'open',
      pendingSubmissions: [{ requestId: 'req1', text: '请顺带抄送王总', time: 240 }],
      promptError: { error: { message: 'network blip' } },
    },
  )
  check(parsed.items.length === 4, `[内联会话] 应解析出 4 条消息（含 pendingSubmission），实际 ${parsed.items.length}`)
  check(parsed.items[0] && parsed.items[0].role === 'user' && parsed.items[0].text === '总结这封邮件', '[内联会话] 第 1 条应为用户消息')
  check(
    parsed.items[1] &&
      parsed.items[1].role === 'assistant' &&
      parsed.items[1].tools.length === 1 &&
      parsed.items[1].tools[0].name === 'mail_triage_context' &&
      parsed.items[1].tools[0].done === true &&
      parsed.items[1].tools[0].isError === false,
    '[内联会话] 助手消息应关联已完成的工具调用',
  )
  check(parsed.items[3] && parsed.items[3].pending === true && parsed.items[3].text === '请顺带抄送王总', '[内联会话] 应保留乐观回显的 pendingSubmission')
  check(parsed.activeTools.length === 1 && parsed.activeTools[0].isError === true, '[内联会话] 应记录进行中轮次的工具错误状态')
  check(parsed.liveText === '正在起草回复草稿…', `[内联会话] 应拼接同 attemptId 的流式文本，实际 ${parsed.liveText}`)
  check(parsed.running === true && parsed.promptError === 'network blip', '[内联会话] 应透传 running 与 promptError')

  // 2) createHostActions：验证复用旧会话时不再丢弃 prompt、内联发送不跳走、模型目录/切换与 retainSession 实时流式推送与清理
  const prevFetch = globalThis.fetch
  const callOrder = []
  const prompted = []
  const selectedModels = []
  const openedSessions = []
  const retainedArgs = []
  let stoppedCount = 0
  let releasedCount = 0
  const eventListeners = new Set()
  const sessionListeners = new Set()
  const modelListeners = new Set()
  const remoteListeners = new Map()
  let currentEvents = { entries: [] }
  let currentSnap = { running: false, openState: 'open', pendingSubmissions: [] }
  let currentModelSnap = { next: { provider: 'deepseek', model: 'deepseek-chat' } }

  const mockBinding = {
    session: {
      prompt: async (parts, mode) => {
        callOrder.push('prompt')
        prompted.push({ parts, mode })
      },
      rename: async () => {},
      stop: async () => {
        stoppedCount += 1
      },
      getSnapshot: () => currentSnap,
      subscribe: (fn) => {
        sessionListeners.add(fn)
        return () => sessionListeners.delete(fn)
      },
      projections: {
        faceOf: (name) =>
          name === 'modelSelection'
            ? {
                getSnapshot: () => currentModelSnap,
                subscribe: (fn) => {
                  modelListeners.add(fn)
                  return () => modelListeners.delete(fn)
                },
              }
            : null,
      },
    },
    eventSource: {
      getSnapshot: () => currentEvents,
      subscribe: (fn) => {
        eventListeners.add(fn)
        return () => eventListeners.delete(fn)
      },
    },
  }

  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('/sessions/lookup')) {
      return { ok: true, json: async () => ({ ok: true, value: { sessionId: 'sess_bound_1' } }) }
    }
    if (u.includes('/attachments')) {
      return { ok: true, json: async () => ({ ok: true, value: { attachments: [] } }) }
    }
    if (u.includes('/config/workspace')) {
      return { ok: true, json: async () => ({ ok: true, value: { workspaceId: 'ws_1', path: '/tmp/ws' } }) }
    }
    return { ok: true, json: async () => ({ ok: true, value: {} }) }
  }

  try {
    const sessionsService = {
      list: { getSnapshot: () => ({ byId: { sess_bound_1: { id: 'sess_bound_1' } } }) },
      create: async () => 'sess_new_1',
      using: async (id, opts, fn) => fn({ sessionId: id, binding: mockBinding }),
      retain: (id, opts) => {
        retainedArgs.push({ id, opts })
        return {
          sessionId: id,
          binding: mockBinding,
          ready: Promise.resolve(mockBinding),
          release: () => {
            releasedCount += 1
          },
        }
      },
    }
    const uiWorkspaceService = {
      openSession: (id) => openedSessions.push(id),
    }
    const remoteService = {
      session: {
        modelCatalog: async () => ({
          ok: true,
          value: {
            default: { provider: 'deepseek', model: 'deepseek-chat' },
            routableProviders: ['deepseek'],
            groups: [
              {
                id: 'deepseek',
                name: 'DeepSeek',
                models: [
                  { id: 'deepseek-chat', name: 'DeepSeek Chat' },
                  { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' },
                ],
              },
            ],
            failures: [],
          },
        }),
        selectModel: async (req) => {
          callOrder.push('selectModel')
          selectedModels.push(req)
          currentModelSnap = {
            next: {
              provider: req.provider,
              model: req.model,
              ...(req.reasoningEffort ? { reasoningEffort: req.reasoningEffort } : {}),
            },
          }
          return { ok: true, value: { selected: currentModelSnap.next } }
        },
      },
      $on: (event, fn) => {
        if (!remoteListeners.has(event)) remoteListeners.set(event, new Set())
        remoteListeners.get(event).add(fn)
        return () => remoteListeners.get(event).delete(fn)
      },
    }
    const services = { sessions: sessionsService, uiWorkspace: uiWorkspaceService, remote: remoteService }
    const ctx = { get: (k) => services[k] }
    const actions = views.createHostActions(ctx)

    check(actions.canInlineChat === true, '[HostActions] 支持 sessions.retain 时 canInlineChat 应为 true')
    check(actions.canSelectModel === true, '[HostActions] 支持 remote.session.modelCatalog 时 canSelectModel 应为 true')

    // 2.0) loadModelCatalog + subscribeModelCatalog
    const catRes = await actions.loadModelCatalog()
    check(
      catRes.ok === true && catRes.catalog && catRes.catalog.groups.length === 1 && catRes.catalog.default.model === 'deepseek-chat',
      '[HostActions] loadModelCatalog 应解包 remote.session.modelCatalog() 的 Result',
    )
    let catalogUpdateCount = 0
    const offCatalog = actions.subscribeModelCatalog(() => {
      catalogUpdateCount += 1
    })
    for (const fn of remoteListeners.get('llm/models-updated') || []) fn()
    check(catalogUpdateCount === 1, '[HostActions] subscribeModelCatalog 应响应 llm/models-updated 事件')
    offCatalog()
    check((remoteListeners.get('llm/models-updated') || new Set()).size === 0, '[HostActions] 取消订阅后应移除 remote.$on 监听')

    // 2a) 回归测试：复用已绑定联系人会话调用 openAgentSession 时，必须把新 prompt 派发进去
    const openRes = await actions.openAgentSession({
      prompt: '请跟进这份新合同',
      email: 'alice@example.com',
      accountId: 'acc_1',
      messageId: 'msg_9',
    })
    check(openRes.ok === true && openRes.sessionId === 'sess_bound_1' && openRes.reused === true, '[HostActions] 应复用已绑定会话')
    check(
      prompted.length === 1 && prompted[0].parts[0].text === '请跟进这份新合同' && prompted[0].mode === 'queue',
      '[HostActions] 复用旧会话时不得丢弃新 prompt（回归校验）',
    )
    check(openedSessions.length === 1 && openedSessions[0] === 'sess_bound_1', '[HostActions] openAgentSession 应打开完整会话')

    // 2b) sendInlineAgentMessage 带指定模型：应先调用 remote.session.selectModel 再调用 binding.session.prompt
    callOrder.length = 0
    const inlineRes = await actions.sendInlineAgentMessage({
      prompt: '语气再正式一点',
      email: 'alice@example.com',
      accountId: 'acc_1',
      model: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' },
    })
    check(inlineRes.ok === true && inlineRes.sessionId === 'sess_bound_1', '[HostActions] sendInlineAgentMessage 应返回 sessionId')
    check(
      selectedModels.length === 1 &&
        selectedModels[0].sessionId === 'sess_bound_1' &&
        selectedModels[0].provider === 'deepseek' &&
        selectedModels[0].model === 'deepseek-reasoner' &&
        selectedModels[0].reasoningEffort === 'high',
      '[HostActions] sendInlineAgentMessage 带 model 时应调用 remote.session.selectModel',
    )
    check(
      callOrder[0] === 'selectModel' && callOrder[1] === 'prompt',
      `[HostActions] 必须先切换模型再发送 prompt，实际顺序 ${callOrder.join(' -> ')}`,
    )
    check(prompted.length === 2 && prompted[1].parts[0].text === '语气再正式一点', '[HostActions] sendInlineAgentMessage 应派发 prompt')
    check(openedSessions.length === 1, '[HostActions] 支持内联订阅时不应触发 uiWorkspace.openSession 跳转')

    // 2b-2) 直接调用 selectSessionModel 切换已有会话模型
    const switchRes = await actions.selectSessionModel('sess_bound_1', { provider: 'deepseek', model: 'deepseek-chat' })
    check(switchRes.ok === true && selectedModels.length === 2 && selectedModels[1].model === 'deepseek-chat', '[HostActions] selectSessionModel 应直接切换会话模型')

    // 2c) lookupContactSession：存活返回 ID，不存在返回空串
    const foundId = await actions.lookupContactSession('alice@example.com', 'acc_1')
    check(foundId === 'sess_bound_1', '[HostActions] lookupContactSession 应返回存活的绑定会话 ID')

    // 2d) retainSession：实时订阅、流式推送、modelSelection 投影推送、stop、release 清理
    const received = []
    const handle = actions.retainSession('sess_bound_1', (st) => received.push(st))
    check(retainedArgs.length === 1 && retainedArgs[0].opts.connection === true, '[HostActions] retainSession 必须带 connection: true')
    check(
      received.length === 1 && received[0].currentModel && received[0].currentModel.model === 'deepseek-chat',
      '[HostActions] retainSession 挂载后应立即推送初始状态与当前模型投影',
    )

    currentEvents = {
      entries: [{ event: { seq: 1, type: 'assistant/live-chunk', data: { attemptId: 'x', chunk: { type: 'text-delta', delta: '实时流式回复' } } } }],
    }
    currentSnap = { running: true, openState: 'open', pendingSubmissions: [] }
    for (const fn of eventListeners) fn()
    check(
      received.length === 2 && received[1].liveText === '实时流式回复' && received[1].running === true,
      '[HostActions] eventSource 更新时应实时推送给 UI',
    )

    currentModelSnap = { next: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'medium' } }
    for (const fn of modelListeners) fn()
    check(
      received.length === 3 &&
        received[2].currentModel &&
        received[2].currentModel.model === 'deepseek-reasoner' &&
        received[2].currentModel.reasoningEffort === 'medium',
      '[HostActions] modelSelection 投影更新时应实时推送 currentModel 给 UI',
    )

    handle.stop()
    check(stoppedCount === 1, '[HostActions] handle.stop() 应转发到 binding.session.stop()')

    handle.release()
    check(
      releasedCount === 1 && eventListeners.size === 0 && sessionListeners.size === 0 && modelListeners.size === 0,
      '[HostActions] release() 应释放全部订阅（含 modelSelection）与引用',
    )

    // 2e) 旧版宿主降级：无 sessions.retain / 无 remote 时自动降级不抛错
    const legacyOpened = []
    const legacyActions = views.createHostActions({
      get: (k) =>
        k === 'sessions'
          ? { ...sessionsService, retain: undefined }
          : k === 'uiWorkspace'
            ? { openSession: (id) => legacyOpened.push(id) }
            : undefined,
    })
    check(legacyActions.canInlineChat === false, '[HostActions] 无 retain 时 canInlineChat 应为 false')
    check(legacyActions.canSelectModel === false, '[HostActions] 无 remote.session 时 canSelectModel 应为 false')
    const legacyCat = await legacyActions.loadModelCatalog()
    check(legacyCat.ok === false && legacyCat.unavailable === true, '[HostActions] 无 remote.session 时 loadModelCatalog 应优雅降级为 unavailable')
    await legacyActions.sendInlineAgentMessage({ prompt: '旧宿主提问', email: 'alice@example.com', accountId: 'acc_1' })
    check(legacyOpened.length === 1 && legacyOpened[0] === 'sess_bound_1', '[HostActions] 无 retain 时应降级跳转到完整会话')

    // 2f) DSH v0.2.3-alpha.4 / v0.3.0-rc.3 回归：Cordis remote 代理读 .session/.models/.officeKit/.desktopFiles 抛 "without inject" 时，
    // 必须走 ctx.get('remote.<subservice>') 且零报错
    const alpha4Selected = []
    const officeRenderCalls = []
    const desktopOpenCalls = []
    const samplePdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])
    let officeReturnNumericOnly = false
    const throwingRemoteProxy = new Proxy(
      {
        $on: (event, fn) => {
          if (!remoteListeners.has(event)) remoteListeners.set(event, new Set())
          remoteListeners.get(event).add(fn)
          return () => remoteListeners.get(event).delete(fn)
        },
      },
      {
        get(target, prop) {
          if (prop === 'session' || prop === 'models' || prop === 'officeKit' || prop === 'desktopFiles') {
            throw new Error(`cannot get property "remote.${String(prop)}" without inject`)
          }
          return target[prop]
        },
      },
    )
    const alpha4Services = {
      sessions: {
        ...sessionsService,
        // 首包到达前 phase='pending' 且 byId={}，绝不能把已绑定会话误判为已销毁
        list: { getSnapshot: () => ({ phase: 'pending', ids: [], byId: {} }) },
      },
      remote: throwingRemoteProxy,
      'remote:models': {
        catalog: async () => ({
          ok: true,
          value: {
            default: { provider: 'deepseek', model: 'deepseek-chat' },
            routableProviders: ['deepseek'],
            groups: [
              {
                id: 'deepseek',
                name: 'DeepSeek',
                models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }],
              },
            ],
            failures: [],
          },
        }),
      },
      'remote:session': {
        selectModel: async (req) => {
          alpha4Selected.push(req)
          return { ok: true, value: { selected: { provider: req.provider, model: req.model } } }
        },
      },
      'remote:officeKit': {
        render: async (scope, path, priority) => {
          officeRenderCalls.push({ scope, path, priority })
          if (officeReturnNumericOnly) {
            return { ok: true, value: { bytes: 1234, contentType: 'application/pdf' } }
          }
          return {
            ok: true,
            value: {
              bytes: samplePdfBytes.byteLength,
              data: samplePdfBytes,
              contentType: 'application/pdf',
            },
          }
        },
      },
      'remote:desktopFiles': {
        open: async (req) => {
          desktopOpenCalls.push(req)
          return { ok: true, value: { opened: true } }
        },
      },
    }
    const alpha4Actions = views.createHostActions({ get: (k) => alpha4Services[k] })
    check(alpha4Actions.canSelectModel === true, '[DSH 0.4.0] ctx.get("remote:models").catalog 存在时 canSelectModel 应为 true')
    const alpha4Cat = await alpha4Actions.loadModelCatalog()
    check(
      alpha4Cat.ok === true && alpha4Cat.catalog && alpha4Cat.catalog.groups[0].models[0].id === 'deepseek-chat',
      `[DSH 0.4.0] loadModelCatalog 应调用 remote:models.catalog() 且不触发 without inject 错误，实际 ${JSON.stringify(alpha4Cat)}`,
    )
    const alpha4Switch = await alpha4Actions.selectSessionModel('sess_bound_1', { provider: 'deepseek', model: 'deepseek-chat' })
    check(
      alpha4Switch.ok === true && alpha4Selected.length === 1,
      '[DSH 0.4.0] selectSessionModel 应通过 ctx.get("remote:session") 调用且不抛 without inject',
    )
    const pendingFound = await alpha4Actions.lookupContactSession('alice@example.com', 'acc_1')
    check(pendingFound === 'sess_bound_1', '[DSH alpha.4] sessions.list phase=pending 时不得丢弃已绑定的会话 ID')

    // 2f-2) DSH v0.4.0 契约回归：officeKit.render 3 参 + 绝对路径强校验 + RenderedDocumentBytes(.data vs .bytes) + desktopFiles.open
    const officeRelRes = await alpha4Actions.renderOfficePreview('sess_bound_1', 'relative/report.docx')
    check(
      officeRelRes.ok === false && officeRelRes.code === 'BAD_PATH' && officeRenderCalls.length === 0,
      `[DSH 0.4.0] renderOfficePreview 必须前置拦截相对路径避免 gateway/bad-request，实际 ${JSON.stringify(officeRelRes)}`,
    )
    const officeRes = await alpha4Actions.renderOfficePreview('sess_bound_1', '/tmp/report.docx')
    check(
      officeRes.ok === true &&
        officeRes.data instanceof Uint8Array &&
        officeRes.data.byteLength === samplePdfBytes.byteLength &&
        officeRenderCalls.length === 1 &&
        officeRenderCalls[0].scope === 'sess_bound_1' &&
        officeRenderCalls[0].path === '/tmp/report.docx' &&
        officeRenderCalls[0].priority === 'foreground',
      `[DSH 0.4.0] renderOfficePreview 应走 ctx.get('remote:officeKit') 传 3 参并提取 .data Uint8Array（非数值 .bytes），实际 ${JSON.stringify({ officeRes, call: officeRenderCalls[0] })}`,
    )
    officeReturnNumericOnly = true
    const officeBadRes = await alpha4Actions.renderOfficePreview('sess_bound_1', '/tmp/bad.docx')
    officeReturnNumericOnly = false
    check(
      officeBadRes.ok === false,
      `[DSH rc.3] officeKit 仅返回数值 bytes 且无二进制 data 时必须返回 ok=false，不得将整数包成 Blob，实际 ${JSON.stringify(officeBadRes)}`,
    )

    const deskOpenRes = await alpha4Actions.openDesktopFile('/tmp/report.docx', 'open')
    const deskRevealRes = await alpha4Actions.openDesktopFile('/tmp/report.docx', 'reveal')
    check(
      deskOpenRes.ok === true &&
        deskRevealRes.ok === true &&
        desktopOpenCalls.length === 2 &&
        !('action' in desktopOpenCalls[0]) &&
        desktopOpenCalls[0].path === '/tmp/report.docx' &&
        desktopOpenCalls[1].action === 'reveal',
      `[DSH rc.3] openDesktopFile 默认打开必须省略 action，reveal 才传 action='reveal'，实际 ${JSON.stringify(desktopOpenCalls)}`,
    )

    // 2f-3) DSH v0.3.0-rc.3 契约回归：createStandardSession（agentPreset='standard' + 精确错误码回退 + attach-failed 不重试）
    //       + ensureAutoTriageSession（SessionListState 复用 + retain options 必填 + release）
    //       + attachFilesToNativeInput（createDrafts 3 参 + addAttachments(string[])）
    {
      const prevLocalStorage = globalThis.localStorage
      const memStore = new Map()
      globalThis.localStorage = {
        getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
        setItem: (k, v) => memStore.set(k, String(v)),
        removeItem: (k) => memStore.delete(k),
      }
      try {
        const rc3CreateCalls = []
        const rc3RetainCalls = []
        let rc3Released = 0
        let rc3Renamed = ''
        let rc3CreateBehavior = 'ok'
        let rc3ListSnap = { phase: 'ready', ids: ['sess_live_0'], byId: { sess_live_0: { id: 'sess_live_0' } } }
        const rc3CreateDraftCalls = []
        const rc3AddedAttachmentIds = []
        const rc3Services = {
          sessions: {
            list: { getSnapshot: () => rc3ListSnap },
            scope: (sid) => ({ sessionId: sid }),
            create: async (opts) => {
              rc3CreateCalls.push(opts)
              if (rc3CreateBehavior === 'attach-failed') {
                const err = new Error('workspace attach failed')
                err.name = 'SessionCreateError'
                err.rpcError = { code: 'session/workspace-attach-failed' }
                throw err
              }
              if (rc3CreateBehavior === 'preset-not-found' && opts && opts.agentPreset) {
                const err = new Error('preset not found')
                err.name = 'SessionCreateError'
                err.rpcError = { code: 'agent-preset/not-found' }
                throw err
              }
              return `sess_rc3_${rc3CreateCalls.length}`
            },
            retain: (sid, opts) => {
              if (!opts || typeof opts.source !== 'string' || opts.connection !== true) {
                throw new Error('sessions.retain requires { source, connection: true }')
              }
              rc3RetainCalls.push({ sid, opts })
              const binding = {
                session: {
                  rename: async (title) => {
                    rc3Renamed = title
                  },
                  getSnapshot: () => ({ blank: true, running: false, openState: 'open' }),
                  subscribe: () => () => {},
                },
              }
              return {
                sessionId: sid,
                binding,
                ready: Promise.resolve(binding),
                release: () => {
                  rc3Released += 1
                },
              }
            },
          },
          'remote:officeKit': alpha4Services['remote:officeKit'],
          conversation: {
            createDrafts: async (sessionId, files, notify) => {
              rc3CreateDraftCalls.push({ sessionId, files, notify })
              return files.map((_, idx) => ({ id: `draft_rc3_${idx + 1}`, name: `file_${idx + 1}` }))
            },
            input: {
              for: (actx) => ({
                addAttachments: (ids) => {
                  rc3AddedAttachmentIds.push({ sid: actx.sessionId, ids })
                  return true
                },
              }),
            },
          },
        }
        const rc3Actions = views.createHostActions({ get: (k) => rc3Services[k] })

        // DSH 0.4.0: renderOfficePreview 传空 sessionId 时应创建/复用邮件工作区本地空白槽位（不盲取可能为远程 SSH 的全局 sessions.list.ids[0]）
        const prevOfficeCount = officeRenderCalls.length
        const autoSidOffice = await rc3Actions.renderOfficePreview('', '/tmp/auto.xlsx')
        check(
          autoSidOffice.ok === true &&
            officeRenderCalls.length === prevOfficeCount + 1 &&
            officeRenderCalls[officeRenderCalls.length - 1].scope === 'sess_rc3_1' &&
            rc3CreateCalls.length === 1,
          `[DSH 0.4.0] renderOfficePreview 传空 sessionId 时应优先使用本地邮件空白槽位（避免命中远程 SSH 会话），实际 ${JSON.stringify({ autoSidOffice, call: officeRenderCalls[officeRenderCalls.length - 1], createCount: rc3CreateCalls.length })}`,
        )

        // ensureAutoTriageSession：首次创建必须带 agentPreset:'standard' + retain(sid, { source, connection: true }) + release()
        const autoSid1 = await rc3Actions.ensureAutoTriageSession('邮箱自动总结')
        check(
          autoSid1 === 'sess_rc3_2' &&
            rc3CreateCalls[1]?.agentPreset === 'standard' &&
            rc3RetainCalls.some((c) => c.opts.source === 'dsh-mail-auto-triage' && c.opts.connection === true) &&
            rc3Renamed === '邮箱自动总结' &&
            rc3Released === 1,
          `[DSH rc.3] ensureAutoTriageSession 应传 agentPreset='standard' 且 retain 带完整 options 并在 finally release，实际 ${JSON.stringify({ autoSid1, rc3CreateCalls, rc3RetainCalls, rc3Renamed, rc3Released })}`,
        )

        // SessionListState.byId / ids 包含 sess_rc3_2 时再次调用必须复用，不重复 sessions.create
        rc3ListSnap = { phase: 'ready', ids: ['sess_rc3_2'], byId: { sess_rc3_2: { id: 'sess_rc3_2' } } }
        const autoSid2 = await rc3Actions.ensureAutoTriageSession('邮箱自动总结')
        check(
          autoSid2 === 'sess_rc3_2' && rc3CreateCalls.length === 2,
          `[DSH rc.3] ensureAutoTriageSession 在 SessionListState(ready) 存活时应复用缓存会话，实际 ${autoSid2}, calls=${rc3CreateCalls.length}`,
        )

        // SessionListState phase='pending' 时也应复用缓存会话
        rc3ListSnap = { phase: 'pending', ids: [], byId: {} }
        const autoSid3 = await rc3Actions.ensureAutoTriageSession('邮箱自动总结')
        check(
          autoSid3 === 'sess_rc3_2' && rc3CreateCalls.length === 2,
          `[DSH rc.3] ensureAutoTriageSession 在 SessionListState(pending) 时应复用缓存会话，实际 ${autoSid3}, calls=${rc3CreateCalls.length}`,
        )

        // 缓存会话被移除后，遇到 session/workspace-attach-failed 绝不可无条件重试（防重复建 Ungrouped 会话）
        rc3ListSnap = { phase: 'ready', ids: [], byId: {} }
        rc3CreateBehavior = 'attach-failed'
        let attachFailCode = ''
        try {
          await rc3Actions.ensureAutoTriageSession('测试不重试')
        } catch (err) {
          attachFailCode = err?.rpcError?.code || ''
        }
        check(
          attachFailCode === 'session/workspace-attach-failed' && rc3CreateCalls.length === 3,
          `[DSH rc.3] session/workspace-attach-failed 应直接抛错且绝不重试 sessions.create，实际 code=${attachFailCode}, createCalls=${rc3CreateCalls.length}`,
        )

        // 遇到 agent-preset/not-found 时才允许去掉 agentPreset 回退重试 1 次
        rc3CreateBehavior = 'preset-not-found'
        const fallbackSid = await rc3Actions.ensureAutoTriageSession('旧宿主回退')
        check(
          fallbackSid === 'sess_rc3_5' &&
            rc3CreateCalls.length === 5 &&
            rc3CreateCalls[3]?.agentPreset === 'standard' &&
            !('agentPreset' in (rc3CreateCalls[4] || {})),
          `[DSH rc.3] agent-preset/not-found 应仅回退 1 次并省略 agentPreset，实际 ${JSON.stringify({ fallbackSid, calls: rc3CreateCalls.slice(3) })}`,
        )

        // attachFilesToNativeInput：createDrafts(sid, files, true) -> addAttachments(string[])
        const savedFetch = globalThis.fetch
        try {
          globalThis.fetch = async (url) => {
            if (String(url).includes('/attachments/raw')) {
              return {
                ok: true,
                blob: async () => new Blob([samplePdfBytes], { type: 'application/pdf' }),
              }
            }
            return savedFetch(url)
          }
          const attachRes = await rc3Actions.attachFilesToNativeInput('sess_rc3_4', [
            { id: 'att_1', name: '合同.pdf', mime: 'application/pdf' },
          ])
          check(
            attachRes.ok === true &&
              attachRes.count === 1 &&
              rc3CreateDraftCalls.length === 1 &&
              rc3CreateDraftCalls[0].sessionId === 'sess_rc3_4' &&
              rc3CreateDraftCalls[0].notify === true &&
              rc3AddedAttachmentIds.length === 1 &&
              rc3AddedAttachmentIds[0].sid === 'sess_rc3_4' &&
              Array.isArray(rc3AddedAttachmentIds[0].ids) &&
              rc3AddedAttachmentIds[0].ids[0] === 'draft_rc3_1',
            `[DSH rc.3] attachFilesToNativeInput 必须调用 createDrafts(sid, files, true) 并传 string[] 给 addAttachments，实际 ${JSON.stringify({ attachRes, rc3CreateDraftCalls, rc3AddedAttachmentIds })}`,
          )
        } finally {
          globalThis.fetch = savedFetch
        }
      } finally {
        if (prevLocalStorage === undefined) delete globalThis.localStorage
        else globalThis.localStorage = prevLocalStorage
      }
    }

    // 2g) 切换邮件再切回原邮件：keepWarm 留存热会话 + rememberSession/getCachedSessionState 0ms 恢复原对话
    const prevRetains = retainedArgs.length
    const prevReleases = releasedCount
    const warm1 = []
    const warmHandle1 = actions.retainSession('sess_bound_1', (st) => warm1.push(st), { keepWarm: true })
    check(retainedArgs.length === prevRetains + 1, '[热会话] 首次 keepWarm 应调用 sessions.retain')
    currentEvents = {
      entries: [
        { event: { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: '帮我分析这封邮件' }] } } },
        { event: { seq: 2, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '这是分析结论。' }] } } } },
      ],
    }
    currentSnap = { running: false, openState: 'open', pendingSubmissions: [] }
    for (const fn of eventListeners) fn()
    actions.rememberSession({ messageKey: 'msg_a', email: 'alice@example.com', accountId: 'acc_1', sessionId: 'sess_bound_1', sent: true })

    // 切离邮件 A：release() 仅摘除当前组件监听，保留底层热连接与缓存状态
    warmHandle1.release()
    check(releasedCount === prevReleases, '[热会话] keepWarm 切离邮件时不应立刻销毁 DSH session retain')
    check(actions.getRememberedSession({ messageKey: 'msg_a', email: 'alice@example.com', accountId: 'acc_1' }) === 'sess_bound_1', '[热会话] 切回原邮件应同步命中本地会话记忆')
    check(actions.hasSentMessageContext('sess_bound_1', 'msg_a') === true, '[热会话] 切回原邮件应记住已发过首轮上下文以便直接续聊')
    const cachedA = actions.getCachedSessionState('sess_bound_1')
    check(cachedA && cachedA.items.length === 2 && cachedA.items[1].text === '这是分析结论。', '[热会话] 切回原邮件应立刻命中完整历史对话缓存')

    // 切回邮件 A：再次 retainSession 复用现有热会话，0ms 同步回显历史，无需二次 retain
    const warm2 = []
    const warmHandle2 = actions.retainSession('sess_bound_1', (st) => warm2.push(st), { keepWarm: true })
    check(retainedArgs.length === prevRetains + 1, '[热会话] 切回原邮件应复用热池连接，不重复调用 sessions.retain')
    check(warm2.length === 1 && warm2[0].items.length === 2, '[热会话] 切回原邮件应立即收到完整历史消息')
    warmHandle2.release()

    // 渲染验证：1) 未开始对话前（sessionId=""）且默认模型为"跟随 DSH 全局默认"时，仍渲染模型切换下拉框；
    // 2) 切回已聊过的邮件时，AgentMailComposer 首帧直接渲染历史对话（无空白闪回）
    const h = React.createElement
    const t = (key) => `t:mail.${key}`
    const preChatComposer = renderToStaticMarkup(
      h(
        views.HostActionsContext.Provider,
        { value: alpha4Actions },
        h(
          views.ModelCatalogContext.Provider,
          {
            value: {
              catalog: alpha4Cat.catalog,
              loading: false,
              error: '',
              unavailable: false,
              defaultModel: { provider: '', model: '', reasoningEffort: '' },
              reload: async () => {},
            },
          },
          h(views.AgentMailComposer, {
            t,
            message: { id: 'msg_brand_new', subject: '新邮件', fromAddr: 'new@example.com', date: '2026-12-07' },
          }),
        ),
      ),
    )
    check(preChatComposer.includes('data-mail-agent-model-select="true"'), '[未对话前模型切换] 未开始对话时也必须显示模型切换下拉框')
    check(
      preChatComposer.includes('data-mail-agent-bubbles="true"') &&
        preChatComposer.includes('t:mail.agentChipDraftReply') &&
        preChatComposer.indexOf('data-mail-agent-bubbles="true"') < preChatComposer.indexOf('data-mail-agent-input-bar="true"'),
      '[AI 输入栏] 首次发送消息前快捷建议应作为悬浮泡泡浮在输入栏上方',
    )
    check(
      preChatComposer.includes('data-mail-agent-input-bar="true"') &&
        preChatComposer.indexOf('data-mail-agent-input-bar="true"') < preChatComposer.indexOf('data-mail-agent-model-select="true"') &&
        preChatComposer.indexOf('<textarea') < preChatComposer.indexOf('data-mail-agent-model-select="true"'),
      '[AI 输入栏] 模型选择应位于下方一体式输入栏内部（输入框下方工具行）',
    )

    const preChatWithReasoning = renderToStaticMarkup(
      h(
        views.HostActionsContext.Provider,
        { value: alpha4Actions },
        h(
          views.ModelCatalogContext.Provider,
          {
            value: {
              catalog: {
                default: { provider: 'deepseek', model: 'deepseek-reasoner' },
                routableProviders: ['deepseek'],
                groups: [
                  {
                    id: 'deepseek',
                    name: 'DeepSeek',
                    models: [
                      {
                        id: 'deepseek-reasoner',
                        name: 'DeepSeek Reasoner',
                        reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
                      },
                    ],
                  },
                ],
                failures: [],
              },
              loading: false,
              error: '',
              unavailable: false,
              defaultModel: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' },
              reload: async () => {},
            },
          },
          h(views.AgentMailComposer, {
            t,
            message: { id: 'msg_brand_new_r', subject: '新邮件', fromAddr: 'new@example.com', date: '2026-12-07' },
          }),
        ),
      ),
    )
    check(
      preChatWithReasoning.indexOf('data-mail-agent-input-bar="true"') < preChatWithReasoning.indexOf('data-mail-agent-reasoning-select="true"') &&
        preChatWithReasoning.indexOf('<textarea') < preChatWithReasoning.indexOf('data-mail-agent-reasoning-select="true"'),
      '[AI 输入栏] 推理深度（effort）选择应与模型选择一起位于下方输入栏内部',
    )

    const restoredComposer = renderToStaticMarkup(
      h(
        views.HostActionsContext.Provider,
        { value: actions },
        h(views.AgentMailComposer, {
          t,
          message: { id: 'msg_a', accountId: 'acc_1', subject: '原邮件', fromAddr: 'Alice <alice@example.com>', date: '2026-12-07' },
        }),
      ),
    )
    check(
      restoredComposer.includes('帮我分析这封邮件') && restoredComposer.includes('这是分析结论。') && restoredComposer.includes('t:mail.agentInlineLive'),
      '[热会话恢复] 切回原邮件后首帧应直接恢复历史对话与实时会话态',
    )
    check(
      !restoredComposer.includes('data-mail-agent-bubbles="true"'),
      '[AI 输入栏] 发出第一条消息后快捷建议悬浮泡泡应自动消失',
    )

    // 插件卸载 dispose() 时彻底释放全部热池会话与监听
    actions.dispose()
    check(releasedCount === prevReleases + 1 && eventListeners.size === 0, '[热会话] dispose() 应释放全部热池引用与监听')
  } finally {
    globalThis.fetch = prevFetch
  }
}

