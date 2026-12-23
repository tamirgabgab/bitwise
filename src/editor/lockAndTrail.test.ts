import { beforeEach, describe, expect, it } from 'vitest'
import { alignItems } from './arrange.ts'
import { SUB_TYPE, addComponent, addFrame, emptyDoc, flipComponents, moveItems, rotateComponents, setLocked } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { describeEdit } from './editNames.ts'
import { frameHandleAt } from './hitTest.ts'
import { autoLayout } from './layout.ts'
import { resetEditor, useEditor } from './store.ts'

/** An AND c1 at (0, 0), locked, and an OR c2 at (10, 4). */
function lockedAnd(): CircuitDoc {
  let doc = addComponent(emptyDoc(), 'and', { x: 0, y: 0 }).doc
  doc = addComponent(doc, 'or', { x: 10, y: 4 }).doc
  return setLocked(doc, ['c1'], true)
}

const nameOf = (part: { type: string }): string => part.type.toUpperCase()

describe('locking a part', () => {
  it('marks the part, and unlocking takes the mark away', () => {
    const doc = lockedAnd()
    expect(doc.components.c1.locked).toBe(true)
    expect(setLocked(doc, ['c1'], true)).toBe(doc)
    expect('locked' in setLocked(doc, ['c1'], false).components.c1).toBe(false)
  })

  it('keeps the part in place when the selection moves, and moves the rest', () => {
    const doc = moveItems(lockedAnd(), ['c1', 'c2'], 3, 2)
    expect(doc.components.c1.pos).toEqual({ x: 0, y: 0 })
    expect(doc.components.c2.pos).toEqual({ x: 13, y: 6 })
    expect(moveItems(lockedAnd(), ['c1'], 3, 2)).toEqual(lockedAnd())
  })

  it('keeps its turn and its side', () => {
    const doc = lockedAnd()
    expect(rotateComponents(doc, ['c1'])).toBe(doc)
    expect(flipComponents(doc, ['c1'])).toBe(doc)
  })

  it('keeps a locked frame where it is with what it holds, and its size', () => {
    let doc = addFrame(emptyDoc(), { x: 0, y: 0 }, { x: 20, y: 12 }, 'Adder').doc
    doc = addComponent(doc, 'and', { x: 8, y: 6 }).doc
    doc = setLocked(doc, ['c1'], true)
    expect(moveItems(doc, ['c1'], 4, 4)).toBe(doc)
    // What lies inside still moves when it is moved itself.
    expect(moveItems(doc, ['c2'], 1, 0).components.c2.pos).toEqual({ x: 9, y: 6 })
    expect(frameHandleAt(doc, new Set(['c1']), { x: 20, y: 12 })).toBeUndefined()
  })

  it('stays put when parts are lined up, and the others line up with it', () => {
    const doc = alignItems(lockedAnd(), ['c1', 'c2'], 'top')
    expect(doc.components.c1.pos).toEqual({ x: 0, y: 0 })
    expect(doc.components.c2.pos.y).toBe(0)
  })

  it('stays put when the whole circuit is laid out', () => {
    const doc = autoLayout(lockedAnd())
    expect(doc.components.c1.pos).toEqual({ x: 0, y: 0 })
  })

  it('names the edit', () => {
    const before = addComponent(emptyDoc(), 'and', { x: 0, y: 0 }).doc
    const after = setLocked(before, ['c1'], true)
    expect(describeEdit(before, after, nameOf)).toBe('Lock AND')
    expect(describeEdit(after, before, nameOf)).toBe('Unlock AND')
  })
})

describe('the store', () => {
  beforeEach(() => resetEditor())

  it('locks the selection as one edit, and counts a move that met a locked part', () => {
    const editor = useEditor.getState()
    editor.addComponent('and', { x: 0, y: 0 })
    const id = Object.keys(useEditor.getState().doc.components)[0]
    useEditor.getState().setSelection([id])
    useEditor.getState().lockSelection(true)
    expect(useEditor.getState().doc.components[id].locked).toBe(true)
    const tried = useEditor.getState().lockedTried
    useEditor.getState().moveSelection(1, 0)
    expect(useEditor.getState().doc.components[id].pos).toEqual({ x: 0, y: 0 })
    expect(useEditor.getState().lockedTried).toBe(tried + 1)
    useEditor.getState().undo()
    expect(useEditor.getState().doc.components[id].locked).toBeUndefined()
  })

  it('selects every part of the same type, and every use of the same circuit', () => {
    const editor = useEditor.getState()
    editor.addComponent('and', { x: 0, y: 0 })
    editor.addComponent('or', { x: 0, y: 8 })
    editor.addComponent('and', { x: 0, y: 16 })
    const parts = Object.values(useEditor.getState().doc.components)
    const ands = parts.filter((part) => part.type === 'and').map((part) => part.id)
    useEditor.getState().selectSameAs(ands[0])
    expect([...useEditor.getState().selection].sort()).toEqual(ands.sort())
  })
})

describe('the way back from a named circuit', () => {
  beforeEach(() => resetEditor())

  it('goes back to the circuit a use was opened from, with its view and the use selected', () => {
    const main = useEditor.getState().active
    const inner = useEditor.getState().addCircuit('Inner')
    useEditor.getState().selectCircuit(main)
    useEditor.getState().addComponent(SUB_TYPE, { x: 0, y: 0 }, inner)
    const use = Object.values(useEditor.getState().doc.components).find((part) => part.sub)!.id
    useEditor.getState().setView({ panX: 40, panY: 20, zoom: 1.5 })
    useEditor.getState().enterCircuit(use)
    expect(useEditor.getState().active).toBe(inner)
    expect(useEditor.getState().trail).toEqual([{ from: main, part: use, to: inner }])

    useEditor.getState().goBack()
    expect(useEditor.getState().active).toBe(main)
    expect([...useEditor.getState().selection]).toEqual([use])
    expect(useEditor.getState().view).toEqual({ panX: 40, panY: 20, zoom: 1.5 })
    expect(useEditor.getState().trail).toEqual([])
  })

  it('forgets the way once another circuit is opened from somewhere else', () => {
    const main = useEditor.getState().active
    const inner = useEditor.getState().addCircuit('Inner')
    const other = useEditor.getState().addCircuit('Other')
    useEditor.getState().selectCircuit(main)
    useEditor.getState().addComponent(SUB_TYPE, { x: 0, y: 0 }, inner)
    const use = Object.values(useEditor.getState().doc.components).find((part) => part.sub)!.id
    useEditor.getState().enterCircuit(use)
    useEditor.getState().selectCircuit(other)
    // Not where the way back leads from: going back does nothing.
    useEditor.getState().goBack()
    expect(useEditor.getState().active).toBe(other)
  })
})
