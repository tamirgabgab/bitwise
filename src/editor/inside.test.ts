import { describe, expect, it } from 'vitest'
import { addComponent, addSubcircuit, addWire, emptyDoc } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { readLiveValues } from './liveValues.ts'
import type { ValueSource } from './liveValues.ts'
import { SimBridge } from './simBridge.ts'
import { subRefOf } from './subcircuit.ts'
import type { Circuit } from './subcircuit.ts'

const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

/** Switch c1 into NOT c2 into output c3. */
function inverter(): CircuitDoc {
  let doc = emptyDoc()
  doc = addComponent(doc, 'input', { x: 0, y: 0 }, { label: 'A' }).doc
  doc = addComponent(doc, 'not', { x: 8, y: 0 }).doc
  doc = addComponent(doc, 'output', { x: 16, y: 0 }, { label: 'Y' }).doc
  doc = addWire(doc, pin('c1', 'out'), pin('c2', 'in'))!.doc
  return addWire(doc, pin('c2', 'out'), pin('c3', 'in'))!.doc
}

/** The same view `valuesInside` gives, for one bridge. */
function inside(bridge: SimBridge, prefix: string): ValueSource {
  return {
    sim: bridge.sim,
    probeTerminal: (key) => bridge.probeTerminal(prefix + key),
    mixedAt: (key) => bridge.mixedAt(prefix + key),
    simComponent: (key) => bridge.simComponent(prefix + key),
    screenOf: (key) => bridge.screenOf(prefix + key),
  }
}

describe('looking inside one use of a named circuit', () => {
  it('reads the values of that use, not those of another', () => {
    const inner: Circuit = { id: 'k2', name: 'Inverter', doc: inverter() }
    const ref = subRefOf(inner)
    let doc = emptyDoc()
    doc = addSubcircuit(doc, ref, { x: 0, y: 0 }).doc // c1
    doc = addSubcircuit(doc, ref, { x: 0, y: 10 }).doc // c2
    doc = addComponent(doc, 'input', { x: -12, y: 0 }).doc // c3
    doc = addComponent(doc, 'input', { x: -12, y: 10 }).doc // c4
    doc = addWire(doc, pin('c3', 'out'), pin('c1', ref.inputs[0].port))!.doc
    doc = addWire(doc, pin('c4', 'out'), pin('c2', ref.inputs[0].port))!.doc
    const bridge = new SimBridge()
    bridge.sync(doc, { k2: inner })
    bridge.setInput('c3', 0)
    bridge.setInput('c4', 1)
    bridge.sim.settle()

    const first = readLiveValues(inner.doc, inside(bridge, 'c1/'))
    const second = readLiveValues(inner.doc, inside(bridge, 'c2/'))
    expect(first.face('c1')).toBe(0)
    expect(first.face('c3')).toBe(1)
    expect(second.face('c1')).toBe(1)
    expect(second.face('c3')).toBe(0)
    expect(first.at(pin('c2', 'out')).digit).toBe(1)
    expect(second.at(pin('c2', 'out')).digit).toBe(0)
  })
})
