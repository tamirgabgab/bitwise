import { beforeEach, describe, expect, it } from 'vitest'
import type { Terminal, WireEnd } from './document.ts'
import {
  clearHeat,
  criticalMarks,
  currentScope,
  heatOfParts,
  isBusOpened,
  setSwitch,
  toggleBusDigits,
  wireTrail,
  describeNode,
  holdButton,
  isMetered,
  litLamps,
  pokeInput,
  isWatched,
  meterReadings,
  stepSimulation,
  toggleMeter,
  unpinMeter,
  toggleWatch,
  unwatchRow,
} from './session.ts'
import { useSim } from './simStore.ts'
import { resetEditor, useEditor } from './store.ts'

const editor = () => useEditor.getState()
const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })
const at = (component: string, port: string): WireEnd => ({
  kind: 'terminal',
  terminal: pin(component, port),
})

/** Input c1 wired to NOT gate c2, whose output goes to output c4. */
function inverter(): void {
  editor().addComponent('input', { x: 0, y: 0 })
  editor().addComponent('not', { x: 10, y: 0 })
  editor().connect(at('c1', 'out'), at('c2', 'in'))
  editor().addComponent('output', { x: 20, y: 0 })
  editor().connect(at('c2', 'out'), at('c4', 'in'))
}

beforeEach(() => resetEditor())

describe('wires followed in the timing diagram', () => {
  it('adds a row for a wire and takes it away again', () => {
    inverter()
    const before = currentScope().signals.length
    expect(toggleWatch(pin('c1', 'out'))).toBe(true)
    const rows = currentScope().signals
    expect(rows).toHaveLength(before + 1)
    expect(rows[rows.length - 1].kind).toBe('wire')
    // Any terminal on the same wire finds the same row.
    expect(isWatched(pin('c2', 'in'))).toBe(true)
    expect(useSim.getState().scopeRows).toBe(before + 1)
    expect(toggleWatch(pin('c2', 'in'))).toBe(false)
    expect(currentScope().signals).toHaveLength(before)
  })

  it('records what the wire carries', () => {
    inverter()
    toggleWatch(pin('c2', 'out'))
    for (let i = 0; i < 4; i++) stepSimulation()
    const scope = currentScope()
    const row = scope.signals[scope.signals.length - 1]
    expect(scope.recorder.spans(row.key, 0, scope.time + 1).length).toBeGreaterThan(0)
  })

  it('takes a row away by its key', () => {
    inverter()
    toggleWatch(pin('c1', 'out'))
    const row = currentScope().signals.at(-1)!
    unwatchRow(row.key)
    expect(isWatched(pin('c1', 'out'))).toBe(false)
  })

  it('forgets a wire whose part is deleted', () => {
    inverter()
    toggleWatch(pin('c2', 'out'))
    editor().setSelection(['c2', 'c4'])
    editor().deleteSelection()
    expect(currentScope().signals.every((row) => row.kind !== 'wire')).toBe(true)
  })
})

describe('the longest path on the canvas', () => {
  it('marks the gates on it and the wires into and out of them', () => {
    inverter()
    const marks = criticalMarks()
    expect([...marks.parts]).toEqual(['c2'])
    expect(marks.wires.size).toBe(2)
  })

  it('is worked out again after an edit', () => {
    inverter()
    const before = criticalMarks()
    editor().setSelection(['c4'])
    editor().deleteSelection()
    const after = criticalMarks()
    expect(after).not.toBe(before)
    expect(after.wires.size).toBe(1)
  })

  it('stops being marked when the circuit gets a loop', () => {
    inverter()
    useSim.getState().setCriticalShown(true)
    editor().addComponent('not', { x: 10, y: 10 })
    const loop = Object.keys(editor().doc.components).find((id) => !['c1', 'c2', 'c4'].includes(id))
    editor().connect(at(loop as string, 'out'), at(loop as string, 'in'))
    expect(useSim.getState().depth).toBeUndefined()
    expect(useSim.getState().criticalShown).toBe(false)
  })
})

describe('the probe', () => {
  it('names the pin it sits on among the pins of the wire', () => {
    inverter()
    const info = describeNode(pin('c2', 'out'))
    expect(info.here).toMatchObject({ part: 'c2', port: 'out', drives: true })
    expect(info.drivers).toContain(info.here)
    expect(describeNode(pin('c4', 'in')).here).toMatchObject({ part: 'c4', drives: false })
  })
})

describe('the meter board', () => {
  it('pins a wire, reads it as it runs, and takes it off', () => {
    inverter()
    expect(toggleMeter(pin('c2', 'out'))).toBe(true)
    expect(isMetered(pin('c4', 'in'))).toBe(true)
    expect(useSim.getState().meters).toBe(1)
    for (let i = 0; i < 4; i++) stepSimulation()
    const [meter] = meterReadings()
    // The switch starts at 0, so the inverter gives 1.
    expect(meter.signal).toEqual([1])
    expect(meter.format).toBe('digits')
    unpinMeter(meter.key)
    expect(meterReadings()).toEqual([])
    expect(useSim.getState().meters).toBe(0)
  })

  it('drops a wire whose part is deleted', () => {
    inverter()
    toggleMeter(pin('c1', 'out'))
    editor().setSelection(['c1'])
    editor().deleteSelection()
    expect(meterReadings()).toEqual([])
  })
})

describe('a bus opened to its digits', () => {
  it('gets a row per digit that keeps the past of the bus', () => {
    editor().addComponent('input', { x: 0, y: 0 })
    editor().setParams('c1', { width: 3 })
    const bus = currentScope().signals.find((row) => row.key === 'c1')!
    expect(bus.width).toBe(3)
    setSwitch('c1', '101')
    stepSimulation()
    setSwitch('c1', '011')
    stepSimulation()
    toggleBusDigits('c1')
    expect(isBusOpened('c1')).toBe(true)
    const scope = currentScope()
    const digits = scope.signals.filter((row) => row.digit !== undefined)
    expect(digits.map((row) => row.name)).toEqual(['c1[2]', 'c1[1]', 'c1[0]'].map((name) => name.replace('c1', bus.name)))
    const top = digits[0]
    // Digit 2 was 1 before the change and 0 after it (X until the switch first took effect).
    expect(scope.recorder.spans(top.key, 0, scope.time + 1).map((span) => span.digit).slice(-2)).toEqual([1, 0])
    toggleBusDigits('c1')
    expect(currentScope().signals.some((row) => row.digit !== undefined)).toBe(false)
  })
})

describe('the heat map and the trail', () => {
  it('counts how often each part was evaluated while it is shown', () => {
    inverter()
    useSim.getState().setHeatShown(true)
    clearHeat()
    for (let flip = 0; flip < 3; flip++) {
      setSwitch('c1', flip % 2)
      for (let i = 0; i < 3; i++) stepSimulation()
    }
    const heat = heatOfParts()
    expect(heat.get('c2')).toBeGreaterThan(0)
    expect(Math.max(...heat.values())).toBe(1)
    useSim.getState().setHeatShown(false)
  })

  it('remembers what a wire carried lately', () => {
    inverter()
    for (let flip = 0; flip < 3; flip++) {
      setSwitch('c1', flip % 2)
      for (let i = 0; i < 3; i++) stepSimulation()
    }
    const trail = wireTrail(pin('c2', 'out'))
    expect(trail.length).toBeGreaterThan(1)
    expect(trail.at(-1)!.text).toBe('1')
  })
})


describe('what the soft sounds listen to', () => {
  /** Steps the open circuit until nothing is left to happen. */
  const settle = (): void => {
    for (let i = 0; i < 20; i++) stepSimulation()
  }

  it('lists the lamps of one digit that are lit', () => {
    inverter()
    settle()
    // The switch is 0, so the NOT lights the lamp.
    expect([...litLamps()]).toEqual(['c4'])
    setSwitch('c1', 1)
    settle()
    expect(litLamps().size).toBe(0)
  })

  it('counts every switch and button the user works, and how', () => {
    inverter()
    editor().addComponent('button', { x: 0, y: 6 })
    const button = Object.values(editor().doc.components).find((part) => part.type === 'button')!.id
    const before = useSim.getState().worked.count
    pokeInput('c1', 1)
    expect(useSim.getState().worked).toEqual({ count: before + 1, kind: 'switch' })
    holdButton(button, true)
    expect(useSim.getState().worked).toEqual({ count: before + 2, kind: 'press' })
    holdButton(button, false)
    expect(useSim.getState().worked).toEqual({ count: before + 3, kind: 'release' })
    // A switch that cannot take the value is no work.
    pokeInput('nothing', 1)
    expect(useSim.getState().worked.count).toBe(before + 3)
  })
})
