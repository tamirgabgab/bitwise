import { describe, expect, it } from 'vitest'
import { addComponent, addWire, bendWire, connectEnds, emptyDoc } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { tidyCircuit } from './tidy.ts'

const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

/** A switch into a NOT gate, wired. */
function wired(): CircuitDoc {
  let doc = emptyDoc()
  doc = addComponent(doc, 'input', { x: 0, y: 0 }).doc
  doc = addComponent(doc, 'not', { x: 10, y: 4 }).doc
  return addWire(doc, pin('c1', 'out'), pin('c2', 'in'))!.doc
}

describe('cleaning up a drawing', () => {
  it('leaves a clean drawing as it is', () => {
    const doc = wired()
    expect(tidyCircuit(doc)).toEqual({ doc, junctions: 0, wires: 0 })
  })

  it('takes away a doubled wire, a wire onto its own end and a bare junction', () => {
    const doc = wired()
    const [wire] = Object.values(doc.wires)
    const messy: CircuitDoc = {
      ...doc,
      junctions: { j8: { id: 'j8', pos: { x: 5, y: 9 } } },
      wires: {
        ...doc.wires,
        w8: { id: 'w8', from: wire.to, to: wire.from },
        w9: { id: 'w9', from: pin('c2', 'in'), to: pin('c2', 'in') },
      },
    }
    const tidied = tidyCircuit(messy)
    expect(Object.keys(tidied.doc.wires)).toEqual([wire.id])
    expect(tidied).toMatchObject({ junctions: 1, wires: 2 })
  })

  it('takes away a stub that reaches only junctions, and the junctions', () => {
    const doc = wired()
    const stub: CircuitDoc = {
      ...doc,
      junctions: { j8: { id: 'j8', pos: { x: 4, y: 8 } }, j9: { id: 'j9', pos: { x: 6, y: 8 } } },
      wires: {
        ...doc.wires,
        w8: { id: 'w8', from: pin('c1', 'out'), to: { kind: 'junction', junction: 'j8' } },
        w9: { id: 'w9', from: { kind: 'junction', junction: 'j8' }, to: { kind: 'junction', junction: 'j9' } },
      },
    }
    const tidied = tidyCircuit(stub)
    expect(tidied.doc.junctions).toEqual({})
    expect(Object.keys(tidied.doc.wires)).toHaveLength(1)
    expect(tidied).toMatchObject({ junctions: 2, wires: 2 })
  })

  it('takes the bends out of a wire, which joins its ends again', () => {
    const doc = wired()
    const [wire] = Object.values(doc.wires)
    const bent = bendWire(doc, wire.id, [{ x: 5, y: 0 }, { x: 5, y: 4 }], 2, 0)!.doc
    expect(Object.keys(bent.junctions)).toHaveLength(2)
    const tidied = tidyCircuit(bent)
    expect(tidied.doc.junctions).toEqual({})
    const [straight] = Object.values(tidied.doc.wires)
    expect([straight.from, straight.to]).toEqual([pin('c1', 'out'), pin('c2', 'in')])
    expect(tidied).toMatchObject({ junctions: 2, wires: 2 })
  })

  it('keeps a junction where a wire branches', () => {
    const added = addComponent(wired(), 'not', { x: 10, y: 10 })
    const [wire] = Object.values(added.doc.wires)
    const branch = { kind: 'terminal', terminal: pin(added.id, 'in') } as const
    const branched = connectEnds(added.doc, branch, { kind: 'wire', wire: wire.id, pos: { x: 5, y: 0 } })!
    expect(Object.keys(branched.junctions)).toHaveLength(1)
    expect(tidyCircuit(branched).doc).toBe(branched)
  })
})
