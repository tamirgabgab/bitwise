import { describe, expect, it } from 'vitest'
import { NET_PIN, addComponent, addNetLabel, addWire, connectEnds, emptyDoc, terminalEnd } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { nodeWidth, nodeWires, pinMarks } from './netMarks.ts'

const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

/** A switch into an AND, and a NOT on its own: c1, c2, c3. */
function threeParts(): CircuitDoc {
  let doc = emptyDoc()
  doc = addComponent(doc, 'input', { x: 0, y: 0 }).doc
  doc = addComponent(doc, 'and', { x: 12, y: 0 }).doc
  doc = addComponent(doc, 'not', { x: 12, y: -8 }).doc
  return addWire(doc, pin('c1', 'out'), pin('c2', 'in0'))!.doc
}

describe('nodeWires', () => {
  it('gives every wire of the node, through a junction, from any of its terminals', () => {
    let doc = threeParts()
    const first = Object.keys(doc.wires)[0]
    doc = connectEnds(
      doc,
      { kind: 'terminal', terminal: pin('c3', 'in') },
      { kind: 'wire', wire: first, pos: { x: 5, y: 0 } },
    )!
    const all = new Set(Object.keys(doc.wires))
    expect(all.size).toBe(3)
    expect(nodeWires(doc, pin('c1', 'out'))).toEqual(all)
    expect(nodeWires(doc, pin('c3', 'in'))).toEqual(all)
    const junction = Object.keys(doc.junctions)[0]
    expect(nodeWires(doc, { kind: 'junction', junction })).toEqual(all)
  })

  it('leaves out the wires of other nodes, and is empty for a pin nothing is wired to', () => {
    let doc = threeParts()
    doc = addWire(doc, pin('c2', 'out'), pin('c3', 'in'))!.doc
    const [first, second] = Object.keys(doc.wires)
    expect(nodeWires(doc, pin('c1', 'out'))).toEqual(new Set([first]))
    expect(nodeWires(doc, pin('c3', 'in'))).toEqual(new Set([second]))
    expect(nodeWires(doc, pin('c3', 'out')).size).toBe(0)
  })

  it('joins net labels of one name, as the circuit does', () => {
    let doc = threeParts()
    const one = addNetLabel(doc, { x: 4, y: 6 }, 'go')
    const two = addNetLabel(one.doc, { x: 8, y: -12 }, 'go')
    doc = addWire(two.doc, pin('c1', 'out'), pin(one.id, NET_PIN))!.doc
    doc = addWire(doc, pin(two.id, NET_PIN), pin('c3', 'in'))!.doc
    expect(nodeWires(doc, pin('c3', 'in')).size).toBe(3)
  })
})

describe('nodeWidth', () => {
  it('is the width of a pin, or of the pins wired to a junction', () => {
    let doc = emptyDoc()
    doc = addComponent(doc, 'input', { x: 0, y: 0 }, { params: { width: 4 } }).doc
    doc = addComponent(doc, 'output', { x: 12, y: 0 }, { params: { width: 4 } }).doc
    doc = addComponent(doc, 'output', { x: 12, y: 8 }, { params: { width: 4 } }).doc
    doc = addWire(doc, pin('c1', 'out'), pin('c2', 'in'))!.doc
    expect(nodeWidth(doc, pin('c1', 'out'))).toBe(4)
    const wire = Object.keys(doc.wires)[0]
    doc = connectEnds(
      doc,
      { kind: 'terminal', terminal: pin('c3', 'in') },
      { kind: 'wire', wire, pos: { x: 6, y: 0 } },
    )!
    const junction = Object.keys(doc.junctions)[0]
    expect(nodeWidth(doc, { kind: 'junction', junction })).toBe(4)
  })

  it('is unknown for a junction no pin of a built-in part reaches', () => {
    expect(nodeWidth(emptyDoc(), { kind: 'junction', junction: 'j1' })).toBeUndefined()
  })
})

describe('pinMarks', () => {
  it('is nothing to tell apart when every pin has the width of the wire', () => {
    expect(pinMarks(threeParts(), 1)).toBeUndefined()
  })

  it('rings the pins of the wire width and dims the others, leaving out where the wire starts', () => {
    let doc = emptyDoc()
    doc = addComponent(doc, 'input', { x: 0, y: 0 }, { params: { width: 4 } }).doc
    doc = addComponent(doc, 'output', { x: 12, y: 0 }, { params: { width: 4 } }).doc
    doc = addComponent(doc, 'not', { x: 12, y: 8 }).doc
    const marks = pinMarks(doc, 4, 'p:c1:out')!
    expect(marks.fit).toEqual([terminalEnd(doc, pin('c2', 'in'))!.pos])
    expect(marks.misfit).toHaveLength(2)
    expect(marks.misfit).toContainEqual(terminalEnd(doc, pin('c3', 'in'))!.pos)
    expect(marks.misfit).toContainEqual(terminalEnd(doc, pin('c3', 'out'))!.pos)
  })
})
