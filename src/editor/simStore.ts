import { create } from 'zustand'
import { DEFAULT_SPEED } from './simRunner.ts'
import type { SimSpeed } from './simRunner.ts'

/**
 * When a breakpoint on a wire stops the run: on any change, when the wire
 * goes into conflict, or when it takes one value: a digit on a plain wire,
 * a whole value on a bus.
 */
/** How the user worked a part by hand: a switch moved, a button went down or came up. */
export type WorkKind = 'switch' | 'press' | 'release'

/** The last work by hand, and how many there were. */
export interface Worked {
  readonly count: number
  readonly kind: WorkKind
}

export type BreakWhen = 'change' | 'conflict' | number | BusValue

/** A value a bus is waited for. */
export interface BusValue {
  /** Its digits, the most significant first, as `formatSignal` writes them. */
  readonly bus: string
  /** How the user wrote it, to say it back. */
  readonly shown: string
}

/** The breakpoint that stopped the run, and what the wire carried then. */
export interface BreakHit {
  /** `terminalKey` of the terminal the breakpoint sits on. */
  readonly key: string
  readonly digit: number
  readonly conflict: boolean
  /** What a bus carried then, written out; a plain wire has only `digit`. */
  readonly value?: string
}

/** What the app shell shows and controls about the running simulation. */
export interface SimState {
  readonly running: boolean
  readonly speed: SimSpeed
  /** The simulator's clock, in ticks. */
  readonly time: number
  /** True when no change is waiting to happen. */
  readonly stable: boolean
  /** Nets that two outputs are fighting over. */
  readonly conflicts: number
  /** Goes up whenever values may have changed, so the canvas repaints. */
  readonly revision: number
  /** Goes up whenever a switch is put on another value. */
  readonly pokes: number
  /**
   * The last time the user worked a switch or a push button by hand, and
   * how: `count` goes up each time. The soft sounds listen to it.
   */
  readonly worked: Worked
  /** How many clocks the open circuit has, the ones inside its parts too. */
  readonly clocks: number
  /** True when a circuit without a clock keeps changing and never rests. */
  readonly oscillating: boolean
  /** Whether the timing diagram is on screen. */
  readonly scopeOpen: boolean
  /** How many gates the open circuit has, the ones inside its parts too. */
  readonly gates: number
  /** Its longest path in ticks, or undefined when it has a loop. */
  readonly depth: number | undefined
  /** Whether the canvas marks the longest path. */
  readonly criticalShown: boolean
  /** Whether the canvas lights up what the selection drives and what drives it. */
  readonly coneShown: boolean
  /** Whether the canvas tints each part by how often it was evaluated. */
  readonly heatShown: boolean
  /** True when there is an earlier tick to step back to. */
  readonly canStepBack: boolean
  /** The breakpoints of the open circuit, by `terminalKey`. */
  readonly breakpoints: Readonly<Record<string, BreakWhen>>
  /** Set while the run stands still at a breakpoint. */
  readonly breakHit: BreakHit | null
  /** How many rows the timing diagram of the open circuit has. */
  readonly scopeRows: number
  /** How many wires of the open circuit are pinned to the meter board. */
  readonly meters: number

  setRunning(running: boolean): void
  setSpeed(speed: SimSpeed): void
  setScopeOpen(open: boolean): void
  setCriticalShown(shown: boolean): void
  setConeShown(shown: boolean): void
  setHeatShown(shown: boolean): void
}

export const useSim = create<SimState>()((set) => ({
  running: true,
  speed: DEFAULT_SPEED,
  time: 0,
  stable: true,
  conflicts: 0,
  revision: 0,
  pokes: 0,
  worked: { count: 0, kind: 'switch' },
  clocks: 0,
  oscillating: false,
  scopeOpen: false,
  gates: 0,
  depth: 0,
  criticalShown: false,
  coneShown: false,
  heatShown: false,
  canStepBack: false,
  breakpoints: {},
  breakHit: null,
  scopeRows: 0,
  meters: 0,

  setRunning(running) {
    set(running ? { running, breakHit: null } : { running })
  },
  setSpeed(speed) {
    set({ speed })
  },
  setCriticalShown(criticalShown) {
    set({ criticalShown })
  },
  setConeShown(coneShown) {
    set({ coneShown })
  },
  setHeatShown(heatShown) {
    set({ heatShown })
  },
  setScopeOpen(scopeOpen) {
    set({ scopeOpen })
  },
}))
