import { describe, expect, it } from 'vitest'
import { builtinComponents, resolveParams } from '../core/index.ts'
import { rectContainsPoint } from './geometry.ts'
import { SUB_TYPE, inStyle, inputRows, leadEnd, symbolFor, symbolOf } from './symbols.ts'
import type { ComponentSymbol, SubRef } from './symbols.ts'

/** The pins without their leads, which are all a face may change. */
const placed = (symbol: ComponentSymbol) => symbol.pins.map(({ name, direction, pos, dir }) => ({ name, direction, pos, dir }))

/** Every built-in type, and every input count a gate can have. */
function allVariants(): { type: string; params: Readonly<Record<string, number>> }[] {
  const variants: { type: string; params: Readonly<Record<string, number>> }[] = []
  for (const type of builtinComponents.types()) {
    const def = builtinComponents.get(type)
    const inputs = def.params?.inputs
    if (!inputs) {
      variants.push({ type, params: resolveParams(def) })
      continue
    }
    for (let count = inputs.min; count <= inputs.max; count++) {
      variants.push({ type, params: resolveParams(def, { inputs: count }) })
    }
  }
  return variants
}

describe('inputRows', () => {
  it('centres the rows and keeps the middle free for an even count', () => {
    expect(inputRows(1)).toEqual([0])
    expect(inputRows(2)).toEqual([-1, 1])
    expect(inputRows(3)).toEqual([-1, 0, 1])
    expect(inputRows(4)).toEqual([-2, -1, 1, 2])
  })
})

describe('symbolFor', () => {
  it('has exactly the pins the simulator knows, with the same directions', () => {
    for (const { type, params } of allVariants()) {
      const ports = builtinComponents.get(type).ports(params)
      const pins = symbolFor(type, params).pins
      expect(pins.map((pin) => `${pin.name}:${pin.direction}`).sort()).toEqual(
        ports.map((port) => `${port.name}:${port.direction}`).sort(),
      )
    }
  })

  it('puts every pin on its own grid point, inside the bounds', () => {
    for (const { type, params } of allVariants()) {
      const symbol = symbolFor(type, params)
      const taken = new Set<string>()
      for (const pin of symbol.pins) {
        expect(Number.isInteger(pin.pos.x) && Number.isInteger(pin.pos.y)).toBe(true)
        expect(rectContainsPoint(symbol.bounds, pin.pos)).toBe(true)
        expect(Math.abs(pin.dir.x) + Math.abs(pin.dir.y)).toBe(1)
        taken.add(`${pin.pos.x},${pin.pos.y}`)
      }
      expect(taken.size).toBe(symbol.pins.length)
    }
  })

  it('returns the same symbol for the same type and parameters', () => {
    const params = resolveParams(builtinComponents.get('and'))
    expect(symbolFor('and', params)).toBe(symbolFor('and', { ...params }))
    expect(symbolFor('and', params)).not.toBe(symbolFor('nand', params))
  })

  it('gives switches, buttons, constants and lamps a face inside their bounds', () => {
    for (const type of ['input', 'button', 'const', 'output']) {
      const symbol = symbolFor(type, resolveParams(builtinComponents.get(type)))
      const face = symbol.face
      expect(face).toBeDefined()
      if (!face) continue
      const { x0, y0, x1, y1 } = symbol.bounds
      expect(face.pos.x - face.reach).toBeGreaterThanOrEqual(x0)
      expect(face.pos.x + face.reach).toBeLessThanOrEqual(x1)
      expect(face.pos.y - face.reach).toBeGreaterThanOrEqual(y0)
      expect(face.pos.y + face.reach).toBeLessThanOrEqual(y1)
    }
    expect(symbolFor('and', resolveParams(builtinComponents.get('and'))).face).toBeUndefined()
  })

  it('tells a switch from a push button by the shape of its face', () => {
    const face = (type: string) =>
      symbolFor(type, resolveParams(builtinComponents.get(type))).face?.shape
    expect(face('input')).toBe('square')
    expect(face('button')).toBe('round')
  })

  it('writes the setting of a gate on it', () => {
    const label = (type: string, params: Record<string, number>) =>
      symbolFor(type, resolveParams(builtinComponents.get(type), params)).label
    expect(label('shift', { by: 3 })).toMatchObject({ text: '+3' })
    expect(label('is', { match: 2 })).toMatchObject({ text: '=', digit: 2 })
    expect(label('add', {})).toMatchObject({ text: '+' })
    expect(label('mul', {})).toMatchObject({ text: '×' })
    expect(label('and', {})).toBeUndefined()
  })

  it('grows a gate to fit its inputs', () => {
    const def = builtinComponents.get('or')
    const small = symbolFor('or', resolveParams(def, { inputs: 2 }))
    const large = symbolFor('or', resolveParams(def, { inputs: 8 }))
    expect(large.bounds.y1).toBeGreaterThan(small.bounds.y1)
  })
})

describe('symbolOf', () => {
  const sub: SubRef = {
    circuit: 'k2',
    name: 'Full adder',
    inputs: [
      { port: 'c1', label: 'A' },
      { port: 'c2', label: 'B' },
      { port: 'c3', label: 'Carry in' },
    ],
    outputs: [
      { port: 'c7', label: 'S' },
      { port: 'c8', label: 'Cout' },
    ],
  }
  const chip = symbolOf({ type: SUB_TYPE, params: {}, sub })

  it('is the built-in symbol for a built-in part', () => {
    const params = resolveParams(builtinComponents.get('and'))
    expect(symbolOf({ type: 'and', params })).toBe(symbolFor('and', params))
  })

  it('gives a named circuit a pin for each of its inputs and outputs', () => {
    expect(chip.pins.map((pin) => [pin.name, pin.direction])).toEqual([
      ['c1', 'in'],
      ['c2', 'in'],
      ['c3', 'in'],
      ['c7', 'out'],
      ['c8', 'out'],
    ])
  })

  it('puts inputs on the left and outputs on the right, each on a grid point', () => {
    const seen = new Set<string>()
    for (const pin of chip.pins) {
      expect(pin.pos.x).toBe(pin.direction === 'in' ? -5 : 5)
      expect(Number.isInteger(pin.pos.y)).toBe(true)
      expect(rectContainsPoint(chip.bounds, pin.pos)).toBe(true)
      seen.add(`${pin.pos.x},${pin.pos.y}`)
    }
    expect(seen.size).toBe(chip.pins.length)
  })

  it('writes the name of the circuit and of every pin, shortened to fit', () => {
    expect(chip.notes?.map((note) => note.text)).toEqual([
      'Full adder',
      'A',
      'B',
      'Carr…',
      'S',
      'Cout',
    ])
    const long = symbolOf({ type: SUB_TYPE, params: {}, sub: { ...sub, name: 'x'.repeat(24) } })
    expect(long.notes?.[0].text).toBe(`${'x'.repeat(13)}…`)
  })

  it('grows with the number of pins', () => {
    const small = symbolOf({ type: SUB_TYPE, params: {}, sub: { ...sub, inputs: [], outputs: [] } })
    const many = Array.from({ length: 6 }, (_, i) => ({ port: `c${i + 10}`, label: `I${i}` }))
    const large = symbolOf({ type: SUB_TYPE, params: {}, sub: { ...sub, inputs: many } })
    expect(large.bounds.y1).toBeGreaterThan(small.bounds.y1)
    expect(small.pins).toEqual([])
  })

  it('returns the same symbol for the same reference', () => {
    expect(symbolOf({ type: SUB_TYPE, params: {}, sub })).toBe(chip)
  })

  it('still draws a part that has lost its reference', () => {
    expect(symbolOf({ type: SUB_TYPE, params: {} }).pins).toEqual([])
  })
})

describe('the sequential parts and the number display', () => {
  const symbol = (type: string, params?: Readonly<Record<string, number>>) =>
    symbolFor(type, resolveParams(builtinComponents.get(type), params))

  it('puts Set on top of a flip-flop and Reset below it', () => {
    for (const type of ['dff', 'tff', 'jkff']) {
      const pins = symbol(type).pins
      expect(pins.find((pin) => pin.name === 'set')?.dir).toEqual({ x: 0, y: -1 })
      expect(pins.find((pin) => pin.name === 'reset')?.dir).toEqual({ x: 0, y: 1 })
    }
  })

  it('puts Q above its mirror on the right', () => {
    for (const type of ['sr', 'dff', 'tff', 'jkff']) {
      const pins = symbol(type).pins
      const q = pins.find((pin) => pin.name === 'q')
      const nq = pins.find((pin) => pin.name === 'nq')
      expect(q && nq && q.pos.x === nq.pos.x && q.pos.y < nq.pos.y).toBe(true)
    }
  })

  it('gives a display a readout over its digit pins, least significant first', () => {
    for (let digits = 1; digits <= 8; digits++) {
      const display = symbol('display', { digits })
      expect(display.readout?.pins).toEqual(Array.from({ length: digits }, (_, i) => `in${i}`))
      const rows = display.pins.map((pin) => pin.pos.y)
      expect(rows).toEqual([...rows].sort((a, b) => a - b))
      expect(rectContainsPoint(display.bounds, display.readout?.digits ?? { x: 99, y: 99 })).toBe(true)
    }
  })

  it('has every size of display keep its pins apart', () => {
    for (let digits = 1; digits <= 8; digits++) {
      const pins = symbol('display', { digits }).pins
      expect(new Set(pins.map((pin) => `${pin.pos.x},${pin.pos.y}`)).size).toBe(digits)
    }
  })
})

describe('the cycling switch and the bit converters', () => {
  const symbol = (type: string, params?: Readonly<Record<string, number>>) =>
    symbolFor(type, resolveParams(builtinComponents.get(type), params))

  it('gives the cycling switch the pin of a clock', () => {
    expect(symbol('cycle').pins).toEqual(symbol('clock').pins)
  })

  it('puts the digit on one side of a converter and the bits on the other, bit 0 on top', () => {
    for (let bits = 1; bits <= 4; bits++) {
      const split = symbol('tobits', { bits })
      const join = symbol('frombits', { bits })
      expect(split.pins.filter((pin) => pin.pos.x > 0).map((pin) => pin.name)).toEqual(
        Array.from({ length: bits }, (_, i) => `b${i}`),
      )
      expect(join.pins.filter((pin) => pin.pos.x < 0).map((pin) => pin.name)).toEqual(
        Array.from({ length: bits }, (_, i) => `b${i}`),
      )
      const rows = split.pins.filter((pin) => pin.name !== 'in').map((pin) => pin.pos.y)
      expect(rows).toEqual([...rows].sort((a, b) => a - b))
      expect(split.notes?.map((note) => note.text)).toEqual(
        Array.from({ length: bits }, (_, i) => String(2 ** i)),
      )
    }
  })
})

describe('IEC gate symbols', () => {
  const families = { and: '&', nand: '&', or: '≥1', nor: '≥1', xor: '=1', xnor: '=1' }

  it('keeps every pin and the bounds of the ANSI shape', () => {
    for (const [type, text] of Object.entries(families)) {
      for (let inputs = 2; inputs <= 6; inputs++) {
        const ansi = symbolFor(type, resolveParams(builtinComponents.get(type), { inputs }))
        const iec = inStyle(ansi, 'iec')
        expect(iec).not.toBe(ansi)
        expect(placed(iec)).toEqual(placed(ansi))
        expect(iec.bounds).toEqual(ansi.bounds)
        expect(iec.label?.text).toBe(text)
        expect(inStyle(ansi, 'iec')).toBe(iec)
      }
    }
    for (const type of ['not', 'buffer']) {
      const ansi = symbolFor(type, resolveParams(builtinComponents.get(type)))
      expect(placed(inStyle(ansi, 'iec'))).toEqual(placed(ansi))
      expect(inStyle(ansi, 'iec').label?.text).toBe('1')
    }
  })

  it('leaves the ANSI style, and parts with no IEC box, as they are', () => {
    const and = symbolFor('and', resolveParams(builtinComponents.get('and')))
    expect(inStyle(and, 'ansi')).toBe(and)
    expect(inStyle(and, undefined)).toBe(and)
    const dff = symbolFor('dff', resolveParams(builtinComponents.get('dff')))
    expect(inStyle(dff, 'iec')).toBe(dff)
  })
})

describe('leads', () => {
  it('runs every lead from its pin into the bounds, in either gate style', () => {
    for (const { type, params } of allVariants()) {
      for (const style of ['ansi', 'iec'] as const) {
        const symbol = inStyle(symbolFor(type, params), style)
        for (const pin of symbol.pins) {
          expect(pin.lead ?? 1, `${type} ${pin.name}`).toBeGreaterThan(0)
          expect(rectContainsPoint(symbol.bounds, leadEnd(pin)), `${type} ${pin.name}`).toBe(true)
        }
      }
    }
  })

  it('ends each lead on the body of the shape it is drawn with', () => {
    const xor = symbolFor('xor', resolveParams(builtinComponents.get('xor')))
    // The ANSI back of an XOR is curved and set back; an IEC box is flat at -2.
    expect(leadEnd(xor.pins[0]).x).toBeLessThan(-2)
    expect(leadEnd(inStyle(xor, 'iec').pins[0]).x).toBe(-2)
    // A bubble shortens the lead of an output.
    const nand = symbolFor('nand', resolveParams(builtinComponents.get('nand')))
    const out = nand.pins.find((pin) => pin.name === 'out')!
    expect(leadEnd(out).x).toBeCloseTo(2.6)
  })
})

describe('the look of a named circuit', () => {
  const ref = {
    circuit: 'k2',
    name: 'Half adder',
    inputs: [{ port: 'c1', label: 'A' }, { port: 'c2', label: 'B' }],
    outputs: [{ port: 'c5', label: 'S' }, { port: 'c6', label: 'C' }],
  }
  const chipOf = (look: SubRef['look']) => symbolOf({ type: SUB_TYPE, params: {}, sub: { ...ref, look } })
  const pinOf = (look: SubRef['look'], port: string) => chipOf(look).pins.find((pin) => pin.name === port)!

  it('puts a pin on the side it is given, on the grid and pointing out', () => {
    const look = { sides: { c2: 'top', c5: 'bottom', c6: 'left' } } as const
    expect(pinOf(look, 'c2').dir).toEqual({ x: 0, y: -1 })
    expect(pinOf(look, 'c5').dir).toEqual({ x: 0, y: 1 })
    expect(pinOf(look, 'c6').dir).toEqual({ x: -1, y: 0 })
    for (const pin of chipOf(look).pins) {
      expect(Number.isInteger(pin.pos.x) && Number.isInteger(pin.pos.y)).toBe(true)
    }
    const { bounds } = chipOf(look)
    expect(pinOf(look, 'c2').pos.y).toBe(bounds.y0)
    expect(pinOf(look, 'c5').pos.y).toBe(bounds.y1)
    // Nothing is left on the right, so the box ends at its body there.
    expect(bounds.x1).toBe(4)
  })

  it('grows wider when asked, and to fit the pins along its top', () => {
    expect(pinOf({ width: 12 }, 'c5').pos.x).toBe(7)
    const crowded = { width: 4, sides: { c1: 'top', c2: 'top', c5: 'top', c6: 'top' } } as const
    const xs = chipOf(crowded).pins.map((pin) => pin.pos.x)
    expect(new Set(xs).size).toBe(4)
    expect(chipOf(crowded).bounds.x1 - chipOf(crowded).bounds.x0).toBeGreaterThanOrEqual(8)
  })
})
