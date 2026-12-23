import { describe, expect, it } from 'vitest'
import { addComponent, addNetLabel, addText, emptyDoc, setComponentLabel } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { findParts } from './find.ts'
import type { Circuit } from './subcircuit.ts'

/** Names as the interface would give them: the type in capitals, and a Hebrew word for AND. */
const typeWords = (part: { type: string }): string[] => (part.type === 'and' ? ['AND', 'וגם'] : [part.type.toUpperCase()])

function circuit(id: string, name: string, doc: CircuitDoc): Circuit {
  return { id, name, doc }
}

/** Main: an AND at the bottom, a switch named "clock" at the top, a text; Adder: an AND and a net label "sum". */
function project() {
  let main = emptyDoc()
  const and = addComponent(main, 'and', { x: 4, y: 10 })
  main = and.doc
  const input = addComponent(main, 'input', { x: 0, y: 0 })
  main = setComponentLabel(input.doc, input.id, 'Clock in')
  const text = addText(main, { x: 8, y: 0 }, 'The adder lives here')
  main = text.doc
  let adder = emptyDoc()
  const inner = addComponent(adder, 'and', { x: 0, y: 0 })
  adder = inner.doc
  const net = addNetLabel(adder, { x: 0, y: 4 }, 'sum')
  adder = net.doc
  return {
    circuits: { k1: circuit('k1', 'Main', main), k2: circuit('k2', 'Adder', adder) },
    order: ['k1', 'k2'],
    ids: { and: and.id, input: input.id, text: text.id, inner: inner.id, net: net.id },
  }
}

describe('findParts', () => {
  it('finds by type in every circuit, the open one first, each read top to bottom', () => {
    const { circuits, order, ids } = project()
    expect(findParts({ circuits, order, active: 'k2' }, 'and', typeWords)).toEqual([
      { circuit: 'k2', part: ids.inner },
      { circuit: 'k1', part: ids.and },
    ])
    // In the open language too.
    expect(findParts({ circuits, order, active: 'k1' }, 'וגם', typeWords).map((match) => match.part)).toEqual([
      ids.and,
      ids.inner,
    ])
  })

  it('finds by a name, the text of a label and a net label, every word of the query, in any case', () => {
    const { circuits, order, ids } = project()
    const find = (query: string) => findParts({ circuits, order, active: 'k1' }, query, typeWords)
    expect(find('CLOCK')).toEqual([{ circuit: 'k1', part: ids.input }])
    expect(find('in clock')).toEqual([{ circuit: 'k1', part: ids.input }])
    expect(find('adder lives')).toEqual([{ circuit: 'k1', part: ids.text }])
    expect(find('sum')).toEqual([{ circuit: 'k2', part: ids.net }])
    expect(find('clock sum')).toEqual([])
  })

  it('finds nothing for an empty query, and skips a circuit the order names but the project lacks', () => {
    const { circuits, ids } = project()
    expect(findParts({ circuits, order: ['k1', 'k2'], active: 'k1' }, '   ', typeWords)).toEqual([])
    expect(findParts({ circuits, order: ['k9', 'k1'], active: 'k9' }, 'input', typeWords)).toEqual([
      { circuit: 'k1', part: ids.input },
    ])
  })
})
