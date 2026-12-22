import type { ComponentDef } from '../component.ts'
import { MAX_WIDTH, X, Z, filled } from '../signal.ts'
import type { Signal } from '../signal.ts'
import { numberValue } from './output.ts'
import { clockLevel } from './sequential.ts'
import type { ClockLevel } from './sequential.ts'

/*
 * Parts that talk to the person at the screen, or that stand in for the
 * world: a keyboard, a text terminal, a matrix of lamps and a random
 * source. A character is its code as a number on a bus, 7 digits wide by
 * default: ASCII at radix 2.
 */

/** The most characters a keyboard holds before it drops new ones. */
export const KEYBOARD_QUEUE = 32
/** How many lines a terminal keeps, and how wide each one is. */
export const TERMINAL_LINES = 6
export const TERMINAL_COLUMNS = 24

/** A control input, on at the top value; `floating` says what unattached means. */
function on(digit: number, radix: number, floating: boolean): boolean | undefined {
  if (digit === Z) return floating
  if (digit < 0 || digit >= radix) return undefined
  return digit === radix - 1
}

/** A number written as `width` digits in the radix, the lowest first, cut to fit. */
function digitsOf(value: number, width: number, radix: number): Signal {
  const digits: number[] = []
  let rest = value
  for (let i = 0; i < width; i++) {
    digits.push(rest % radix)
    rest = Math.floor(rest / radix)
  }
  return digits
}

/** A character as it is shown: printable ASCII as itself, anything else as a middle dot. */
function shown(code: number): string {
  return code >= 32 && code < 127 ? String.fromCharCode(code) : '·'
}

export interface KeyboardState {
  /** The codes typed and not yet read, the oldest first. */
  readonly queue: readonly number[]
  readonly clock: ClockLevel
}

/**
 * A keyboard: what the person types while it is selected waits in it, the
 * oldest first. `data` shows the oldest character and `avail` is on while
 * there is one; on the rising edge of `clk`, while `read` is on, the oldest
 * goes. The editor types into it by setting its state.
 */
export const keyboard: ComponentDef<KeyboardState> = {
  type: 'keyboard',
  params: { width: { default: 7, min: 1, max: MAX_WIDTH } },
  ports({ width }) {
    return [
      { name: 'clk', direction: 'in', width: 1 },
      { name: 'read', direction: 'in', width: 1 },
      { name: 'data', direction: 'out', width },
      { name: 'avail', direction: 'out', width: 1 },
    ]
  },
  initialState() {
    return { queue: [], clock: 'unknown' }
  },
  screen: (state) => [state.queue.map(shown).join('')],
  evaluate(inputs, { width }, state, { radix }) {
    const clock = clockLevel(inputs.clk[0], radix)
    const edge = state.clock === 'low' && clock === 'high'
    const reading = on(inputs.read[0], radix, false)
    const queue = edge && reading === true ? state.queue.slice(1) : state.queue
    const unsure = edge && reading === undefined && state.queue.length > 0
    const data = unsure ? filled(width, X) : digitsOf(queue[0] ?? 0, width, radix)
    const avail = unsure ? [X] : [queue.length > 0 ? radix - 1 : 0]
    return { outputs: { data, avail }, state: { queue, clock } }
  },
}

/** A keyboard state with one more character typed, dropped when it is full. */
export function typed(state: KeyboardState, code: number): KeyboardState {
  return state.queue.length >= KEYBOARD_QUEUE ? state : { ...state, queue: [...state.queue, code] }
}

export interface TerminalState {
  /** The lines printed so far, the last one still being written. */
  readonly lines: readonly string[]
  readonly clock: ClockLevel
}

/** Lines with one more character printed: a newline (10) starts a line, a backspace (8) takes one back. */
export function printed(lines: readonly string[], code: number): string[] {
  const next = lines.length === 0 ? [''] : [...lines]
  const last = next.length - 1
  if (code === 10) next.push('')
  else if (code === 8) next[last] = next[last].slice(0, -1)
  else if (next[last].length >= TERMINAL_COLUMNS) next.push(shown(code))
  else next[last] += shown(code)
  return next.slice(-TERMINAL_LINES)
}

/**
 * A text terminal: on the rising edge of `clk`, while `we` is on, it prints
 * the character whose code is on `data`. `clear` at the top value wipes the
 * screen at once. It keeps the last few lines.
 */
export const terminal: ComponentDef<TerminalState> = {
  type: 'terminal',
  params: { width: { default: 7, min: 1, max: MAX_WIDTH } },
  ports({ width }) {
    return [
      { name: 'data', direction: 'in', width },
      { name: 'clk', direction: 'in', width: 1 },
      { name: 'we', direction: 'in', width: 1 },
      { name: 'clear', direction: 'in', width: 1 },
    ]
  },
  initialState() {
    return { lines: [''], clock: 'unknown' }
  },
  screen: (state) => state.lines,
  evaluate(inputs, _params, state, { radix }) {
    const clock = clockLevel(inputs.clk[0], radix)
    if (on(inputs.clear[0], radix, false) === true) return { outputs: {}, state: { lines: [''], clock } }
    const edge = state.clock === 'low' && clock === 'high'
    const code = numberValue(inputs.data, radix)
    const lines =
      edge && on(inputs.we[0], radix, false) === true && code !== undefined ? printed(state.lines, code) : state.lines
    return { outputs: {}, state: { lines, clock } }
  },
}

/**
 * A matrix of lamps: one input bus per row, each digit of it one lamp, lit
 * at the top value. Row 0 is on top, digit 0 of a row on the left.
 */
export const lampMatrix: ComponentDef = {
  type: 'matrix',
  params: { rows: { default: 5, min: 1, max: 16 }, cols: { default: 5, min: 1, max: 16 } },
  ports({ rows, cols }) {
    return Array.from({ length: rows }, (_, index) => ({ name: `r${index}`, direction: 'in' as const, width: cols }))
  },
  evaluate() {
    return { outputs: {} }
  },
}

export interface RandomState {
  /** The state of the generator, a 31-bit number. */
  readonly seed: number
  readonly value: Signal
  readonly clock: ClockLevel
}

/** One step of a small generator: the same seed always gives the same numbers. */
function nextSeed(seed: number): number {
  return (seed * 1103515245 + 12345) % 2147483648
}

/** Digits drawn one after another from the generator, starting at `seed`. */
function drawn(seed: number, width: number, radix: number): Signal {
  const digits: number[] = []
  let at = seed
  for (let i = 0; i < width; i++) {
    at = nextSeed(at)
    digits.push(Math.floor((at / 2147483648) * radix))
  }
  return digits
}

/**
 * A random source: on each rising edge of `clk` it gives a new number,
 * from `seed`, so a restart plays the same numbers again.
 */
export const randomSource: ComponentDef<RandomState> = {
  type: 'random',
  params: { width: { default: 4, min: 1, max: MAX_WIDTH }, seed: { default: 1, min: 0, max: 9999 } },
  ports({ width }) {
    return [
      { name: 'clk', direction: 'in', width: 1 },
      { name: 'out', direction: 'out', width },
    ]
  },
  initialState({ width, seed }) {
    const first = nextSeed(seed + 1)
    return { seed: first, value: filled(width, 0), clock: 'unknown' }
  },
  stored: (state) => state.value,
  evaluate(inputs, { width }, state, { radix }) {
    const clock = clockLevel(inputs.clk[0], radix)
    if (state.clock === 'low' && clock === 'high') {
      const seed = nextSeed(state.seed)
      const value = drawn(seed, width, radix)
      return { outputs: { out: value }, state: { seed, value, clock } }
    }
    return { outputs: { out: state.value }, state: { ...state, clock } }
  },
}
