import { dictionary, language } from '../i18n/index.ts'
import type { CircuitDoc } from './document.ts'
import { doJob } from './offlineJobs.ts'
import type { OfflineJob } from './offlineJobs.ts'
import type { Circuits } from './subcircuit.ts'
import type { ParsedTests, TestRun } from './testTable.ts'

/*
 * Long runs on a copy of a circuit go to a Web Worker, so the page keeps
 * drawing and answering while they run. Where there is no worker (Node, a
 * test, a browser that will not start one) or the worker fails, the job
 * runs in place: the answer is the same, only the page waits.
 *
 * The live simulation stays on the page: every frame reads its values at
 * once, and `SimRunner` keeps a frame to at most 2000 ticks.
 */

interface Waiting {
  readonly job: OfflineJob
  readonly resolve: (result: unknown) => void
  readonly reject: (error: Error) => void
}

let worker: Worker | null | undefined
let told: string | undefined
let nextId = 1
const waiting = new Map<number, Waiting>()

/** Lets the worker go and finishes what it had in place. */
function giveUp(): void {
  worker?.terminate()
  worker = null
  for (const [id, job] of waiting) {
    waiting.delete(id)
    try {
      job.resolve(doJob(job.job))
    } catch (error) {
      job.reject(error instanceof Error ? error : new Error(String(error)))
    }
  }
}

function workerOf(): Worker | null {
  if (worker !== undefined) return worker
  if (typeof Worker === 'undefined') return (worker = null)
  try {
    worker = new Worker(new URL('./offline.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return (worker = null)
  }
  worker.onmessage = (event: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const job = waiting.get(event.data.id)
    if (!job) return
    waiting.delete(event.data.id)
    if (event.data.error !== undefined) job.reject(new Error(event.data.error))
    else job.resolve(event.data.result)
  }
  worker.onerror = giveUp
  worker.onmessageerror = giveUp
  return worker
}

/** Does a job in the worker, or in place when there is none. */
function offline<T>(job: OfflineJob): Promise<T> {
  const runner = workerOf()
  if (!runner) return Promise.resolve().then(() => doJob(job) as T)
  if (told !== language()) {
    runner.postMessage({ kind: 'language', language: language(), dictionary: dictionary() })
    told = language()
  }
  return new Promise<T>((resolve, reject) => {
    const id = nextId++
    waiting.set(id, { job, resolve: resolve as (result: unknown) => void, reject })
    try {
      runner.postMessage({ kind: 'job', id, job })
    } catch {
      giveUp()
    }
  })
}

/** `runTests`, off the page. */
export function runTestsOffline(doc: CircuitDoc, circuits: Circuits, radix: number, tests: ParsedTests): Promise<TestRun | undefined> {
  return offline({ kind: 'run-tests', doc, circuits, radix, tests })
}

/** `fillTests`, off the page. */
export function fillTestsOffline(doc: CircuitDoc, circuits: Circuits, radix: number): Promise<string> {
  return offline({ kind: 'fill-tests', doc, circuits, radix })
}
