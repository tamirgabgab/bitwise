import { beforeEach, describe, expect, it } from 'vitest'
import { SUB_TYPE, useEditor } from '../editor/index.ts'
import { resetEditor } from '../editor/store.ts'
import { pasteFromSystem, selectionText } from './systemClipboard.ts'

/** A project whose open circuit holds a use of a named circuit "Half" (with a switch and an output) and an AND. */
function projectWithUse(): { use: string; and: string } {
  const editor = useEditor.getState()
  const main = editor.active
  const half = editor.addCircuit('Half')
  useEditor.getState().addComponent('input', { x: 0, y: 0 })
  useEditor.getState().addComponent('output', { x: 10, y: 0 })
  useEditor.getState().selectCircuit(main)
  useEditor.getState().addComponent(SUB_TYPE, { x: 0, y: 0 }, half)
  useEditor.getState().addComponent('and', { x: 0, y: 10 })
  const parts = Object.values(useEditor.getState().doc.components)
  return { use: parts.find((part) => part.sub)!.id, and: parts.find((part) => part.type === 'and')!.id }
}

const partsOf = () => Object.values(useEditor.getState().doc.components)

describe('copying between tabs and projects', () => {
  beforeEach(() => resetEditor())

  it('pastes parts copied in another project, and brings the named circuits they use', () => {
    const { use, and } = projectWithUse()
    useEditor.getState().setSelection([use, and])
    const text = selectionText()!
    expect(text).toContain('"Half"')

    // Another project, in another tab.
    resetEditor()
    expect(pasteFromSystem(text)).toBe(true)
    const state = useEditor.getState()
    const half = state.order.find((id) => state.circuits[id].name === 'Half')!
    expect(half).toBeDefined()
    expect(partsOf().map((part) => part.type).sort()).toEqual(['and', SUB_TYPE].sort())
    expect(partsOf().find((part) => part.sub)!.sub!.circuit).toBe(half)
    expect(state.selection.size).toBe(2)
  })

  it('uses the circuit this project has already, by name and pins, and pastes again where it pasted', () => {
    const { use } = projectWithUse()
    useEditor.getState().setSelection([use])
    const text = selectionText()!
    // The same project in another tab: "Half" is there already.
    const circuits = useEditor.getState().order.length
    expect(pasteFromSystem(text)).toBe(true)
    expect(useEditor.getState().order).toHaveLength(circuits)
    // The same text again is the tab's own clipboard now, so the copies stagger.
    expect(pasteFromSystem(text)).toBe(false)
  })

  it('leaves text that is not parts to the tab, and text it wrote itself', () => {
    expect(pasteFromSystem('hello')).toBe(false)
    expect(pasteFromSystem('{"not": "a project"}')).toBe(false)
  })
})
