import type { ComponentDef, ParamSpec } from '../component.ts'
import { MAX_WIDTH, X, Z, filled } from '../signal.ts'
import { flag, taken } from './register.ts'

/*
 * Parts that decide whether a wire is driven at all: a tri-state buffer,
 * which lets go of its output, and a pull resistor, which gives a wire
 * nobody drives a value of its own. With them several outputs can share
 * one bus, each driving it in turn.
 */

const widthParam: ParamSpec = { default: 1, min: 1, max: MAX_WIDTH }

/**
 * A tri-state buffer: while `en` is on (the top value) it passes `in`
 * through; while it is off its output floats (Z), so another part may
 * drive the wire. `en` left unattached counts as on, like every enable.
 */
export const triStateBuffer: ComponentDef = {
  type: 'tristate',
  params: { width: widthParam },
  ports({ width }) {
    return [
      { name: 'in', direction: 'in', width },
      { name: 'en', direction: 'in', width: 1 },
      { name: 'out', direction: 'out', width },
    ]
  },
  evaluate(inputs, { width }, _state, { radix }) {
    const enabled = flag(inputs.en[0], radix, true)
    if (enabled === true) return { outputs: { out: taken(inputs.in, radix) } }
    return { outputs: { out: filled(width, enabled === false ? Z : X) } }
  },
}

/**
 * A pull resistor, put between a bus and what reads it: a digit that
 * arrives passes through, and where the bus floats (Z) it gives the top
 * value (pulled up, `up` 1) or 0 (pulled down, `up` 0). X stays X.
 */
export const pullResistor: ComponentDef = {
  type: 'pull',
  params: { width: widthParam, up: { default: 1, min: 0, max: 1 } },
  ports({ width }) {
    return [
      { name: 'in', direction: 'in', width },
      { name: 'out', direction: 'out', width },
    ]
  },
  evaluate(inputs, { up }, _state, { radix }) {
    const out = inputs.in.map((digit) =>
      digit === Z ? (up === 1 ? radix - 1 : 0) : digit < 0 || digit >= radix ? X : digit,
    )
    return { outputs: { out } }
  },
}
