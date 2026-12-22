import { describe, expect, it } from 'vitest'
import { Simulator } from '../simulator.ts'
import type { ComponentId } from '../simulator.ts'
import { formatSignal, parseSignal } from '../signal.ts'

/** A part with a switch on each named input; `radix` 2 unless given. */
function bench(type: string, params: Record<string, number>, radix = 2) {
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
  return { sim, part, drive, read }
}

describe('tri-state buffer', () => {
  it('passes its input while En is on and floats while it is off', () => {
    const { drive, read } = bench('tristate', { width: 2 })
    drive('in', '10')
    drive('en', '1')
    expect(read('out')).toBe('10')
    drive('en', '0')
    expect(read('out')).toBe('ZZ')
  })

  it('counts an unattached En as on, and an unknown one as unknown', () => {
    const { drive, read } = bench('tristate', { width: 1 })
    drive('in', '1')
    expect(read('out')).toBe('1')
    drive('en', 'X')
    expect(read('out')).toBe('X')
  })

  it('lets two buffers share one wire, each in turn', () => {
    const sim = new Simulator()
    const a = sim.addComponent('tristate', { params: { width: 1 } })
    const b = sim.addComponent('tristate', { params: { width: 1 } })
    const lamp = sim.addComponent('output', { params: { width: 1 } })
    const inA = sim.addComponent('input', { params: { width: 1 } })
    const inB = sim.addComponent('input', { params: { width: 1 } })
    const enA = sim.addComponent('input', { params: { width: 1 } })
    const enB = sim.addComponent('input', { params: { width: 1 } })
    sim.connect({ component: inA, port: 'out' }, { component: a, port: 'in' })
    sim.connect({ component: inB, port: 'out' }, { component: b, port: 'in' })
    sim.connect({ component: enA, port: 'out' }, { component: a, port: 'en' })
    sim.connect({ component: enB, port: 'out' }, { component: b, port: 'en' })
    const bus = sim.connect({ component: a, port: 'out' }, { component: lamp, port: 'in' })
    sim.connect({ component: b, port: 'out' }, { component: lamp, port: 'in' })
    sim.setState(inA, [1])
    sim.setState(inB, [0])
    sim.setState(enA, [1])
    sim.setState(enB, [0])
    sim.settle()
    expect(formatSignal(sim.readPin({ component: lamp, port: 'in' }))).toBe('1')
    sim.setState(enA, [0])
    sim.setState(enB, [1])
    sim.settle()
    expect(formatSignal(sim.readPin({ component: lamp, port: 'in' }))).toBe('0')
    expect(bus).toBeDefined()
  })
})

describe('pull resistor', () => {
  it('gives a floating wire the top value when pulled up, 0 when pulled down', () => {
    const up = bench('pull', { width: 2, up: 1 }, 3)
    up.drive('in', 'Z1')
    expect(up.read('out')).toBe('21')
    const down = bench('pull', { width: 1, up: 0 })
    down.drive('in', 'Z')
    expect(down.read('out')).toBe('0')
  })

  it('passes a digit through and keeps X unknown', () => {
    const { drive, read } = bench('pull', { width: 1, up: 1 })
    drive('in', '0')
    expect(read('out')).toBe('0')
    drive('in', 'X')
    expect(read('out')).toBe('X')
  })

})
