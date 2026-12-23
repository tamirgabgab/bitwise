import { patchSnapshot } from '../core/index.ts'
import type { ComponentId, PinRef, SimSnapshot, Simulator } from '../core/index.ts'
import type { JournaledSimulator, SimOp } from './journaledSim.ts'
import type { FromHost, HostCommand, HostFailed, ToHost } from './liveHost.ts'
import { Recorder } from './scope.ts'
import type { ScopeValue } from './scope.ts'
import { SimHost, applyRecord } from './simHost.ts'
import type { HostBreak, HostReport, HostRow } from './simHost.ts'
import type { SimSpeed } from './simRunner.ts'

/*
 * How the page drives the host of a circuit (`simHost.ts`): in place, or in
 * a worker. Either way the page reads every value from its own simulator;
 * with a worker, that one is a copy the worker's snapshots are restored into.
 * What a command comes to is told through `onReport`, at once in place and
 * when the worker answers otherwise.
 */

export interface HostLink {
  /** The record of the timing diagram, or a copy kept in step with it. */
  readonly recorder: Recorder
  readonly heat: ReadonlyMap<ComponentId, number>
  readonly oscillating: boolean
  readonly canStepBack: boolean
  /** The simulator parts evaluated at the current tick. */
  readonly evaluated: readonly ComponentId[]
  setRows(rows: readonly HostRow[]): void
  setBreaks(list: readonly HostBreak[]): void
  /** Notes the rows now; a worker does it whenever it answers. */
  record(): void
  advance(seconds: number, speed: SimSpeed, heat: boolean): void
  step(heat: boolean): void
  stepBack(): void
  stepToEdge(clocks: readonly PinRef[], heat: boolean): void
  /** Moves a paused circuit on by `count` ticks (`SimRunner.stepTicks`). */
  stepTicks(count: number, heat: boolean): void
  /** What follows the simulator being started over, which the page does first. */
  restart(): void
  nudge(): void
  clearHeat(): void
  backfill(key: string, from: string, digit: number): void
  /** Forgets the circuit, which is gone. */
  drop(): void
}

type Reporter = (report: HostReport) => void

/** How long one frame may simulate on the page, in milliseconds, so drawing goes on. */
const PAGE_BUDGET = 12

/** A host that runs on the page. */
export function localLink(host: SimHost, onReport: Reporter): HostLink {
  return {
    recorder: host.recorder,
    heat: host.heat,
    get oscillating() {
      return host.runner.oscillating
    },
    get canStepBack() {
      return host.runner.canStepBack
    },
    get evaluated() {
      return host.sim.evaluated
    },
    setRows: (rows) => host.setRows(rows),
    setBreaks: (list) => host.setBreaks(list),
    record: () => host.record(),
    advance(seconds, speed, heat) {
      host.heatOn = heat
      const report = host.advance(seconds, speed, PAGE_BUDGET)
      if (report.moved || report.hit) onReport(report)
    },
    step(heat) {
      host.heatOn = heat
      onReport(host.step())
    },
    stepBack: () => onReport(host.stepBack()),
    stepToEdge(clocks, heat) {
      host.heatOn = heat
      onReport(host.stepToEdge(clocks))
    },
    stepTicks(count, heat) {
      host.heatOn = heat
      onReport(host.stepTicks(count))
    },
    restart: () => onReport(host.restart()),
    nudge: () => host.nudge(),
    clearHeat: () => host.clearHeat(),
    backfill: (key, from, digit) => host.backfill(key, from, digit),
    drop() {},
  }
}

/** What the page needs of a worker; a test hands in one of its own. */
export interface WorkerPort {
  postMessage(message: ToHost): void
  terminate(): void
  onmessage: ((event: MessageEvent<FromHost | HostFailed>) => void) | null
  onerror: ((event: Event) => void) | null
}

/** Answers whose snapshot will not restore, in a row, before giving up on the worker. */
const MISMATCH_LIMIT = 3

/** How long after the page last asked a run at full speed goes on by itself, in milliseconds. */
const FLAT_OUT = 100

/** The most real time one `advance` may carry, as on the page. */
const MOST_SECONDS = 0.1

interface Remote extends HostLink {
  readonly sim: Simulator
  readonly onReport: Reporter
  readonly seen: Map<string, ScopeValue>
  heat: Map<ComponentId, number>
  oscillating: boolean
  canStepBack: boolean
  evaluated: readonly ComponentId[]
  /** The `seq` of the latest `advance`, or 0 when none is waiting for an answer. */
  waiting: number
  /**
   * While the circuit runs at full speed: when the page last asked and
   * whether the heat map counts. The next round is then asked for as soon
   * as an answer comes, so the worker never waits for a frame.
   */
  flat: { readonly at: number; readonly heat: boolean } | null
  /** Real time that passed while an `advance` was out. */
  owed: number
  rows: string
  breaks: string
  /** A copy of the snapshot the last answer described, for the next to change. */
  base: SimSnapshot | undefined
}

/**
 * The worker of the live simulation, as the page sees it: it hands out a
 * link for each simulator, sends what changes, and restores what comes back.
 */
export class LiveWorker {
  private readonly port: WorkerPort
  private readonly links = new Map<number, Remote>()
  private journal: (readonly [number, SimOp])[] = []
  private seq = 0
  private queued = false
  private mismatches = 0
  private stopped = false
  /** Called once when the worker fails; the page then runs every circuit itself. */
  onFail: (reason: string) => void = () => {}

  constructor(port: WorkerPort) {
    this.port = port
    port.onmessage = (event) => this.receive(event.data)
    port.onerror = () => this.fail('the worker stopped')
  }

  get failed(): boolean {
    return this.stopped
  }

  /** Where a simulator of the page writes its changes, as `engine`. */
  sinkFor(engine: number): (op: SimOp) => void {
    return (op) => {
      this.journal.push([engine, op])
      if (this.queued) return
      this.queued = true
      queueMicrotask(() => {
        this.queued = false
        if (this.journal.length > 0) this.post(engine, { type: 'sync' })
      })
    }
  }

  private post(engine: number, command: HostCommand): number {
    if (this.stopped) return 0
    const ops = this.journal
    this.journal = []
    this.seq++
    try {
      this.port.postMessage({ seq: this.seq, ops, engine, command })
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error))
    }
    return this.seq
  }

  /** Forgets every simulator, for a new project. */
  dropAll(): void {
    this.links.clear()
    this.journal = []
    this.post(-1, { type: 'drop' })
  }

  /** The link for the simulator `sim`, known as `engine`, whose changes go to `sinkFor(engine)`. */
  link(engine: number, sim: JournaledSimulator, onReport: Reporter): HostLink {
    const post = (command: HostCommand): number => this.post(engine, command)
    const remote: Remote = {
      sim,
      onReport,
      seen: new Map(),
      recorder: new Recorder(),
      heat: new Map(),
      oscillating: false,
      canStepBack: false,
      evaluated: [],
      waiting: 0,
      flat: null,
      owed: 0,
      rows: '',
      breaks: '',
      base: undefined,
      setRows(rows) {
        const text = JSON.stringify(rows)
        if (text === remote.rows) return
        remote.rows = text
        post({ type: 'rows', rows })
      },
      setBreaks(list) {
        const text = JSON.stringify(list)
        if (text === remote.breaks) return
        remote.breaks = text
        post({ type: 'breaks', breaks: list })
      },
      record() {},
      advance(seconds, speed, heat) {
        remote.owed += seconds
        remote.flat = speed === 'max' ? { at: performance.now(), heat } : null
        // A circuit at rest has nothing to run, and a worker still busy
        // with the last frame gets the time that passed with the next one.
        if (remote.waiting > 0 || sim.pendingEvents === 0) return
        remote.waiting = post({ type: 'advance', seconds: Math.min(remote.owed, MOST_SECONDS), speed, heat })
        remote.owed = 0
      },
      step: (heat) => post({ type: 'step', heat }),
      stepBack: () => post({ type: 'back' }),
      stepToEdge: (clocks, heat) => post({ type: 'edge', clocks, heat }),
      stepTicks: (count, heat) => post({ type: 'ticks', count, heat }),
      restart() {
        remote.heat.clear()
        post({ type: 'restart' })
      },
      nudge: () => post({ type: 'nudge' }),
      clearHeat() {
        remote.heat.clear()
        post({ type: 'clear-heat' })
      },
      backfill: (key, from, digit) => post({ type: 'backfill', key, from, digit }),
      drop: () => {
        this.links.delete(engine)
        post({ type: 'drop' })
      },
    }
    this.links.set(engine, remote)
    return remote
  }

  private receive(message: FromHost | HostFailed): void {
    if (this.stopped) return
    if (message.type === 'failed') {
      this.fail(message.reason)
      return
    }
    const remote = this.links.get(message.engine)
    if (!remote) return
    applyRecord(remote.recorder, message.record, remote.seen)
    // Every answer changes the copy, restored or not, so the next one fits it.
    remote.base = patchSnapshot(remote.base, message.delta)
    if (message.heat) remote.heat = new Map(message.heat)
    remote.evaluated = message.evaluated
    remote.oscillating = message.oscillating
    remote.canStepBack = message.canStepBack
    const answered = remote.waiting > 0 && message.advanced >= remote.waiting
    if (answered) remote.waiting = 0
    // A snapshot is restored only when nothing was sent after it was taken:
    // an older one would undo a switch the page has already set.
    let restored = false
    if (message.seq === this.seq && this.journal.length === 0) {
      restored = remote.sim.restore(remote.base)
      if (restored) {
        this.mismatches = 0
      } else if (++this.mismatches >= MISMATCH_LIMIT) {
        this.fail('the copy of the circuit no longer matches')
        return
      }
    }
    const { report } = message
    remote.onReport(restored && !report.moved ? { ...report, moved: true } : report)
    const { flat } = remote
    if (answered && flat && !report.hit && performance.now() - flat.at < FLAT_OUT && remote.sim.pendingEvents > 0) {
      remote.waiting = this.post(message.engine, { type: 'advance', seconds: 0, speed: 'max', heat: flat.heat })
    }
  }

  private fail(reason: string): void {
    if (this.stopped) return
    this.stopped = true
    this.port.onmessage = null
    this.port.onerror = null
    try {
      this.port.terminate()
    } catch {
      // Already gone.
    }
    this.onFail(reason)
  }
}
