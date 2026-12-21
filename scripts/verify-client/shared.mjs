import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

export { assert, React, renderToStaticMarkup }

const here = dirname(fileURLToPath(import.meta.url))
export const clientPath = resolve(here, '..', '..', 'packages', 'dsh-mail-plugin', 'lib', 'client.js')
export const source = readFileSync(clientPath, 'utf8')

export const failures = []
export function check(condition, message) {
  if (!condition) failures.push(message)
}

/** 每次调用都重新执行一遍 client.js（它会往 window 上挂 loader）。 */
export function loadClient(requireImpl) {
  let captured
  globalThis.window = { __ModuleLoader__: { load: (definition) => (captured = definition) } }
  new Function(source)()
  if (!captured) throw new Error('client.js 没有调用 window.__ModuleLoader__.load')
  const module = captured.factory(requireImpl)
  return { id: captured.id, module }
}

export function makeFakeCtx(dictionaries, registrations) {
  return {
    effect: (fn) => fn(),
    locale: {
      register: (ns, lang, dict) => {
        dictionaries.push({ ns, lang, dict })
        return () => {}
      },
      bind: (ns) => (key) => `t:${ns}.${key}`,
    },
    slots: {
      inject: (_owner, install) => install(),
      register: (options, component) => {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
}

export function checkRegistrations(id, module, dictionaries, registrations) {
  check(id === 'dsh-email-plugin', `loader id 应为 dsh-email-plugin，实际 ${id}`)
  check(Boolean(module && typeof module.apply === 'function'), 'client 模块没有导出 apply')
  check(dictionaries.length === 2, `locale 字典应注册 2 份，实际 ${dictionaries.length}`)
  check(
    dictionaries.every((entry) => entry.ns === 'mail'),
    'locale 命名空间应为 mail',
  )
  const main = registrations.find((entry) => entry.options.name === 'main')
  const panellist = registrations.find((entry) => entry.options.name === 'sidebar.panellist')
  const trailing = registrations.find((entry) => entry.options.name === 'sidebar.panellist.trailing')
  check(Boolean(main), '没有注册 main 面板')
  check(Boolean(panellist), '没有注册 sidebar.panellist 入口')
  check(Boolean(trailing), '没有注册 sidebar.panellist.trailing 角标入口')
  check(Boolean(main && panellist && main.options.key === panellist.options.id), 'main.key 与 sidebar.panellist.id 必须相同')
  check(Boolean(trailing && main && trailing.options.id === main.options.key), 'sidebar.panellist.trailing.id 必须与 main.key 相同')
  check(Boolean(panellist && typeof panellist.options.label === 'function'), 'panellist.label 应为函数')
  return { main, panellist, trailing }
}

let componentSeq = 0
let currentComponent = null
let hookCursor = 0
export const hookStates = new Map()
export const pendingEffects = []
export const shimState = { dirty: false }

function hookKey() {
  const id = (currentComponent.__probeId ??= ++componentSeq)
  return `${id}:${hookCursor++}`
}

export const reactShim = {
  Fragment: ({ children }) => children,
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  createContext(defaultValue) {
    const context = { _currentValue: defaultValue }
    context.Provider = ({ value, children }) => {
      const previous = context._currentValue
      context._currentValue = value
      try {
        return render(children)
      } finally {
        context._currentValue = previous
      }
    }
    return context
  },
  useContext: (context) => context._currentValue,
  useState(initial) {
    const key = hookKey()
    if (!hookStates.has(key)) hookStates.set(key, typeof initial === 'function' ? initial() : initial)
    return [
      hookStates.get(key),
      (next) => {
        const previous = hookStates.get(key)
        hookStates.set(key, typeof next === 'function' ? next(previous) : next)
        shimState.dirty = true
      },
    ]
  },
  useEffect: (effect) => pendingEffects.push(effect),
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (initial) => ({ current: initial }),
}
reactShim.default = reactShim

export function render(node) {
  if (node === null || node === undefined) return node
  if (typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(render)
  const { type, props, children } = node
  if (typeof type === 'function') {
    const savedComponent = currentComponent
    const savedCursor = hookCursor
    currentComponent = type
    hookCursor = 0
    try {
      return render(type({ ...props, children }))
    } finally {
      currentComponent = savedComponent
      hookCursor = savedCursor
    }
  }
  return { type, props, children: (children ?? []).map(render) }
}

export function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}

export function texts(node) {
  const out = []
  walk(node, (element) => {
    for (const child of element.children ?? []) if (typeof child === 'string') out.push(child)
  })
  return out
}

export function findButtonByText(node, label) {
  let found
  walk(node, (element) => {
    if (found || element.type !== 'button') return
    const own = (element.children ?? []).filter((child) => typeof child === 'string')
    if (own.includes(label) || texts(element).includes(label)) found = element
  })
  return found
}

export const flush = () => new Promise((resolve) => setImmediate(resolve))

export const statusPayload = {
  plugin: 'dsh-email-plugin',
  version: '0.5.3',
  phase: 'phase1',
  startedAt: '2026-11-04T11:44:48.184Z',
  syncIntervalMs: 300000,
  core: {
    state: 'ready',
    python: 'C:\\python\\python.exe',
    coreDir: 'C:\\core',
    dataDir: 'C:\\data',
    platform: 'win32',
    credentialStore: 'windows-dpapi',
    version: '0.1.0',
    dbPath: 'C:\\data\\mail.db',
    error: null,
  },
  accounts: [],
  accountsError: null,
  counters: { accounts: 0, messages: 0, unread: 0, drafts: 0, pendingApprovals: 0, pendingAi: 0 },
  lastSyncAt: '',
}

export const fetchCalls = []
export function resetDefaultFetch() {
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), body: init && init.body ? String(init.body) : '' })
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, value: statusPayload }),
    }
  }
}
resetDefaultFetch()

export const t = (key) => `t:mail.${key}`
