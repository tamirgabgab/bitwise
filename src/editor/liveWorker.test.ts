import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Terminal, WireEnd } from './document.ts'
import type { WorkerPort } from './hostLink.ts'
import { LiveHostServer } from './liveHost.ts'
import type { FromHost, HostFailed, ToHost } from './liveHost.ts'
import {
  currentScope,
  describeNode,
  restartSimulation,
  setBreakpoint,
  setSwitch,
  startLiveWorker,
  stepBack,
  stepSimulation,
  stopLiveWorker,
  switchValue,
  toggleWatch,
} from './session.ts'
import { useSim } from './simStore.ts'
import { resetEditor, useEditor } from './store.ts'

const editor = () => useEditor.getState()
const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })
const at = (component: string, port: string): WireEnd => ({ kind: 'terminal', terminal: pin(component, port) })

/** Input c1 wired to NOT gate c2, whose output goes to output c4. */
function inverter(): void {
  editor().addComponent('input', { x: 0, y: 0 })
  editor().addComponent('not', { x: 10, y: 0 })
  editor().connect(at('c1', 'out'), at('c2', 'in'))
  editor().addComponent('output', { x: 20, y: 0 })
  editor().connect(at('c2', 'out'), at('c4', 'in'))
}

/**
 * A worker that runs the real server in this thread. Messages cross through
 * `structuredClone`, as they would between threads, and wait for `deliver`.
 */
function fakeWorker() {
  const server = new LiveHostServer()
  const inbox: ToHost[] = []
  const port: WorkerPort = {
    onmessage: null,
    onerror: null,
    postMessage(message) {
      inbox.push(structuredClone(message))
    },
    terminate() {},
  }
  const answer = (data: FromHost | HostFailed) =>
    port.onmessage?.({ data: structuredClone(data) } as MessageEvent<FromHost | HostFailed>)
  return {
    port,
    inbox,
    answer,
    /** Lets the page send what it has, then the worker take it all in and answer. */
    async deliver(): Promise<void> {
      await Promise.resolve()
      while (inbox.length > 0) {
        for (const message of inbox.splice(0)) server.receive(message)
        for (const reply of server.flush()) answer(reply)
        await Promise.resolve()
      }
    },
  }
}

let worker: ReturnType<typeof fakeWorker>
let live: ReturnType<typeof startLiveWorker>

beforeEach(() => {
  resetEditor()
  worker = fakeWorker()
  live = startLiveWorker(worker.port)
})

afterEach(() => stopLiveWorker())

async function step(times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    stepSimulation()
    await worker.deliver()
  }
}

describe('the live simulation in a worker', () => {
  it('runs the circuit there and shows its values on the page', async () => {
    inverter()
    await step(4)
    expect(describeNode(pin('c4', 'in')).value).toBe(1)
    expect(setSwitch('c1', 1)).toBe(true)
    await step(4)
    expect(describeNode(pin('c4', 'in')).value).toBe(0)
    expect(useSim.getState().time).toBeGreaterThan(0)
  })

  it('shows a switch at its new value before the worker answers', async () => {
    inverter()
    await worker.deliver()
    setSwitch('c1', 1)
    expect(switchValue('c1')).toBe(1)
    await worker.deliver()
    expect(switchValue('c1')).toBe(1)
  })

  it('keeps a copy of the record of the timing diagram', async () => {
    inverter()
    toggleWatch(pin('c2', 'out'))
    await step(3)
    setSwitch('c1', 1)
    await step(3)
    const scope = currentScope()
    const row = scope.signals.at(-1)!
    expect(scope.recorder.spans(row.key, 0, scope.time + 1).map((span) => span.digit).slice(-2)).toEqual([1, 0])
  })

  it('stops at a breakpoint and goes a tick back', async () => {
    inverter()
    await step(4)
    setBreakpoint(pin('c4', 'in'), 'change')
    await worker.deliver()
    setSwitch('c1', 1)
    useSim.setState({ running: true })
    for (let i = 0; i < 6 && !useSim.getState().breakHit; i++) await step(1)
    expect(useSim.getState().breakHit).toMatchObject({ key: 'p:c4:in', digit: 0 })
    expect(useSim.getState().running).toBe(false)
    const time = useSim.getState().time
    stepBack()
    await worker.deliver()
    expect(useSim.getState().time).toBe(time - 1)
    expect(useSim.getState().breakHit).toBeNull()
  })

  it('starts over from time 0', async () => {
    inverter()
    await step(4)
    restartSimulation()
    await worker.deliver()
    expect(useSim.getState().time).toBe(0)
  })

  it('keeps the copy in step through edits, deletes and undo', async () => {
    inverter()
    await step(2)
    editor().setSelection(['c2'])
    editor().deleteSelection()
    await step(2)
    editor().undo()
    editor().addComponent('clock', { x: 0, y: 10 })
    editor().setParams('c1', { width: 3 })
    await step(6)
    editor().setParams('c1', { width: 1 })
    await step(4)
    expect(live.failed).toBe(false)
    expect(describeNode(pin('c4', 'in')).value).toBe(1)
  })

  it('runs on the page once the worker fails', async () => {
    inverter()
    await step(4)
    worker.answer({ type: 'failed', reason: 'test' })
    worker.inbox.length = 0
    setSwitch('c1', 1)
    for (let i = 0; i < 4; i++) stepSimulation()
    expect(describeNode(pin('c4', 'in')).value).toBe(0)
    expect(worker.inbox).toEqual([])
  })
})
