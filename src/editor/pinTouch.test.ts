import { describe, expect, it } from 'vitest'
import { addComponent, addNetLabel, addWire, emptyDoc, moveItems, terminalEnd } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { joinTouching, touchingPins } from './pinTouch.ts'
import { wirePath } from './wireLayout.ts'

const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

/** Where a pin of a part sits. */
const at = (doc: CircuitDoc, component: string, port: string) => terminalEnd(doc, pin(component, port))!.pos

/** NOT c1 at the origin, and a part of `type` with its pin `port` on c1's output. */
function onOutput(type: string, port: string, params?: Record<string, number>): CircuitDoc {
  let doc = addComponent(emptyDoc(), 'not', { x: 0, y: 0 }).doc
  const target = at(doc, 'c1', 'out')
  doc = addComponent(doc, type, { x: 20, y: 20 }, params ? { params } : {}).doc
  const now = at(doc, 'c2', port)
  return moveItems(doc, new Set(['c2']), target.x - now.x, target.y - now.y)
}

describe('touchingPins', () => {
  it('finds an input carried onto an output, and wires them', () => {
    const doc = onOutput('not', 'in')
    expect(touchingPins(doc, new Set(['c2']))).toEqual([
      { moved: pin('c2', 'in'), still: pin('c1', 'out'), at: at(doc, 'c1', 'out') },
    ])
    const joined = joinTouching(doc, new Set(['c2']))
    const wires = Object.values(joined.wires)
    expect(wires).toHaveLength(1)
    expect([wires[0].from, wires[0].to]).toEqual([pin('c2', 'in'), pin('c1', 'out')])
    // A wire of no length is drawn as nothing to speak of, and drawn without trouble.
    const path = wirePath(joined, wires[0])
    expect(path).toBeDefined()
  })

  it('leaves two outputs, other widths and pins already joined alone', () => {
    expect(touchingPins(onOutput('not', 'out'), new Set(['c2']))).toEqual([])
    // A bus input on a wire of one digit.
    expect(touchingPins(onOutput('register', 'd', { width: 4 }), new Set(['c2']))).toEqual([])
    const doc = onOutput('not', 'in')
    const wired = addWire(doc, pin('c1', 'out'), pin('c2', 'in'))!.doc
    expect(touchingPins(wired, new Set(['c2']))).toEqual([])
  })

  it('leaves an input that has a wire already, so no two outputs fight', () => {
    let doc = onOutput('not', 'in')
    doc = addComponent(doc, 'input', { x: -20, y: 10 }).doc
    doc = addWire(doc, pin('c3', 'out'), pin('c2', 'in'))!.doc
    expect(touchingPins(doc, new Set(['c2']))).toEqual([])
  })

  it('joins a net label to any pin it lands on, and only what was carried', () => {
    let doc = addComponent(emptyDoc(), 'not', { x: 0, y: 0 }).doc
    const target = at(doc, 'c1', 'in')
    doc = addNetLabel(doc, { x: 30, y: 30 }, 'bus').doc
    const label = Object.keys(doc.components).find((id) => id !== 'c1')!
    const now = at(doc, label, 'net')
    doc = moveItems(doc, new Set([label]), target.x - now.x, target.y - now.y)
    expect(touchingPins(doc, new Set([label]))).toHaveLength(1)
    // Nothing was carried: nothing joins.
    expect(touchingPins(doc, new Set())).toEqual([])
  })
})
