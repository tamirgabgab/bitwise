import { describe, expect, it } from 'vitest'
import { addComponent, addText, addWire, emptyDoc, setComponentDelay, setComponentLabel } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { replacePart, replaceable } from './replace.ts'
import { SimBridge } from './simBridge.ts'

const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

/** Switches c1 and c2 into a three-input AND c3, into output c4. */
function andCircuit(): CircuitDoc {
  let doc = emptyDoc()
  doc = addComponent(doc, 'input', { x: 0, y: 0 }).doc
  doc = addComponent(doc, 'input', { x: 0, y: 4 }).doc
  doc = addComponent(doc, 'and', { x: 8, y: 2 }, { params: { inputs: 3 }, rotation: 1 }).doc
  doc = addComponent(doc, 'output', { x: 16, y: 2 }).doc
  doc = addWire(doc, pin('c1', 'out'), pin('c3', 'in0'))!.doc
  doc = addWire(doc, pin('c2', 'out'), pin('c3', 'in1'))!.doc
  doc = addWire(doc, pin('c3', 'out'), pin('c4', 'in'))!.doc
  doc = setComponentLabel(doc, 'c3', 'Gate')
  return setComponentDelay(doc, 'c3', 3)
}

describe('replacePart', () => {
  it('makes a gate another gate and keeps its wires, place, name, delay and inputs', () => {
    const done = replacePart(andCircuit(), 'c3', 'or', 2)!
    expect(done.dropped).toBe(0)
    const part = done.doc.components.c3
    expect(part).toMatchObject({ type: 'or', label: 'Gate', delay: 3, rotation: 1, pos: { x: 8, y: 2 } })
    expect(part.params.inputs).toBe(3)
    expect(Object.keys(done.doc.wires)).toHaveLength(3)
  })

  it('takes away the wires on pins the new type does not have, and counts them', () => {
    const done = replacePart(andCircuit(), 'c3', 'not', 2)!
    // NOT has `in` and `out`: the wires on in0 and in1 have nowhere to go.
    expect(done.dropped).toBe(2)
    expect(Object.values(done.doc.wires).map((wire) => wire.from)).toEqual([pin('c3', 'out')])
  })

  it('keeps the clock and the outputs of a flip-flop made another one', () => {
    let doc = emptyDoc()
    doc = addComponent(doc, 'clock', { x: 0, y: 0 }).doc
    doc = addComponent(doc, 'input', { x: 0, y: 4 }).doc
    doc = addComponent(doc, 'dff', { x: 8, y: 2 }).doc
    doc = addWire(doc, pin('c1', 'out'), pin('c3', 'clk'))!.doc
    doc = addWire(doc, pin('c2', 'out'), pin('c3', 'd'))!.doc
    const done = replacePart(doc, 'c3', 'jkff', 2)!
    expect(done.dropped).toBe(1)
    expect(Object.values(done.doc.wires).map((wire) => wire.to)).toEqual([pin('c3', 'clk')])
  })

  it('makes nothing of a part that is not a built-in part with pins', () => {
    const doc = addText(andCircuit(), { x: 0, y: -4 }, 'Note').doc
    expect(replacePart(doc, 'c5', 'and', 2)).toBeUndefined()
    expect(replacePart(doc, 'c3', 'text', 2)).toBeUndefined()
    expect(replacePart(doc, 'c3', 'and', 2)).toBeUndefined()
    expect(replacePart(doc, 'c9', 'or', 2)).toBeUndefined()
    expect(replaceable('net')).toBe(false)
    expect(replaceable('circuit')).toBe(false)
    expect(replaceable('xor')).toBe(true)
  })

  it('leaves a drawing the simulator runs', () => {
    const doc = replacePart(andCircuit(), 'c3', 'or', 2)!.doc
    const bridge = new SimBridge()
    bridge.sync(doc, {})
    bridge.setInput('c1', 1)
    expect(bridge.sim.settle()).toBe(true)
    const output = bridge.partReading('c4')?.pins.find((each) => each.port === 'in')
    expect(output?.signal).toEqual([1])
  })
})
