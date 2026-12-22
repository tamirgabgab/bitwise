import { beforeEach, describe, expect, it } from 'vitest'
import { SUB_TYPE } from './document.ts'
import { behindLibrary, circuitsUsedBy, cutForLibrary } from './library.ts'
import { resetEditor, useEditor } from './store.ts'
import type { Circuit } from './subcircuit.ts'

beforeEach(() => resetEditor())

/** A project with an inverter (switch, NOT, output) used once in a second circuit; their ids. */
function build(): { inner: string; outer: string } {
  const editor = useEditor.getState()
  const outer = useEditor.getState().active
  const inner = editor.addCircuit('Inverter')
  useEditor.getState().addComponent('input', { x: 0, y: 0 })
  useEditor.getState().addComponent('not', { x: 8, y: 0 })
  useEditor.getState().addComponent('output', { x: 16, y: 0 })
  useEditor.getState().selectCircuit(outer)
  useEditor.getState().addComponent(SUB_TYPE, { x: 0, y: 0 }, inner)
  useEditor.getState().renameCircuit(outer, 'Wrapper')
  return { inner, outer }
}

/** The entry's circuits as a library keeps them, read back as plain circuits. */
const entryCircuits = (list: readonly Circuit[]): Circuit[] => JSON.parse(JSON.stringify(list)) as Circuit[]

describe('the circuit library', () => {
  it('takes along every circuit a circuit uses, those it uses first', () => {
    const { inner, outer } = build()
    expect(circuitsUsedBy(useEditor.getState().circuits, outer)).toEqual([inner, outer])
    const cut = cutForLibrary(useEditor.getState().circuits, outer, 'lab', 1)
    expect(cut.circuits.map((circuit) => circuit.name)).toEqual(['Inverter', 'Wrapper'])
    expect(cut.top).toBe('k2')
    // The part inside names the inverter by its id in the entry.
    const part = Object.values(cut.circuits[1].doc.components).find((each) => each.type === SUB_TYPE)
    expect(part?.sub?.circuit).toBe('k1')
    expect(cut.marks[outer]).toEqual({ entry: 'lab', version: 1, origin: 'k2' })
  })

  it('adds an entry to another project, then brings its copy up to the next version in place', () => {
    const { outer } = build()
    const first = cutForLibrary(useEditor.getState().circuits, outer, 'lab', 1)
    useEditor.getState().markLibrary(first.marks)
    // The same project goes in again after an edit: the ids in the entry stay.
    const again = cutForLibrary(useEditor.getState().circuits, outer, 'lab', 2)
    expect(again.circuits.map((circuit) => circuit.id)).toEqual(['k1', 'k2'])

    resetEditor()
    const home = useEditor.getState().active
    const added = useEditor.getState().takeFromLibrary('lab', 1, entryCircuits(first.circuits), first.top)
    expect(added).toMatchObject({ replaced: false })
    const state = useEditor.getState()
    expect(state.order).toHaveLength(3)
    const wrapper = state.circuits[(added as { circuit: string }).circuit]
    expect(wrapper.name).toBe('Wrapper')
    expect(wrapper.library).toEqual({ entry: 'lab', version: 1, origin: 'k2' })
    const used = Object.values(wrapper.doc.components).find((each) => each.type === SUB_TYPE)!
    expect(state.circuits[used.sub!.circuit].name).toBe('Inverter')
    expect(behindLibrary(state.circuits, 'lab', 2)).toHaveLength(2)

    // The project uses the wrapper too, and keeps that use through the update.
    useEditor.getState().selectCircuit(home)
    useEditor.getState().addComponent(SUB_TYPE, { x: 0, y: 0 }, wrapper.id)
    const updated = useEditor.getState().takeFromLibrary('lab', 2, entryCircuits(again.circuits), again.top)
    expect(updated).toEqual({ circuit: wrapper.id, replaced: true })
    const after = useEditor.getState()
    expect(after.order).toHaveLength(3)
    expect(after.circuits[wrapper.id].library?.version).toBe(2)
    expect(Object.values(after.doc.components).some((each) => each.sub?.circuit === wrapper.id)).toBe(true)
    expect(behindLibrary(after.circuits, 'lab', 2)).toHaveLength(0)
  })
})
