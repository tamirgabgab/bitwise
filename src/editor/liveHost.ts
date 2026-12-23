import { Simulator, snapshotDelta } from '../core/index.ts'
import type { ComponentId, PinRef, SimSnapshot, SnapshotDelta } from '../core/index.ts'
import { replayOps } from './journaledSim.ts'
import type { SimOp } from './journaledSim.ts'
import { SimHost } from './simHost.ts'
import type { HostBreak, HostReport, HostRow, RecordOp } from './simHost.ts'
import type { SimSpeed } from './simRunner.ts'

/*
 * The live simulation as a worker runs it. The page keeps the drawing and a
 * simulator of the same shape, and sends every change made to that one
 * (`SimOp`); this side makes the same changes on a copy, runs the copy, and
 * answers with a snapshot of it, which the page restores into its own. The
 * page reads every value from its own simulator, at once, as before.
 *
 * Each simulator of the page is known here by a number of its own, so the
 * copy of a circuit closed and opened again is never mixed up with it.
 */

/** A command for the copy of one simulator. */
export type HostCommand =
  | { readonly type: 'rows'; readonly rows: readonly HostRow[] }
  | { readonly type: 'breaks'; readonly breaks: readonly HostBreak[] }
  | { readonly type: 'advance'; readonly seconds: number; readonly speed: SimSpeed; readonly heat: boolean }
  | { readonly type: 'step'; readonly heat: boolean }
  | { readonly type: 'back' }
  | { readonly type: 'edge'; readonly clocks: readonly PinRef[]; readonly heat: boolean }
  | { readonly type: 'ticks'; readonly count: number; readonly heat: boolean }
  | { readonly type: 'restart' }
  | { readonly type: 'nudge' }
  | { readonly type: 'clear-heat' }
  | { readonly type: 'backfill'; readonly key: string; readonly from: string; readonly digit: number }
  | { readonly type: 'drop' }
  | { readonly type: 'sync' }

/** What the page sends: the changes made since the last message, then one command. */
export interface ToHost {
  /** Goes up by one with every message. */
  readonly seq: number
  /** The changes, each with the number of the simulator it was made on. */
  readonly ops: readonly (readonly [number, SimOp])[]
  /** The simulator the command is for. */
  readonly engine: number
  readonly command: HostCommand
}

/** What this side answers about one simulator. */
export interface FromHost {
  readonly type: 'report'
  readonly engine: number
  /** The last message taken into account. */
  readonly seq: number
  /** The last `advance` taken into account. */
  readonly advanced: number
  /** What changed in the simulator since the last answer about it. */
  readonly delta: SnapshotDelta
  readonly evaluated: readonly ComponentId[]
  readonly oscillating: boolean
  readonly canStepBack: boolean
  readonly record: readonly RecordOp[]
  /** The count of the heat map, while it counts. */
  readonly heat?: readonly (readonly [ComponentId, number])[]
  readonly report: HostReport
}

/** Said once when this side cannot go on; the page then runs the circuit itself. */
export interface HostFailed {
  readonly type: 'failed'
  readonly reason: string
}

/**
 * How long one `advance` may work, in milliseconds. The page goes on drawing
 * meanwhile, so it may take longer than a frame, but not so long that the
 * values on the canvas seem to stand still.
 */
const WORKER_BUDGET = 40

interface Touched {
  moved: boolean
  rewound: boolean
  hit?: HostReport['hit']
}

export class LiveHostServer {
  private readonly hosts = new Map<number, SimHost>()
  private readonly touched = new Map<number, Touched>()
  /** The snapshot each last answer described, which the page has a copy of. */
  private readonly sent = new Map<number, SimSnapshot>()
  private seq = 0
  private advanced = 0

  private hostOf(engine: number): SimHost {
    let host = this.hosts.get(engine)
    if (!host) {
      host = new SimHost(new Simulator(), { journal: true })
      this.hosts.set(engine, host)
    }
    return host
  }

  private touch(engine: number, report?: HostReport): void {
    const touched = this.touched.get(engine) ?? { moved: false, rewound: false }
    if (report) {
      touched.moved ||= report.moved
      touched.rewound ||= report.rewound === true
      if (report.hit) touched.hit = report.hit
    }
    this.touched.set(engine, touched)
  }

  /** Takes one message from the page. Throws when the copy no longer matches. */
  receive(message: ToHost): void {
    this.seq = message.seq
    // Changes made in a row on one simulator are made together, so a batch
    // stays whole.
    let at = 0
    while (at < message.ops.length) {
      const engine = message.ops[at][0]
      let end = at
      while (end < message.ops.length && message.ops[end][0] === engine) end++
      if (engine >= 0) {
        replayOps(this.hostOf(engine).sim, message.ops.slice(at, end).map((entry) => entry[1]))
        this.touch(engine)
      }
      at = end
    }
    const { engine, command } = message
    if (command.type === 'drop') {
      if (engine < 0) {
        this.hosts.clear()
        this.touched.clear()
        this.sent.clear()
      } else {
        this.hosts.delete(engine)
        this.touched.delete(engine)
        this.sent.delete(engine)
      }
      return
    }
    const host = this.hostOf(engine)
    switch (command.type) {
      case 'rows':
        host.setRows(command.rows)
        this.touch(engine)
        break
      case 'breaks':
        host.setBreaks(command.breaks)
        break
      case 'advance':
        this.advanced = message.seq
        host.heatOn = command.heat
        this.touch(engine, host.advance(command.seconds, command.speed, WORKER_BUDGET))
        break
      case 'step':
        host.heatOn = command.heat
        this.touch(engine, host.step())
        break
      case 'back':
        this.touch(engine, host.stepBack())
        break
      case 'edge':
        host.heatOn = command.heat
        this.touch(engine, host.stepToEdge(command.clocks))
        break
      case 'ticks':
        host.heatOn = command.heat
        this.touch(engine, host.stepTicks(command.count))
        break
      case 'restart':
        this.touch(engine, host.restart())
        break
      case 'nudge':
        host.nudge()
        this.touch(engine)
        break
      case 'clear-heat':
        host.clearHeat()
        break
      case 'backfill':
        host.backfill(command.key, command.from, command.digit)
        this.touch(engine)
        break
      case 'sync':
        this.touch(engine)
        break
    }
  }

  /** The answers for every simulator touched since the last call. */
  flush(): FromHost[] {
    const replies: FromHost[] = []
    for (const [engine, touched] of this.touched) {
      const host = this.hosts.get(engine)
      if (!host) continue
      host.record()
      const report: HostReport = {
        moved: touched.moved,
        time: host.sim.time,
        ...(touched.rewound ? { rewound: true } : {}),
        ...(touched.hit ? { hit: touched.hit } : {}),
      }
      const snapshot = host.sim.snapshot()
      const delta = snapshotDelta(this.sent.get(engine), snapshot)
      this.sent.set(engine, snapshot)
      replies.push({
        type: 'report',
        engine,
        seq: this.seq,
        advanced: this.advanced,
        delta,
        evaluated: host.sim.evaluated,
        oscillating: host.runner.oscillating,
        canStepBack: host.runner.canStepBack,
        record: host.takeRecord(),
        ...(host.heatOn ? { heat: [...host.heat] } : {}),
        report,
      })
    }
    this.touched.clear()
    return replies
  }
}
