import type { ComponentDef } from '../component.ts'
import { MAX_WIDTH } from '../signal.ts'

/** How many colors a lamp can be given besides the color of its value. */
export const LAMP_COLORS = 5

/**
 * A place to look at a value: a lamp or a display. It drives nothing; the
 * editor reads what arrives at its input.
 */
export const outputSink: ComponentDef = {
  type: 'output',
  // `color` picks the light of a one-digit lamp at the top value: 0 is the value's own color.
  params: { width: { default: 1, min: 1, max: MAX_WIDTH }, color: { default: 0, min: 0, max: LAMP_COLORS } },
  ports({ width }) {
    return [{ name: 'in', direction: 'in', width }]
  },
  evaluate() {
    return { outputs: {} }
  },
}

/** The segments of a seven-segment display, in the order of its pins. */
export const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const

/**
 * A seven-segment display, and its decimal point: each segment lights while
 * its input is at the top value. Like a lamp it drives nothing.
 */
export const sevenSegment: ComponentDef = {
  type: 'seg7',
  params: {},
  ports() {
    return SEGMENTS.map((name) => ({ name, direction: 'in' as const, width: 1 }))
  },
  evaluate() {
    return { outputs: {} }
  },
}

/**
 * A digit display: the number on its input bus, written as one character
 * 0 to 9 or A to F in seven segments; a dash when it is larger or unknown.
 */
export const digitDisplay: ComponentDef = {
  type: 'digit',
  params: { width: { default: 4, min: 1, max: 8 } },
  ports({ width }) {
    return [{ name: 'in', direction: 'in', width }]
  },
  evaluate() {
    return { outputs: {} }
  },
}

/** The most digits a number display shows. */
export const MAX_DISPLAY_DIGITS = 8

/**
 * A number display: inputs in0 (the least significant digit), in1, ... that
 * the editor shows together as one number. Like a lamp it drives nothing.
 */
export const displaySink: ComponentDef = {
  type: 'display',
  params: { digits: { default: 4, min: 1, max: MAX_DISPLAY_DIGITS } },
  ports({ digits }) {
    return Array.from({ length: digits }, (_, index) => ({
      name: `in${index}`,
      direction: 'in' as const,
      width: 1,
    }))
  },
  evaluate() {
    return { outputs: {} }
  },
}

/**
 * What a row of digits, least significant first, is worth as a number in
 * the given radix. Undefined when a digit is X or Z or does not fit.
 */
export function numberValue(digits: readonly number[], radix: number): number | undefined {
  let value = 0
  for (let i = digits.length - 1; i >= 0; i--) {
    const digit = digits[i]
    if (digit < 0 || digit >= radix) return undefined
    value = value * radix + digit
  }
  return value
}
