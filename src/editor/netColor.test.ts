import { describe, expect, it } from 'vitest'
import { addComponent, addWire, connectEnds, emptyDoc } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { colorAt, setNetColor, wireColors } from './netColor.ts'

const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

function chain(): { doc: CircuitDoc; first: string } {
  let doc = emptyDoc()
  const a = addComponent(doc, 'input', { x: 0, y: 0 })
  const b = addComponent(a.doc, 'not', { x: 6, y: 0 })
  const c = addComponent(b.doc, 'output', { x: 12, y: 0 })
  doc = c.doc
  const w1 = addWire(doc, pin(a.id, 'out'), pin(b.id, 'in'))!
  const w2 = addWire(w1.doc, pin(b.id, 'out'), pin(c.id, 'in'))!
  return { doc: w2.doc, first: w1.id }
}

describe('net colors', () => {
  it('colors a whole net and only that net, and takes it away', () => {
    const { doc, first } = chain()
    const start = doc.wires[first].from
    const colored = setNetColor(doc, start, 3)
    expect(colorAt(colored, start)).toBe(3)
    expect(wireColors(colored).get(first)).toBe(3)
    expect(wireColors(colored).size).toBe(1)
    expect(setNetColor(colored, start, 3)).toBe(colored)
    expect(colorAt(setNetColor(colored, start, 0), start)).toBe(0)
    expect(setNetColor(doc, start, 9)).toBe(doc)
  })

  it('stays on both halves of a wire that a new wire branches from', () => {
    const { doc, first } = chain()
    const colored = setNetColor(doc, doc.wires[first].from, 2)
    const lamp = addComponent(colored, 'output', { x: 3, y: 6 })
    const branched = connectEnds(
      lamp.doc,
      { kind: 'wire', wire: first, pos: { x: 3, y: 0 } },
      { kind: 'terminal', terminal: pin(lamp.id, 'in') },
    )
    expect(branched).toBeDefined()
    const colors = Object.values(branched!.wires).map((wire) => wire.color)
    expect(colors.filter((color) => color === 2).length).toBeGreaterThanOrEqual(2)
    expect(colorAt(branched!, pin(lamp.id, 'in'))).toBe(2)
  })
})
