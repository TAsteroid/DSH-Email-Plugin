import { PassThrough } from 'node:stream'

/**
 * Create an in-memory fake Mail Core JSON-RPC child process.
 *
 * Shared by scripts/verify-host.mjs and scripts/verify-security-faults.mjs.
 * Supports both synchronous and asynchronous responders, clean `core.shutdown`
 * termination, and simulated crashes via `crash(code)`.
 */
export function createFakeCoreChild({ responder, onRequest } = {}) {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  let resolveDone
  const done = new Promise((resolve) => {
    resolveDone = resolve
  })
  let alive = true

  const finish = (exitCode = 0, signal = null) => {
    if (!alive) return
    alive = false
    resolveDone({ exitCode, signal })
  }

  const ctrl = {
    crash: (code = 1) => finish(code, null),
  }

  const writeResponse = (payload) => {
    if (!alive) return
    stdout.write(`${JSON.stringify(payload)}\n`)
  }

  stdin.on('data', (chunk) => {
    if (!alive) return
    for (const raw of String(chunk).split('\n')) {
      const line = raw.trim()
      if (!line) continue
      const request = JSON.parse(line)
      if (onRequest) onRequest(request)
      try {
        const outcome = responder(request.method, request.params || {}, ctrl)
        if (outcome && typeof outcome.then === 'function') {
          outcome.then(
            (result) => {
              writeResponse({ id: request.id, ok: true, result })
              if (request.method === 'core.shutdown') setImmediate(() => finish(0, null))
            },
            (error) => {
              writeResponse({
                id: request.id,
                ok: false,
                error: { code: error?.code ?? 'INTERNAL', message: error?.message ?? String(error) },
              })
            },
          )
        } else {
          writeResponse({ id: request.id, ok: true, result: outcome })
          if (request.method === 'core.shutdown') setImmediate(() => finish(0, null))
        }
      } catch (error) {
        writeResponse({
          id: request.id,
          ok: false,
          error: { code: error?.code ?? 'INTERNAL', message: error?.message ?? String(error) },
        })
      }
    }
  })

  stdin.on('end', () => setImmediate(() => finish(0, null)))

  return {
    stdin,
    stdout,
    stderr,
    done,
    terminate: () => finish(0, 'SIGTERM'),
    crash: (code = 137) => finish(code, 'SIGKILL'),
  }
}
