import { describe, expect, it } from 'vitest'
import { Simulator } from '../simulator.ts'
import type { ComponentId } from '../simulator.ts'
import { formatSignal, parseSignal } from '../signal.ts'
import { KEYBOARD_QUEUE, TERMINAL_COLUMNS, TERMINAL_LINES, printed, typed } from './peripheral.ts'
import type { KeyboardState } from './peripheral.ts'

function bench(type: string, params: Record<string, number> = {}, radix = 2) {
  const sim = new Simulator(undefined, radix)
  const part = sim.addComponent(type, { params })
  const sources = new Map<string, ComponentId>()
  const drive = (port: string, text: string): void => {
    let source = sources.get(port)
    if (source === undefined) {
      source = sim.addComponent('input', { params: { width: text.length } })
      sim.connect({ component: source, port: 'out' }, { component: part, port })
      sources.set(port, source)
    }
    sim.setState(source, parseSignal(text, radix))
    sim.settle()
  }
  const read = (port: string): string => formatSignal(sim.readPin({ component: part, port }))
  const tick = (): void => {
    drive('clk', '0')
    drive('clk', (radix - 1).toString(16))
  }
  return { sim, part, drive, read, tick }
}

const ascii = (char: string): string => char.charCodeAt(0).toString(2).padStart(7, '0')

describe('keyboard', () => {
  it('shows the oldest character typed and lets it go when read on a clock edge', () => {
    const { sim, part, drive, read, tick } = bench('keyboard')
    drive('clk', '0')
    let state = sim.getState(part) as KeyboardState
    state = typed(typed(state, 72), 105)
    sim.setState(part, state)
    sim.settle()
    expect(read('data')).toBe(ascii('H'))
    expect(read('avail')).toBe('1')
    drive('read', '1')
    tick()
    expect(read('data')).toBe(ascii('i'))
    tick()
    expect(read('avail')).toBe('0')
    expect(read('data')).toBe('0000000')
  })

  it('drops what is typed once it is full', () => {
    let state: KeyboardState = { queue: [], clock: 'unknown' }
    for (let i = 0; i < KEYBOARD_QUEUE + 5; i++) state = typed(state, 65)
    expect(state.queue).toHaveLength(KEYBOARD_QUEUE)
  })
})

describe('terminal', () => {
  it('prints a character on each rising edge while WE is on', () => {
    const { sim, part, drive, tick } = bench('terminal')
    drive('we', '1')
    for (const char of 'Hi') {
      drive('data', ascii(char))
      tick()
    }
    const screen = sim.getState(part) as { lines: string[] }
    expect(screen.lines).toEqual(['Hi'])
    drive('clear', '1')
    expect((sim.getState(part) as { lines: string[] }).lines).toEqual([''])
  })

  it('starts a line on a newline, takes a character back on a backspace, and keeps the last lines', () => {
    expect(printed(['ab'], 10)).toEqual(['ab', ''])
    expect(printed(['ab'], 8)).toEqual(['a'])
    let lines = ['']
    for (let i = 0; i < TERMINAL_LINES + 3; i++) lines = printed(lines, 10)
    expect(lines).toHaveLength(TERMINAL_LINES)
    let long = ['']
    for (let i = 0; i < TERMINAL_COLUMNS + 1; i++) long = printed(long, 65)
    expect(long).toHaveLength(2)
  })
})

describe('encoder', () => {
  it('gives the number of the input that is on, the highest winning with priority', () => {
    const { drive, read } = bench('encoder', { inputs: 4, select: 2, priority: 1 })
    drive('in0', '0')
    drive('in1', '0')
    drive('in2', '0')
    drive('in3', '0')
    expect(read('valid')).toBe('0')
    drive('in1', '1')
    expect(read('out')).toBe('01')
    expect(read('valid')).toBe('1')
    drive('in3', '1')
    expect(read('out')).toBe('11')
  })

  it('gives X for two inputs on without priority', () => {
    const { drive, read } = bench('encoder', { inputs: 2, select: 1, priority: 0 })
    drive('in0', '1')
    drive('in1', '1')
    expect(read('out')).toBe('X')
    drive('in0', '0')
    expect(read('out')).toBe('1')
  })
})

describe('bit extender', () => {
  it('fills with zeros, or with the sign', () => {
    const zero = bench('extend', { width: 4, to: 8, sign: 0 })
    zero.drive('in', '1010')
    expect(zero.read('out')).toBe('00001010')
    const signed = bench('extend', { width: 4, to: 8, sign: 1 })
    signed.drive('in', '1010')
    expect(signed.read('out')).toBe('11111010')
    signed.drive('in', '0101')
    expect(signed.read('out')).toBe('00000101')
  })

  it('keeps the lowest digits when it narrows', () => {
    const { drive, read } = bench('extend', { width: 4, to: 2, sign: 0 })
    drive('in', '1101')
    expect(read('out')).toBe('01')
  })
})

describe('random source', () => {
  it('gives the same numbers from the same seed, a new one on each edge', () => {
    const a = bench('random', { width: 8, seed: 7 })
    const b = bench('random', { width: 8, seed: 7 })
    const seen: string[] = []
    for (let i = 0; i < 5; i++) {
      a.tick()
      b.tick()
      expect(a.read('out')).toBe(b.read('out'))
      seen.push(a.read('out'))
    }
    expect(new Set(seen).size).toBeGreaterThan(2)
  })

  it('stays within the radix', () => {
    const { read, tick } = bench('random', { width: 6, seed: 3 }, 3)
    for (let i = 0; i < 10; i++) {
      tick()
      expect(read('out')).toMatch(/^[012]{6}$/)
    }
  })
})
