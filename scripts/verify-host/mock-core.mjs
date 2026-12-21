/**
 * Mock Mail Core RPC handler for scripts/verify-host.mjs.
 */
export function createMockCoreHandler({ approveCalls }) {
  const fakeAccounts = [
    {
      id: 'acc_1',
      address: 'me@example.com',
      displayName: '工作邮箱',
      imapHost: 'imap.example.com',
      imapPort: 993,
      imapSecurity: 'ssl',
      username: 'me@example.com',
      enabled: true,
      hasCredential: true,
      createdAt: '2026-11-04T12:00:00Z',
    },
  ]

  function handleMethod(method, params) {
    if (method === 'core.handshake') {
      return { protocol: 1, version: '0.1.0', dbPath: 'C:\\data\\mail.db', dataDir: 'C:\\data', schemaVersion: 1 }
    }
    if (method === 'account.list') return { accounts: fakeAccounts }
    if (method === 'account.add') return { id: 'acc_new' }
    if (method === 'account.remove') return { removed: true }
    if (method === 'oauth.start') {
      return {
        flowId: 'oauth_fake_1',
        provider: params.provider || 'google',
        status: 'pending',
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=fake',
        redirectUri: 'http://127.0.0.1:43210/oauth/callback',
        expiresAt: '2026-12-12T12:00:00Z',
      }
    }
    if (method === 'oauth.status') {
      if (params.flowId === 'oauth_done_1') {
        return {
          flowId: 'oauth_done_1',
          provider: 'google',
          status: 'completed',
          authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=done',
          redirectUri: 'http://127.0.0.1:43210/oauth/callback',
          expiresAt: '2026-12-12T12:00:00Z',
          result: {
            accountId: 'acc_gmail_oauth',
            address: 'alice@gmail.com',
            displayName: 'Alice Gmail',
            provider: 'gmail',
            protocol: 'imap',
            authType: 'oauth2',
            reauthorized: false,
          },
        }
      }
      if (params.flowId === 'oauth_done_ms') {
        return {
          flowId: 'oauth_done_ms',
          provider: 'microsoft',
          status: 'completed',
          authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=done',
          redirectUri: 'http://localhost:43211/oauth/callback',
          expiresAt: '2026-12-12T12:00:00Z',
          result: {
            accountId: 'acc_ms_graph',
            address: 'carol@contoso.com',
            displayName: 'Carol M365',
            provider: 'microsoft',
            protocol: 'graph',
            authType: 'oauth2',
            reauthorized: false,
          },
        }
      }
      return {
        flowId: params.flowId,
        provider: 'google',
        status: 'pending',
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=fake',
        redirectUri: 'http://127.0.0.1:43210/oauth/callback',
        expiresAt: '2026-12-12T12:00:00Z',
      }
    }
    if (method === 'oauth.cancel') return { flowId: params.flowId, cancelled: true }
    if (method === 'account.test') {
      if (params && params.id === 'acc_broken') {
        const error = new Error('connect failed: getaddrinfo failed')
        error.code = 'IMAP_ERROR'
        throw error
      }
      return { ok: true, folders: [{ name: 'INBOX', delimiter: '/' }] }
    }
    if (method === 'sync.status') {
      return {
        counters: {
          accounts: 1,
          messages: 42,
          unread: 3,
          unreadByFolder: { acc_1: { INBOX: 3, '客户/华东': 2 } },
          drafts: 0,
          pendingApprovals: 0,
          pendingAi: 0,
        },
        foldersByAccount: {
          acc_1: [
            { name: 'INBOX', delimiter: '/', flags: [] },
            { name: '已发送', delimiter: '/', flags: ['\\Sent'] },
            { name: '客户/华东', delimiter: '/', flags: [] },
          ],
        },
        lastSyncAt: '2026-11-04T12:30:00Z',
      }
    }
    if (method === 'sync.run') {
      return {
        accountId: params.accountId,
        folder: params.folder ?? 'INBOX',
        uidValidity: 1,
        fetched: 2,
        stored: 2,
        skipped: 0,
        lastUid: 10,
        startedAt: '2026-11-04T12:00:00Z',
        finishedAt: '2026-11-04T12:00:02Z',
      }
    }
    if (method === 'sync.reset') {
      return { accountId: params.accountId, folder: params.folder ?? 'INBOX', removed: 3 }
    }
    if (method === 'folder.list' || method === 'folder.refresh') {
      return {
        accountId: params.accountId,
        folders: [
          { name: 'INBOX', delimiter: '/', flags: [] },
          { name: '已发送', delimiter: '/', flags: ['\\Sent'] },
          { name: '草稿', delimiter: '/', flags: ['\\Drafts'] },
          { name: '已删除邮件', delimiter: '/', flags: ['\\Trash'] },
          { name: '垃圾邮件', delimiter: '/', flags: ['\\Junk'] },
          { name: '客户/华东', delimiter: '/', flags: [] },
          { name: '[Gmail]/All Mail', delimiter: '/', flags: ['\\All'] },
        ],
      }
    }
    if (method === 'message.search') {
      return { total: 1, messages: [{ id: 'msg_1', subject: '合同确认', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z', snippet: '…«合同»…' }] }
    }
    if (method === 'contact.list') {
      return { contacts: [{ id: 'con_1', name: '张三', email: 'z@b.com', phone: '', company: 'CBE', title: '', notes: '', groupId: '' }] }
    }
    if (method === 'contact.suggest') {
      return {
        items: [
          { email: 'z@b.com', name: '张三', company: 'CBE', groupName: 'VIP客户', source: 'contact', lastDate: '' },
          { email: 'history@partner.org', name: 'Partner', company: '', groupName: '', source: 'history', lastDate: '2026-12-09T10:00:00Z' },
        ],
      }
    }
    if (method === 'contact.add') return { id: params.id || 'con_new', updated: Boolean(params.id) }
    if (method === 'contact.update') return { updated: true }
    if (method === 'contact.remove') return { removed: true }
    if (method === 'contactGroup.list') {
      return {
        groups: [{ id: 'grp_vip', name: 'VIP客户', contactCount: 1, builtin: false, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }],
        uncategorizedCount: 1,
        blacklistCount: 0,
      }
    }
    if (method === 'contactGroup.create') {
      return { group: { id: 'grp_new', name: params.name, contactCount: 0, builtin: false, createdAt: '2026-12-08T00:00:00Z', updatedAt: '2026-12-08T00:00:00Z' } }
    }
    if (method === 'contactGroup.delete') return { deleted: true, id: params.id }
    if (method === 'blocklist.list') return { blocked: [{ email: 'spam@bad.org', reason: '', createdAt: '2026-12-08T00:00:00Z' }] }
    if (method === 'blocklist.add') return { email: params.email, blocked: true, contactId: 'con_blk', movedMessages: 1 }
    if (method === 'blocklist.remove') return { email: params.email, blocked: false, removed: true }
    if (method === 'template.list') {
      return { templates: [{ id: 'tpl_1', name: '报价回复', subject: 'Re', body: '你好' }] }
    }
    if (method === 'template.get') {
      return { template: { id: params.id, name: '报价回复', subject: 'Re', body: '你好' } }
    }
    if (method === 'template.add') return { id: params.id || 'tpl_new', updated: Boolean(params.id) }
    if (method === 'template.update') return { id: params.id, updated: true }
    if (method === 'template.remove') return { removed: true }
    if (method === 'draft.list') {
      return {
        drafts: [{ id: 'drf_1', accountId: 'acc_1', to: 'x@b.com', subject: '报价回复', contentHash: 'h1', status: 'approved', updatedAt: '2026-11-04T10:00:00Z' }],
      }
    }
    if (method === 'draft.save') return { id: params.draftId ?? 'drf_new', contentHash: 'deadbeef', status: 'draft' }
    if (method === 'draft.get') {
      return { id: params.id, accountId: 'acc_1', to: 'x@b.com', cc: '', subject: '报价回复', body: '正文', contentHash: 'h1', status: 'approved' }
    }
    if (method === 'draft.remove') return { removed: true }
    if (method === 'draft.sendDirect') {
      return { sent: true, messageId: '<direct@example>', executedAt: '2026-12-08T00:00:00Z' }
    }
    if (method === 'approval.list') {
      return {
        pending: [{ id: 'apr_1', draftId: 'drf_1', action: 'send', contentHash: 'h1', status: 'pending', expiresAt: '2026-11-05T10:00:00Z' }],
        history: [{ id: 'apr_0', draftId: 'drf_1', action: 'send', contentHash: 'h0', status: 'sent', createdAt: '2026-11-03T10:00:00Z' }],
      }
    }
    if (method === 'approval.request') return { id: 'apr_new', draftId: params.draftId, contentHash: 'h1', expiresAt: '2026-11-05T10:00:00Z' }
    if (method === 'approval.approve') {
      approveCalls.push(params)
      return { approved: true }
    }
    if (method === 'approval.reject') return { rejected: true }
    if (method === 'action.execute') return { sent: true, messageId: '<msg@example>', executedAt: '2026-11-04T10:05:00Z' }
    if (method === 'thread.list') {
      return {
        threads: [
          { threadId: 'thr_1', subject: '报价回复', messageCount: 2, lastDate: '2026-11-04T10:00:00Z', unreadCount: 1, participants: ['a@b.com'] },
        ],
      }
    }
    if (method === 'thread.get') return { threadId: params.threadId, subject: '报价回复', messages: [{ id: 'm1' }, { id: 'm2' }] }
    if (method === 'history.backfill') return { fetched: 1, stored: 1, oldestDate: '2026-10-01T00:00:00Z' }
    if (method === 'admin.backup') return { path: 'C:\\data\\backups\\mail-20261104-120000.db', size: 4096, createdAt: '2026-11-04T12:00:00Z' }
    if (method === 'admin.backups') {
      return { backups: [{ path: 'C:\\data\\backups\\mail-20261104-120000.db', size: 4096, createdAt: '2026-11-04T12:00:00Z' }] }
    }
    if (method === 'message.delete') return { deleted: true, trashed: params.permanent !== true, localOnly: false }
    if (method === 'message.restore') return { restored: true, folder: params.folder ?? 'INBOX' }
    if (method === 'attachment.text') {
      return { filename: 'quote.pdf', kind: 'pdf', chars: 12, truncated: false, text: 'Quote detail' }
    }
    if (method === 'attachment.list') {
      return {
        attachments: [
          {
            id: 'att_1',
            messageId: 'msg_1',
            accountId: 'acc_1',
            subject: '报价回复',
            fromAddr: 'a@b.com',
            filename: '报价表.xlsx',
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: 2048,
            fetchedAt: '',
          },
        ],
      }
    }
    if (method === 'attachment.deleteLocal') return { deleted: true, id: params.id, freedBytes: 2048 }
    if (method === 'attachment.dismiss') return { id: params.id, dismissedAt: '2026-11-05T00:00:00Z' }
    if (method === 'attachment.fetch') {
      return { id: params.id, path: 'C:\\data\\attachments\\msg_1\\报价表.xlsx', size: 2048, sha256: 'abc123', fetchedAt: '2026-11-04T12:00:00Z' }
    }
    if (method === 'todo.list') {
      return {
        todos: [
          { messageId: 'msg_1', accountId: 'acc_1', subject: '报价回复', fromAddr: 'a@b.com', date: '2026-11-04T09:12:00Z', folder: 'INBOX', todoState: 'pending', hasSummary: true, attachmentCount: 1 },
        ],
      }
    }
    if (method === 'todo.set') return { messageId: params.messageId, state: params.state }
    if (method === 'summary.save') return { id: 'sum_1', createdAt: '2026-11-04T12:00:00Z' }
    if (method === 'summary.delete') return { deleted: true, id: params.id }
    if (method === 'summary.list') return { summaries: [{ id: 'sum_1', messageId: 'msg_1', category: '合同协议', summary: '旧总结', createdAt: '2026-11-03T00:00:00Z' }] }
    if (method === 'summary.context') {
      return {
        message: { id: params.messageId, subject: '报价回复', fromAddr: 'a@b.com' },
        thread: [{ id: 'msg_0', subject: '报价回复' }],
        related: [{ id: 'msg_2', subject: '报价回复（续）', reason: '同一发件人：a@b.com' }],
        summaries: [{ messageId: 'msg_1', category: '合同协议', summary: '旧总结', keyPoints: [] }],
        attachments: [{ id: 'att_1', filename: '报价表.xlsx', size: 2048, fetchedAt: '' }],
      }
    }
    if (method === 'kbFolder.list') {
      return {
        folders: [{ id: 'kbf_1', name: '项目合同', parentId: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', itemCount: 1 }],
        items: [{ folderId: 'kbf_1', itemKind: 'attachment', itemId: 'att_1', addedAt: '2026-12-01T00:00:00Z' }],
      }
    }
    if (method === 'kbFolder.create') {
      return { folder: { id: 'kbf_new', name: params.name, parentId: params.parentId || '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', itemCount: 0 } }
    }
    if (method === 'kbFolder.rename') {
      return { folder: { id: params.id, name: params.name, parentId: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', itemCount: 1 } }
    }
    if (method === 'kbFolder.move') {
      return { folder: { id: params.id, name: '项目合同', parentId: params.parentId || '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', itemCount: 1 } }
    }
    if (method === 'kbFolder.delete') return { deleted: true, id: params.id }
    if (method === 'kbFolder.assign') return { folderId: params.folderId, assigned: Array.isArray(params.items) ? params.items.length : 1 }
    if (method === 'kbFolder.unassign') return { removed: true, folderId: params.folderId, itemKind: params.itemKind, itemId: params.itemId }
    if (method === 'kbFolder.clearItems') return { cleared: Array.isArray(params.items) ? params.items.length : 1 }
    if (method === 'entity.list') {
      return {
        entities: [
          {
            id: 'ent_acme',
            kind: 'company',
            name: 'Acme Corp',
            normKey: 'acme corp',
            aliases: ['Acme'],
            email: '',
            company: '',
            notes: '',
            source: 'summary',
            messageCount: 2,
            summaryCount: 1,
            attachmentCount: 1,
            lastActivityAt: '2026-12-10T10:00:00Z',
          },
        ],
      }
    }
    if (method === 'entity.get') {
      return {
        entity: {
          id: params.id || 'ent_acme',
          kind: 'company',
          name: 'Acme Corp',
          aliases: ['Acme'],
          email: '',
          company: '',
          notes: '',
          source: 'summary',
          messageCount: 1,
          summaryCount: 1,
          attachmentCount: 0,
        },
        messages: [{ id: 'msg_1', subject: '报价单', fromAddr: 'a@acme.example', date: '2026-12-10T10:00:00Z', folder: 'INBOX' }],
        summaries: [{ id: 'sum_1', messageId: 'msg_1', subject: '报价单', category: '报价询价', summary: 'Acme 报价', createdAt: '2026-12-10T10:00:00Z' }],
        attachments: [],
        contacts: [],
      }
    }
    if (method === 'entity.save') {
      return {
        entity: {
          id: params.id || 'ent_new',
          kind: params.kind,
          name: params.name,
          aliases: params.aliases || [],
          email: params.email || '',
          company: params.company || '',
          notes: params.notes || '',
          source: 'manual',
        },
      }
    }
    if (method === 'entity.remove') return { removed: true }
    if (method === 'entity.merge') return { entity: { id: params.targetId, kind: 'company', name: 'Acme Corp', aliases: ['Merged'] } }
    if (method === 'entity.rebuild') return { entities: 1, mentions: 2, summariesScanned: 1, contactsScanned: 1 }
    if (method === 'action.list') {
      return {
        items: [
          {
            id: 'act_1',
            kind: 'send',
            source: 'direct',
            action: 'send',
            result: 'sent',
            error: '',
            timestamp: '2026-12-13T10:00:00Z',
            approvalId: 'direct-user-send',
            draftId: 'drf_1',
            accountId: 'acc_1',
            accountAddress: 'a@example.com',
            to: 'b@example.com',
            subject: '人工直发主题',
            contentHash: 'deadbeef1234',
            decidedVia: 'ui-direct',
            decidedBy: 'user',
          },
        ],
        total: 1,
        limit: params.limit || 50,
        offset: params.offset || 0,
        hasMore: false,
      }
    }
    if (method === 'admin.cleanup') return { candidates: 3, cleaned: params.dryRun ? 0 : 2, skippedNoSummary: 1, skippedTodo: 0, dryRun: Boolean(params.dryRun) }
    if (method === 'admin.rebasePaths') return { updated: 0 }
    if (method === 'account.setSignature') return { accountId: params.accountId, signatureHtml: params.html }
    if (method === 'account.updateCredential') return { id: params.id, updatedAt: '2026-11-05T00:00:00Z' }
    if (method === 'idle.stop') return { stopped: ['acc_1'] }
    if (method === 'idle.start') return { started: ['acc_1'], skipped: [] }
    if (method === 'contactSession.get') {
      return params.email === 'a@b.com'
        ? { sessionId: 'sess_1', workspaceId: 'ws_1', title: 'A', updatedAt: '2026-11-04T12:00:00Z' }
        : { sessionId: '', workspaceId: '', title: '', updatedAt: '' }
    }
    if (method === 'contactSession.set') {
      return {
        sessionId: params.sessionId,
        workspaceId: params.workspaceId ?? '',
        title: params.title ?? '',
        updatedAt: '2026-11-04T12:00:00Z',
      }
    }
    if (method === 'message.list') {
      return {
        total: 1,
        messages: [
          {
            id: 'msg_1',
            accountId: 'acc_1',
            folder: 'INBOX',
            uid: 10,
            subject: '合同确认',
            fromAddr: 'a@b.com',
            toAddr: 'me@b.com',
            date: '2026-11-04T09:12:00Z',
            snippet: '正文前 200 字',
            seen: false,
          },
        ],
      }
    }
    if (method === 'message.markSeen') return { updated: params.ids.length, skipped: 0, remote: true }
    if (method === 'message.markAllRead') return { updated: 12, remote: true }
    if (method === 'message.move') return { moved: params.ids.length, skipped: 0, failed: 0, errors: [] }
    if (method === 'message.markRead') return { seen: true, remote: false }
    if (method === 'message.get') {
      if (params && params.id === 'missing') {
        const error = new Error('message not found')
        error.code = 'NOT_FOUND'
        throw error
      }
      return {
        id: params.id,
        accountId: 'acc_1',
        folder: 'INBOX',
        uid: 10,
        subject: '合同确认',
        fromAddr: 'a@b.com',
        toAddr: 'me@b.com',
        ccAddr: '',
        date: '2026-11-04T09:12:00Z',
        snippet: '正文前 200 字',
        text: '这是一封测试邮件的正文。',
        html: '',
        size: 4812,
        seen: false,
        threadId: 'acc_1:<root@example>',
      }
    }
    if (method === 'calendar.sources') {
      return {
        sources: [
          {
            id: 'local_default',
            accountId: '',
            name: '本地日历',
            kind: 'local',
            color: '#3b82f6',
            enabled: true,
            hasCredential: false,
            reuseAccountCredential: false,
            readOnly: false,
          },
        ],
        presets: [{ id: 'aliyun', name: '阿里邮箱', caldavUrl: 'https://caldav.mxhichina.com/', hint: '' }],
        pendingInvites: 1,
      }
    }
    if (method === 'calendar.sourceSave') {
      return {
        source: {
          id: params.id || 'csrc_1',
          accountId: params.accountId || '',
          name: params.name || '工作日历',
          kind: params.kind || 'caldav',
          caldavUrl: params.caldavUrl || '',
          calendarUrl: params.calendarUrl || '',
          username: params.username || '',
          hasCredential: Boolean(params.password || params.reuseAccountCredential),
          reuseAccountCredential: params.reuseAccountCredential === true,
          color: params.color || '#10b981',
          enabled: params.enabled !== false,
        },
      }
    }
    if (method === 'calendar.sourceDelete') return { removed: true }
    if (method === 'calendar.discover') {
      return {
        ok: true,
        calendars: [{ calendarUrl: 'https://dav.example.com/u/work/', calendarHomeUrl: 'https://dav.example.com/u/', name: '工作日历', color: '#10b981', ctag: 'c1', readOnly: false }],
      }
    }
    if (method === 'calendar.sync') {
      return { results: [{ sourceId: params.sourceId || 'csrc_1', skipped: false, pushed: 1, pulled: 1, deleted: 0, conflicts: 0 }] }
    }
    if (method === 'calendar.resolveConflict') {
      return { resolved: true, strategy: params.strategy, event: { id: params.eventId, syncState: 'synced', hasConflict: false } }
    }
    if (method === 'calendar.list') {
      return {
        start: params.start || '2026-12-01T00:00:00Z',
        end: params.end || '2026-12-31T23:59:59Z',
        events: [
          {
            id: 'evt_1',
            sourceId: 'local_default',
            uid: 'evt-1@dsh',
            title: '产品周会',
            startAt: '2026-12-15T02:00:00Z',
            endAt: '2026-12-15T03:00:00Z',
            timezone: 'Asia/Shanghai',
            allDay: false,
            location: '3F 会议室',
            status: 'confirmed',
            busyStatus: 'busy',
          },
        ],
      }
    }
    if (method === 'calendar.get') {
      return {
        event: {
          id: params.id || 'evt_1',
          sourceId: 'local_default',
          uid: 'evt-1@dsh',
          title: '产品周会',
          startAt: '2026-12-15T02:00:00Z',
          endAt: '2026-12-15T03:00:00Z',
          timezone: 'Asia/Shanghai',
          allDay: false,
          location: '3F 会议室',
          attendees: [{ email: 'bob@example.com', name: 'Bob', status: 'accepted' }],
        },
        sourceMessage: { id: 'msg_1', subject: '合同确认' },
      }
    }
    if (method === 'calendar.save') {
      return {
        event: {
          id: params.id || 'evt_new',
          sourceId: params.sourceId || 'local_default',
          uid: 'evt-new@dsh',
          title: params.title || '新会议',
          startAt: params.startAt || '2026-12-16T02:00:00Z',
          endAt: params.endAt || '2026-12-16T03:00:00Z',
          syncState: 'synced',
        },
        conflicts: [],
      }
    }
    if (method === 'calendar.delete') return { deleted: true, mode: params.scope === 'occurrence' ? 'excluded_occurrence' : 'hard_delete' }
    if (method === 'calendar.conflicts') return { conflicts: [] }
    if (method === 'calendar.freeBusy') {
      return {
        busy: [{ startAt: '2026-12-15T02:00:00Z', endAt: '2026-12-15T03:00:00Z' }],
        freeSlots: [{ startAt: '2026-12-15T03:00:00Z', endAt: '2026-12-15T06:00:00Z', durationMinutes: 180 }],
      }
    }
    if (method === 'calendar.importIcs') return { imported: 1, events: [{ id: 'evt_imp' }] }
    if (method === 'calendar.exportIcs') return { filename: 'dsh-calendar.ics', ics: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', count: 1 }
    if (method === 'calendar.invitesForMessage') {
      return {
        invites: [
          {
            id: 'inv_1',
            messageId: params.messageId,
            uid: 'inv-uid-1',
            method: 'REQUEST',
            title: '客户方案评审',
            startAt: '2026-12-18T06:00:00Z',
            endAt: '2026-12-18T07:00:00Z',
            rsvpStatus: 'none',
          },
        ],
      }
    }
    if (method === 'calendar.importInvite') return { event: { id: 'evt_from_inv', title: '客户方案评审', startAt: '2026-12-18T06:00:00Z', endAt: '2026-12-18T07:00:00Z' }, invite: { id: params.inviteId, linkedEventId: 'evt_from_inv' } }
    if (method === 'calendar.rsvpDirect') return { sent: true, messageId: '<rsvp@example>', invite: { id: params.inviteId, rsvpStatus: params.status }, event: { id: 'evt_rsvp' } }
    if (method === 'calendar.sendInviteDirect') return { sent: true, messageId: '<inv@example>', to: 'bob@example.com', method: params.method || 'REQUEST', executedAt: '2026-12-10T00:00:00Z' }
    if (method === 'calendar.prepareInviteDraft') {
      return {
        draftId: 'dft_cal_1',
        accountId: 'acc_1',
        to: 'bob@example.com',
        subject: '邀请：产品周会',
        calendarMethod: params.inviteId ? 'REPLY' : params.method || 'REQUEST',
        contentHash: 'abc123',
        status: 'draft',
      }
    }
    if (method === 'calendar.dueReminders') return { reminders: [] }
    if (method === 'calendar.snoozeReminder') return { eventId: params.eventId, snoozedUntil: '2026-12-15T02:05:00Z' }

    const error = new Error(`unknown method ${method}`)
    error.code = 'UNKNOWN_METHOD'
    throw error
  }

  return { fakeAccounts, handleMethod }
}
