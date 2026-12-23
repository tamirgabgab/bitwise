import { Z, formatSignal } from '../core/index.ts'
import type { ComponentId, Digit, PinRef, Probe, Simulator } from '../core/index.ts'
import { Recorder, digitOf } from './scope.ts'
import type { ScopeValue } from './scope.ts'
import { SimRunner } from './simRunner.ts'
import type { SimSpeed } from './simRunner.ts'
import type { BreakHit, BreakWhen } from './simStore.ts'

/*
 * What runs one circuit: its simulator, the runner that turns time into
 * ticks, and what has to look at every tick — the record of the timing
 * diagram, the breakpoints and the count of the heat map. It knows the
 * circuit only as the simulator does, by pins, so it runs the same on the
 * page and in a worker.
 */

/** A row of the timing diagram, as the host records it. */
export interface HostRow {
  readonly key: string
  /** Where its value is read; null for a terminal on no wire. */
  readonly pin: PinRef | null
  /** For a row of one digit of a bus: which digit. */
  readonly digit?: number
}

/** A breakpoint, as the host checks it. */
export interface HostBreak {
  /** `terminalKey` of the terminal it sits on. */
  readonly key: string
  readonly pin: PinRef | null
  readonly when: BreakWhen
}

/** One thing the record did, for a copy of it to do the same. */
export type RecordOp =
  /** A sample: its tick, the values that changed and the rows that went. */
  | readonly ['s', number, readonly (readonly [string, ScopeValue])[], readonly string[]]
  | readonly ['r', number]
  | readonly ['b', string, string, number]

/** What a command to the host came to. */
export interface HostReport {
  /** True when the circuit may look different now. */
  readonly moved: boolean
  /** The breakpoint that stopped the run, if one did. */
  readonly hit?: BreakHit
  /** True when the circuit went a tick back. */
  readonly rewound?: boolean
  /** The tick the circuit is at. */
  readonly time: number
}

interface WireReading {
  /** The lowest digit: all of a plain wire. */
  readonly digit: Digit
  readonly conflict: boolean
  /** Every digit, so a change anywhere on a bus is noticed. */
  readonly text: string
}

export function wireReading(probe: Probe | undefined): WireReading {
  return {
    digit: probe ? probe.value[0] : Z,
    conflict: probe?.conflict ?? false,
    text: probe ? formatSignal(probe.value) : 'Z',
  }
}

/** A breakpoint and what its wire carried at the previous tick. */
export interface Breakpoint {
  readonly when: BreakWhen
  last?: WireReading
}

/**
 * Looks at every breakpoint after a tick, reading each wire through `read`.
 * Returns the first one whose wire just did what it waits for.
 */
export function checkBreaks(
  breaks: Iterable<readonly [string, Breakpoint]>,
  read: (key: string) => Probe | undefined,
): BreakHit | null {
  let hit: BreakHit | null = null
  for (const [key, point] of breaks) {
    const now = wireReading(read(key))
    const before = point.last
    point.last = now
    if (!before || hit) continue
    const { when } = point
    const fired =
      when === 'change'
        ? before.text !== now.text || before.conflict !== now.conflict
        : when === 'conflict'
          ? now.conflict && !before.conflict
          : typeof when === 'number'
            ? now.digit === when && before.digit !== when
            : now.text === when.bus && before.text !== when.bus
    if (fired) {
      const value = typeof when === 'object' ? when.shown : now.text.length > 1 ? now.text : undefined
      hit = { key, digit: now.digit, conflict: now.conflict, value }
    }
  }
  return hit
}

/** Whether two breakpoints wait for the same thing. */
function sameWhen(a: BreakWhen, b: BreakWhen): boolean {
  if (typeof a === 'object' && typeof b === 'object') return a.bus === b.bus && a.shown === b.shown
  return a === b
}

interface HeldBreak extends Breakpoint {
  readonly pin: PinRef | null
}

export class SimHost {
  readonly sim: Simulator
  readonly recorder: Recorder
  readonly runner: SimRunner
  /** How often each part was evaluated while the heat map counted. */
  readonly heat = new Map<ComponentId, number>()
  /** Whether the heat map counts. */
  heatOn = false
  private rows: readonly HostRow[] = []
  private readonly breaks = new Map<string, HeldBreak>()
  /** The breakpoint that stopped the last run. */
  private hit: BreakHit | null = null
  /** What the record did, kept for a copy of it; undefined when none follows. */
  private journal: RecordOp[] | undefined
  /** The values of the last sample, to tell what changed. */
  private seen = new Map<string, ScopeValue>()

  /**
   * `journal` keeps what the record does, for `takeRecord`, when a copy of
   * the record is kept somewhere else.
   */
  constructor(sim: Simulator, options: { journal?: boolean; recorder?: Recorder } = {}) {
    this.sim = sim
    this.recorder = options.recorder ?? new Recorder()
    this.journal = options.journal ? [] : undefined
    this.runner = new SimRunner(sim, () => this.afterTick())
  }

  private read(pin: PinRef | null): Probe | undefined {
    return pin ? this.sim.probe(pin) : undefined
  }

  private afterTick(): boolean {
    this.record()
    if (this.heatOn) {
      for (const part of this.sim.evaluated) this.heat.set(part, (this.heat.get(part) ?? 0) + 1)
    }
    const hit = checkBreaks(this.breaks, (key) => this.read(this.breaks.get(key)?.pin ?? null))
    if (hit) this.hit = hit
    return hit !== null
  }

  /** Notes what every row carries at this moment. */
  record(): void {
    const values = new Map<string, ScopeValue>()
    for (const row of this.rows) {
      const probe = this.read(row.pin)
      if (!probe) continue
      // A bus goes into the record as its digits written out, and a row for
      // one of its digits as that digit.
      if (row.digit !== undefined) values.set(row.key, probe.value[row.digit] ?? Z)
      else values.set(row.key, probe.value.length > 1 ? formatSignal(probe.value) : probe.value[0])
    }
    const time = this.sim.time
    if (this.journal) {
      const changed: [string, ScopeValue][] = []
      for (const [key, value] of values) {
        if (this.seen.get(key) !== value || !this.seen.has(key)) changed.push([key, value])
      }
      const gone = [...this.seen.keys()].filter((key) => !values.has(key))
      const last = this.journal.at(-1)
      // Samples where nothing changed come to the same as the latest of them.
      if (changed.length === 0 && gone.length === 0 && last?.[0] === 's' && last[2].length === 0 && last[3].length === 0 && last[1] <= time) {
        this.journal[this.journal.length - 1] = ['s', time, [], []]
      } else {
        this.journal.push(['s', time, changed, gone])
      }
      this.seen = values
    }
    this.recorder.sample(time, values)
  }

  /** What the record did since the last call. */
  takeRecord(): RecordOp[] {
    const ops = this.journal ?? []
    if (this.journal) this.journal = []
    return ops
  }

  /** Sets the rows the record follows. */
  setRows(rows: readonly HostRow[]): void {
    this.rows = rows
  }

  /** Sets the breakpoints; one that waits for what it waited for keeps its last reading. */
  setBreaks(list: readonly HostBreak[]): void {
    const before = new Map(this.breaks)
    this.breaks.clear()
    for (const { key, pin, when } of list) {
      const old = before.get(key)
      const last = old && sameWhen(old.when, when) ? old.last : wireReading(this.read(pin))
      this.breaks.set(key, { pin, when, last })
    }
  }

  /** Starts the record of the digit row `key` from the past of the bus row `from`. */
  backfill(key: string, from: string, digit: number): void {
    this.recorder.backfill(key, from, (value) => digitOf(value, digit))
    this.journal?.push(['b', key, from, digit])
  }

  private report(moved: boolean, extra: { rewound?: boolean } = {}): HostReport {
    const hit = this.hit
    this.hit = null
    return { moved, time: this.sim.time, ...(hit ? { hit } : {}), ...extra }
  }

  /** Lets real time pass; `budget` is how many milliseconds of work it may take. */
  advance(seconds: number, speed: SimSpeed, budget?: number): HostReport {
    return this.report(this.runner.advance(seconds, speed, budget))
  }

  step(): HostReport {
    this.runner.step()
    return this.report(true)
  }

  stepTicks(count: number): HostReport {
    this.runner.stepTicks(count)
    return this.report(true)
  }

  stepToEdge(clocks: readonly PinRef[]): HostReport {
    this.runner.stepToEdge(clocks)
    return this.report(true)
  }

  stepBack(): HostReport {
    if (!this.runner.stepBack()) return this.report(true)
    const time = this.sim.time
    this.recorder.rewind(time)
    this.journal?.push(['r', time])
    for (const point of this.breaks.values()) delete point.last
    return this.report(true, { rewound: true })
  }

  /** What follows the simulator being started over (`Simulator.restart`, done first). */
  restart(): HostReport {
    this.heat.clear()
    this.runner.forget()
    this.runner.nudge()
    for (const point of this.breaks.values()) delete point.last
    return this.report(true)
  }

  nudge(): void {
    this.runner.nudge()
  }

  clearHeat(): void {
    this.heat.clear()
  }
}

/**
 * Does to `recorder` what a host's record did (`takeRecord`). `seen` holds
 * the values of the last sample between calls.
 */
export function applyRecord(recorder: Recorder, ops: readonly RecordOp[], seen: Map<string, ScopeValue>): void {
  for (const op of ops) {
    if (op[0] === 's') {
      for (const [key, value] of op[2]) seen.set(key, value)
      for (const key of op[3]) seen.delete(key)
      recorder.sample(op[1], seen)
    } else if (op[0] === 'r') {
      recorder.rewind(op[1])
    } else {
      const digit = op[3]
      recorder.backfill(op[1], op[2], (value) => digitOf(value, digit))
    }
  }
}
