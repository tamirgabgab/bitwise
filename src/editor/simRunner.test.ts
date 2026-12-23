import { describe, expect, it } from 'vitest'
import { Simulator, formatSignal } from '../core/index.ts'
import { HISTORY_TICKS, OSCILLATION_TICKS, SimRunner } from './simRunner.ts'

/** An input into a chain of `length` inverters, each one tick slow. */
function chain(length: number) {
  const sim = new Simulator()
  const input = sim.addComponent('input')
  let previous = { component: input, port: 'out' }
  const gates: number[] = []
  for (let i = 0; i < length; i++) {
    const gate = sim.addComponent('not')
    sim.connect(previous, { component: gate, port: 'in' })
    previous = { component: gate, port: 'out' }
    gates.push(gate)
  }
  const read = (gate: number) => formatSignal(sim.readPin({ component: gate, port: 'out' }))
  return { sim, input, gates, read }
}

describe('SimRunner', () => {
  it('turns seconds into ticks at the chosen speed', () => {
    const { sim } = chain(50)
    const runner = new SimRunner(sim)
    expect(runner.advance(0.1, 100)).toBe(true)
    expect(sim.time).toBe(10)
  })

  it('carries a fraction of a tick over to the next frame', () => {
    const { sim } = chain(50)
    const runner = new SimRunner(sim)
    // 0.016 s at 100 ticks/s is 1.6 ticks a frame.
    expect(runner.advance(0.016, 100)).toBe(true)
    expect(sim.time).toBe(1)
    expect(runner.advance(0.016, 100)).toBe(true)
    expect(sim.time).toBe(3)
  })

  it('waits when less than one tick has gone by', () => {
    const { sim } = chain(5)
    const runner = new SimRunner(sim)
    expect(runner.advance(0.4, 1)).toBe(false)
    expect(sim.time).toBe(0)
    expect(runner.advance(0.7, 1)).toBe(true)
    expect(sim.time).toBe(1)
  })

  it('does not move time while the circuit is at rest', () => {
    const { sim } = chain(3)
    const runner = new SimRunner(sim)
    sim.settle()
    const time = sim.time
    expect(runner.advance(5, 100)).toBe(false)
    expect(sim.time).toBe(time)
  })

  it('does not save up time spent at rest', () => {
    const { sim, input } = chain(20)
    const runner = new SimRunner(sim)
    sim.settle()
    runner.advance(0.009, 100)
    const time = sim.time
    sim.setState(input, [1])
    // Without the reset, the 0.9 ticks left over would make this 1 tick.
    expect(runner.advance(0.005, 100)).toBe(false)
    expect(sim.time).toBe(time)
  })

  it('settles the whole circuit in one go at full speed', () => {
    const { sim, gates, read } = chain(30)
    const runner = new SimRunner(sim)
    expect(runner.advance(0.016, 'max')).toBe(true)
    expect(sim.pendingEvents).toBe(0)
    expect(read(gates[29])).toBe('0')
    // Time stops at the last change instead of running on.
    expect(sim.time).toBe(31)
  })

  it('cannot be stalled by a circuit that never settles', () => {
    // A NAND fed its own output: steady while the switch is 0, and an
    // oscillator once it is 1.
    const sim = new Simulator()
    const input = sim.addComponent('input')
    const nand = sim.addComponent('nand')
    sim.connect({ component: input, port: 'out' }, { component: nand, port: 'in0' })
    sim.connect({ component: nand, port: 'out' }, { component: nand, port: 'in1' })
    sim.settle()
    sim.setState(input, [1])
    const start = sim.time
    const runner = new SimRunner(sim)
    expect(runner.advance(0.016, 'max')).toBe(true)
    expect(sim.time).toBe(start + 2000)
    expect(runner.advance(1000, 100)).toBe(true)
    expect(sim.time).toBe(start + 4000)
    expect(sim.pendingEvents).toBeGreaterThan(0)
  })

  it('steps one tick at a time', () => {
    const { sim, gates, read } = chain(3)
    const runner = new SimRunner(sim)
    runner.step()
    expect(sim.time).toBe(1)
    expect(read(gates[0])).toBe('X')
    runner.step()
    expect(read(gates[0])).toBe('1')
    expect(read(gates[1])).toBe('X')
  })
})

describe('SimRunner with a clock', () => {
  /** A clock into a T flip-flop held at T = 1, so Q flips on every edge. */
  function toggler() {
    const sim = new Simulator()
    const clock = sim.addComponent('clock', { params: { half: 5 } })
    const one = sim.addComponent('const')
    const flip = sim.addComponent('tff')
    sim.connect({ component: clock, port: 'out' }, { component: flip, port: 'clk' })
    sim.connect({ component: one, port: 'out' }, { component: flip, port: 't' })
    const q = () => formatSignal(sim.readPin({ component: flip, port: 'q' }))
    return { sim, clocks: [{ component: clock, port: 'out' }], q }
  }

  it('keeps time moving, since a clock is never at rest', () => {
    const { sim } = toggler()
    const runner = new SimRunner(sim)
    expect(runner.advance(1, 100)).toBe(true)
    expect(runner.advance(1, 100)).toBe(true)
    expect(sim.time).toBe(200)
  })

  it('steps to the next rising edge and lets it spread', () => {
    const { sim, clocks, q } = toggler()
    const runner = new SimRunner(sim)
    expect(runner.stepToEdge(clocks)).toBe(true)
    // The clock rises at tick 6 and the flip-flop answers one tick later.
    expect(sim.time).toBe(7)
    expect(q()).toBe('1')
    expect(runner.stepToEdge(clocks)).toBe(true)
    expect(sim.time).toBe(17)
    expect(q()).toBe('0')
  })

  it('runs a number of ticks and stops there', () => {
    const { sim } = toggler()
    const runner = new SimRunner(sim)
    expect(runner.stepTicks(25)).toBe(25)
    expect(sim.time).toBe(25)
    expect(runner.stepTicks(-3)).toBe(0)
    expect(sim.time).toBe(25)
  })

  it('stops a run of ticks where the circuit comes to rest', () => {
    const { sim } = chain(3)
    const runner = new SimRunner(sim)
    const done = runner.stepTicks(1000)
    expect(done).toBeLessThan(1000)
    expect(sim.pendingEvents).toBe(0)
    expect(sim.time).toBe(done)
  })

  it('gives up when no clock ever rises', () => {
    const { sim } = chain(3)
    const runner = new SimRunner(sim)
    expect(runner.stepToEdge([])).toBe(false)
    expect(sim.time).toBe(2500)
  })

  it('calls back after every tick', () => {
    const { sim } = toggler()
    const seen: number[] = []
    const runner = new SimRunner(sim, () => {
      seen.push(sim.time)
    })
    runner.advance(0.03, 100)
    runner.step()
    expect(seen).toEqual([1, 2, 3, 4])
  })

  it('is not taken for an oscillator', () => {
    const { sim } = toggler()
    const runner = new SimRunner(sim)
    runner.advance(10, 100)
    expect(runner.oscillating).toBe(false)
  })
})

describe('SimRunner on a circuit that goes round in circles', () => {
  /** A NAND fed its own output: an oscillator once the switch is 1. */
  function loop() {
    const sim = new Simulator()
    const input = sim.addComponent('input')
    const nand = sim.addComponent('nand')
    sim.connect({ component: input, port: 'out' }, { component: nand, port: 'in0' })
    sim.connect({ component: nand, port: 'out' }, { component: nand, port: 'in1' })
    sim.settle()
    return { sim, input }
  }

  it('says so once it has gone on long enough', () => {
    const { sim, input } = loop()
    const runner = new SimRunner(sim)
    runner.advance(1, 100)
    expect(runner.oscillating).toBe(false)
    sim.setState(input, [1])
    runner.nudge()
    runner.advance((OSCILLATION_TICKS - 1) / 100, 100)
    expect(runner.oscillating).toBe(false)
    runner.advance(0.01, 100)
    expect(runner.oscillating).toBe(true)
  })

  it('starts counting again when the circuit is touched, and stops when it rests', () => {
    const { sim, input } = loop()
    const runner = new SimRunner(sim)
    sim.setState(input, [1])
    runner.advance(5, 100)
    expect(runner.oscillating).toBe(true)
    runner.nudge()
    expect(runner.oscillating).toBe(false)
    runner.advance(5, 100)
    expect(runner.oscillating).toBe(true)
    sim.setState(input, [0])
    runner.advance(5, 100)
    expect(runner.oscillating).toBe(false)
  })

  it('does not mistake a long chain that is still settling', () => {
    const { sim } = chain(150)
    const runner = new SimRunner(sim)
    runner.advance(1.4, 100)
    expect(sim.pendingEvents).toBeGreaterThan(0)
    expect(runner.oscillating).toBe(false)
  })
})

describe('SimRunner.stepBack', () => {
  it('undoes one tick at a time', () => {
    const { sim, input, gates, read } = chain(3)
    const runner = new SimRunner(sim)
    sim.settle()
    expect(runner.canStepBack).toBe(false)
    sim.setState(input, [1])
    const start = sim.time
    // The switch answers after one tick, and each gate one tick after that.
    runner.step()
    runner.step()
    runner.step()
    expect(read(gates[1])).toBe('1')
    expect(runner.canStepBack).toBe(true)
    expect(runner.stepBack()).toBe(true)
    expect(sim.time).toBe(start + 2)
    expect(read(gates[1])).toBe('0')
    expect(read(gates[0])).toBe('0')
    expect(runner.stepBack()).toBe(true)
    expect(sim.time).toBe(start + 1)
    expect(read(gates[0])).toBe('1')
    expect(runner.stepBack()).toBe(true)
    expect(sim.time).toBe(start)
    expect(runner.stepBack()).toBe(false)
  })

  it('plays the same way forwards again', () => {
    const { sim, input, gates, read } = chain(3)
    const runner = new SimRunner(sim)
    sim.settle()
    sim.setState(input, [1])
    runner.advance(0.05, 100)
    const seen = gates.map(read)
    runner.stepBack()
    runner.stepBack()
    runner.step()
    runner.step()
    expect(gates.map(read)).toEqual(seen)
  })

  it('keeps only so many ticks', () => {
    const { sim } = chain(1)
    const clock = sim.addComponent('clock')
    expect(clock).toBeGreaterThan(0)
    const runner = new SimRunner(sim)
    runner.advance(10, 100)
    let back = 0
    while (runner.stepBack()) back++
    expect(back).toBe(HISTORY_TICKS)
    expect(sim.time).toBe(1000 - HISTORY_TICKS)
  })

  it('cannot go back past an edit of the circuit', () => {
    const { sim, input } = chain(3)
    const runner = new SimRunner(sim)
    sim.setState(input, [1])
    runner.step()
    sim.addComponent('not')
    expect(runner.canStepBack).toBe(false)
    expect(runner.stepBack()).toBe(false)
  })

  it('forgets when told to', () => {
    const { sim } = chain(3)
    const runner = new SimRunner(sim)
    runner.step()
    runner.forget()
    expect(runner.canStepBack).toBe(false)
  })
})

describe('SimRunner with a listener that asks to stop', () => {
  it('stops in the middle of a frame', () => {
    const { sim } = chain(50)
    const runner = new SimRunner(sim, () => sim.time === 7)
    expect(runner.advance(0.3, 100)).toBe(true)
    expect(sim.time).toBe(7)
    runner.advance(1, 'max')
    expect(sim.pendingEvents).toBe(0)
  })
})
