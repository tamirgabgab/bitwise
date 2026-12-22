import { LiveHostServer } from './liveHost.ts'
import type { HostFailed, ToHost } from './liveHost.ts'

/*
 * The worker that runs the live simulation (`liveHost.ts`). Messages that
 * arrive together are answered together, once they have all been taken in.
 */

const server = new LiveHostServer()
let failed = false
let pending = false

function fail(error: unknown): void {
  failed = true
  const message: HostFailed = { type: 'failed', reason: error instanceof Error ? error.message : String(error) }
  self.postMessage(message)
}

function answer(): void {
  pending = false
  if (failed) return
  try {
    for (const reply of server.flush()) self.postMessage(reply)
  } catch (error) {
    fail(error)
  }
}

self.onmessage = (event: MessageEvent<ToHost>) => {
  if (failed) return
  try {
    server.receive(event.data)
  } catch (error) {
    fail(error)
    return
  }
  if (!pending) {
    pending = true
    setTimeout(answer, 0)
  }
}
