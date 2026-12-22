import { describe, expect, it } from 'vitest'
import { Simulator } from '../core/index.ts'
import { JournaledSimulator, replayOps } from './journaledSim.ts'
import type { SimOp } from './journaledSim.ts'

describe('a simulator that writes down its changes', () => {
  it('lets a copy make the same changes and restore its snapshots', () => {
    const ops: SimOp[] = []
    const sim = new JournaledSimulator((op) => ops.push(op))
    sim.setRadix(3)
    let not = 0
    sim.batch(() => {
      const input = sim.addComponent('input')
      not = sim.addComponent('not')
      sim.connect({ component: input, port: 'out' }, { component: not, port: 'in' })
    })
    sim.setState(1, [2])
    const copy = new Simulator()
    replayOps(copy, structuredClone(ops))
    copy.run(5)
    expect(sim.restore(structuredClone(copy.snapshot()))).toBe(true)
    expect(sim.readPin({ component: not, port: 'out' })).toEqual([0])
    expect(sim.time).toBe(5)
  })

  it('writes down only what was asked from outside', () => {
    const ops: SimOp[] = []
    const sim = new JournaledSimulator((op) => ops.push(op))
    const a = sim.addComponent('input')
    const b = sim.addComponent('output')
    sim.connect({ component: a, port: 'out' }, { component: b, port: 'in' })
    sim.removeComponent(a)
    expect(ops.map((op) => op[0])).toEqual(['add', 'add', 'connect', 'remove'])
  })

  it('refuses a copy that hands out other ids', () => {
    const copy = new Simulator()
    copy.addComponent('input')
    expect(() => replayOps(copy, [['add', 'input', {}, 1]])).toThrow()
  })
})
