import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_COORD, NET_TYPE, SUB_TYPE, TEXT_TYPE, terminalEnd, turnComponents } from './document.ts'
import type { Terminal, WireEnd } from './document.ts'
import { toProjectData } from './project.ts'
import type { ProjectData } from './project.ts'
import { DEFAULT_SETTINGS, resetEditor, useEditor } from './store.ts'
import { describeEdit } from './editNames.ts'
import { verilogCircuits } from './verilogImport.ts'
import { MIN_ZOOM } from './view.ts'

const editor = () => useEditor.getState()
const at = (component: string, port: string): WireEnd => {
  const terminal: Terminal = { kind: 'pin', component, port }
  return { kind: 'terminal', terminal }
}

/** Input c1 wired to NOT gate c2 by wire w3. */
function inverter(): void {
  editor().addComponent('input', { x: 0, y: 0 })
  editor().addComponent('not', { x: 10, y: 0 })
  editor().connect(at('c1', 'out'), at('c2', 'in'))
}

beforeEach(() => resetEditor())

describe('adding and wiring', () => {
  it('selects a newly added part', () => {
    editor().addComponent('and', { x: 2, y: 2 })
    expect([...editor().selection]).toEqual(['c1'])
    editor().addComponent('or', { x: 9, y: 2 })
    expect([...editor().selection]).toEqual(['c2'])
  })

  it('nudges a part that would land exactly on another', () => {
    editor().addComponent('and', { x: 2, y: 2 })
    editor().addComponent('and', { x: 2, y: 2 })
    editor().addComponent('and', { x: 2, y: 2 })
    const positions = Object.values(editor().doc.components).map((component) => component.pos)
    expect(positions).toEqual([
      { x: 2, y: 2 },
      { x: 3, y: 3 },
      { x: 4, y: 4 },
    ])
  })

  it('reports whether a wire could be made, and records only real ones', () => {
    inverter()
    const steps = editor().past.length
    expect(editor().connect(at('c1', 'out'), at('c2', 'in'))).toBe(false)
    expect(editor().connect(at('c1', 'out'), at('c1', 'out'))).toBe(false)
    expect(editor().past.length).toBe(steps)
    expect(Object.keys(editor().doc.wires)).toEqual(['w3'])
  })
})

describe('undo and redo', () => {
  it('steps back and forth through every edit', () => {
    inverter()
    const full = editor().doc
    editor().undo()
    expect(editor().doc.wires).toEqual({})
    editor().undo()
    expect(Object.keys(editor().doc.components)).toEqual(['c1'])
    editor().redo()
    editor().redo()
    expect(editor().doc).toBe(full)
    editor().redo()
    expect(editor().doc).toBe(full)
  })

  it('jumps straight to any step and back', () => {
    inverter()
    const full = editor().doc
    const [empty, one] = editor().past
    editor().jumpHistory(0)
    expect(editor().doc).toBe(empty)
    expect(editor().past).toEqual([])
    expect(editor().future).toHaveLength(3)
    editor().jumpHistory(3)
    expect(editor().doc).toBe(full)
    editor().jumpHistory(1)
    expect(editor().doc).toBe(one)
    // A jump is undo: the steps after it wait for redo.
    editor().redo()
    editor().redo()
    expect(editor().doc).toBe(full)
    editor().jumpHistory(9)
    expect(editor().doc).toBe(full)
  })

  it('forgets the redo steps after a new edit', () => {
    inverter()
    editor().undo()
    editor().addComponent('or', { x: 20, y: 0 })
    expect(editor().future).toEqual([])
    editor().redo()
    expect(editor().doc.wires).toEqual({})
  })

  it('drops selected items that an undo removed', () => {
    inverter()
    editor().setSelection(['c1', 'c2', 'w3'])
    editor().undo()
    expect([...editor().selection].sort()).toEqual(['c1', 'c2'])
    editor().undo()
    expect([...editor().selection]).toEqual(['c1'])
  })

  it('does nothing when there is nothing to undo', () => {
    const before = editor().doc
    editor().undo()
    expect(editor().doc).toBe(before)
  })

  it('does not record an edit that changes nothing', () => {
    inverter()
    const steps = editor().past.length
    editor().setSelection([])
    editor().deleteSelection()
    editor().rotateSelection()
    editor().moveSelection(3, 3)
    editor().setSelection(['c1'])
    editor().moveSelection(0, 0)
    expect(editor().past.length).toBe(steps)
  })
})

describe('selection edits', () => {
  it('moves, rotates and deletes what is selected', () => {
    inverter()
    editor().setSelection(['c2'])
    editor().moveSelection(1, 2)
    editor().rotateSelection()
    expect(editor().doc.components.c2).toMatchObject({ pos: { x: 11, y: 2 }, rotation: 1 })

    editor().deleteSelection()
    expect(Object.keys(editor().doc.components)).toEqual(['c1'])
    expect(editor().doc.wires).toEqual({})
    expect(editor().selection.size).toBe(0)

    editor().undo()
    expect(Object.keys(editor().doc.wires)).toEqual(['w3'])
  })

  it('ignores ids that are not in the drawing', () => {
    inverter()
    editor().setSelection(['c1', 'ghost'])
    expect([...editor().selection]).toEqual(['c1'])
  })

  it('toggles one item at a time', () => {
    inverter()
    editor().setSelection(['c1'])
    editor().toggleSelected('c2')
    expect([...editor().selection].sort()).toEqual(['c1', 'c2'])
    editor().toggleSelected('c1')
    expect([...editor().selection]).toEqual(['c2'])
  })

  it('selects everything', () => {
    inverter()
    editor().selectAll()
    expect([...editor().selection].sort()).toEqual(['c1', 'c2', 'w3'])
  })
})

describe('a part on the end of a wire let go on nothing', () => {
  const pin = (component: string, port: string) => ({ kind: 'pin' as const, component, port })
  const where = (component: string, port: string) => terminalEnd(editor().doc, pin(component, port))?.pos

  it('puts the input that fits an output on the spot, wired, as one step of undo', () => {
    editor().addComponent('input', { x: 0, y: 0 })
    const steps = editor().past.length
    editor().addWired('and', { x: 12, y: 3 }, pin('c1', 'out'))
    expect(where('c2', 'in0')).toEqual({ x: 12, y: 3 })
    expect(Object.values(editor().doc.wires)).toHaveLength(1)
    expect([...editor().selection]).toEqual(['c2'])
    expect(editor().past).toHaveLength(steps + 1)
    editor().undo()
    expect(Object.keys(editor().doc.components)).toEqual(['c1'])
  })

  it('gives an input the output of the new part, and a net label its one pin', () => {
    editor().addComponent('not', { x: 10, y: 0 })
    editor().addWired('input', { x: 2, y: 0 }, pin('c1', 'in'))
    expect(where('c2', 'out')).toEqual({ x: 2, y: 0 })
    expect(editor().doc.components.c2.label).toBe('A')
    editor().addWired(NET_TYPE, { x: 18, y: 0 }, pin('c1', 'out'))
    expect(Object.values(editor().doc.wires)).toHaveLength(2)
  })

  it('adds a part with no pin that fits, or with no pins, without a wire', () => {
    editor().addComponent('input', { x: 0, y: 0 })
    editor().addWired('input', { x: 8, y: 0 }, pin('c1', 'out'))
    editor().addWired(TEXT_TYPE, { x: 8, y: 8 }, pin('c1', 'out'))
    expect(Object.keys(editor().doc.components)).toHaveLength(3)
    expect(Object.values(editor().doc.wires)).toHaveLength(0)
  })
})

describe('clipboard', () => {
  it('pastes with its top left corner on a point of the canvas', () => {
    inverter()
    editor().selectAll()
    editor().copy()
    editor().paste({ x: 30, y: 20 })
    const { doc } = editor()
    expect(doc.components.c4.pos).toEqual({ x: 30, y: 20 })
    expect(doc.components.c5.pos).toEqual({ x: 40, y: 20 })
  })

  it('pastes a copy next to the original, wires included, and selects it', () => {
    inverter()
    editor().selectAll()
    editor().copy()
    editor().paste()
    const { doc, selection } = editor()
    expect([...selection].sort()).toEqual(['c4', 'c5'])
    expect(doc.components.c4.pos).toEqual({ x: 2, y: 2 })
    expect(doc.components.c5.pos).toEqual({ x: 12, y: 2 })
    expect(Object.keys(doc.wires)).toHaveLength(2)
  })

  it('staggers repeated pastes so they do not pile up', () => {
    inverter()
    editor().setSelection(['c1'])
    editor().copy()
    editor().paste()
    editor().paste()
    const positions = Object.values(editor().doc.components)
      .filter((component) => component.type === 'input')
      .map((component) => component.pos)
    expect(positions).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 2 },
      { x: 4, y: 4 },
    ])
  })

  it('cuts: the selection goes to the clipboard and out of the drawing', () => {
    inverter()
    editor().setSelection(['c2'])
    editor().cut()
    expect(Object.keys(editor().doc.components)).toEqual(['c1'])
    editor().paste()
    expect(Object.values(editor().doc.components).map((component) => component.type)).toEqual([
      'input',
      'not',
    ])
  })

  it('keeps the clipboard when nothing copyable is selected', () => {
    inverter()
    editor().setSelection(['c1'])
    editor().copy()
    const clipboard = editor().clipboard
    editor().setSelection(['w3'])
    editor().copy()
    expect(editor().clipboard).toBe(clipboard)
  })
})

describe('view', () => {
  it('zooms around a screen point and stays within limits', () => {
    editor().setView({ panX: 100, panY: 100, zoom: 1 })
    editor().zoomAt(2, 100, 100)
    expect(editor().view).toEqual({ panX: 100, panY: 100, zoom: 2 })
    editor().zoomAt(1000, 0, 0)
    expect(editor().view.zoom).toBe(4)
    editor().zoomAt(0.000001, 0, 0)
    expect(editor().view.zoom).toBe(MIN_ZOOM)
  })
})

describe('part parameters', () => {
  it('changes a parameter as one undoable edit', () => {
    editor().addComponent('and', { x: 0, y: 0 })
    editor().setParams('c1', { inputs: 4 })
    expect(editor().doc.components.c1.params.inputs).toBe(4)
    editor().undo()
    expect(editor().doc.components.c1.params.inputs).toBe(2)
  })

  it('records nothing when the value is the same', () => {
    editor().addComponent('and', { x: 0, y: 0 })
    const past = editor().past.length
    editor().setParams('c1', { inputs: 2 })
    expect(editor().past).toHaveLength(past)
  })
})

describe('project settings', () => {
  it('starts as a binary project with the classic kit and colors', () => {
    expect(editor().settings).toEqual(DEFAULT_SETTINGS)
    expect(editor().settings.radix).toBe(2)
    expect(editor().settings.preset).toBe('classic')
    expect(editor().settings.classicColors).toBe(true)
    expect(editor().settings.showDigits).toBe(false)
  })

  it('moves off the classic kit and turns digits on above radix 2', () => {
    editor().setRadix(3)
    expect(editor().settings.radix).toBe(3)
    expect(editor().settings.preset).toBe('nand')
    expect(editor().settings.showDigits).toBe(true)
  })

  it('keeps a kit that still fits the new radix', () => {
    editor().setRadix(3)
    editor().setPreset('kleene')
    editor().setRadix(4)
    expect(editor().settings.preset).toBe('kleene')
    editor().setRadix(2)
    expect(editor().settings.preset).toBe('kleene')
    expect(editor().settings.showDigits).toBe(false)
  })

  it('drops field arithmetic when the radix stops being prime', () => {
    editor().setRadix(5)
    editor().setPreset('field')
    expect(editor().settings.preset).toBe('field')
    editor().setRadix(6)
    expect(editor().settings.preset).toBe('nand')
  })

  it('refuses a kit that does not fit the radix, and unknown kits', () => {
    editor().setRadix(4)
    editor().setPreset('field')
    editor().setPreset('classic')
    editor().setPreset('nope')
    expect(editor().settings.preset).toBe('nand')
  })

  it('refuses a radix outside 2 to 16', () => {
    editor().setRadix(1)
    editor().setRadix(17)
    editor().setRadix(2.5)
    expect(editor().settings.radix).toBe(2)
  })

  it('leaves the digits setting alone once the user chose it', () => {
    editor().setRadix(3)
    editor().updateSettings({ showDigits: false })
    editor().setRadix(4)
    expect(editor().settings.showDigits).toBe(false)
  })

  it('edits one palette color and restores the defaults', () => {
    editor().setPaletteColor(2, '#123456')
    expect(editor().settings.palette[2]).toBe('#123456')
    expect(editor().settings.palette[1]).toBe(DEFAULT_SETTINGS.palette[1])
    editor().setPaletteColor(99, '#000000')
    expect(editor().settings.palette).toHaveLength(10)
    editor().resetPalette()
    expect(editor().settings.palette).toEqual(DEFAULT_SETTINGS.palette)
  })

  it('does not put settings in the undo history', () => {
    editor().addComponent('and', { x: 0, y: 0 })
    editor().setRadix(3)
    editor().undo()
    expect(editor().settings.radix).toBe(3)
    expect(editor().doc.components.c1).toBeUndefined()
  })
})

describe('labels', () => {
  it('names a part as one step of undo', () => {
    editor().addComponent('input', { x: 0, y: 0 })
    editor().setLabel('c1', 'Carry')
    expect(editor().doc.components.c1.label).toBe('Carry')
    editor().undo()
    expect(editor().doc.components.c1.label).toBe('A')
  })

  it('names a new switch A, B, C and a new output X, Y, Z, past any name taken', () => {
    editor().addComponent('input', { x: 0, y: 0 })
    editor().addComponent('input', { x: 0, y: 4 })
    editor().setLabel('c2', 'c')
    editor().addComponent('input', { x: 0, y: 8 })
    editor().addComponent('output', { x: 10, y: 0 })
    editor().addComponent('and', { x: 5, y: 0 })
    const labels = Object.values(editor().doc.components).map((part) => part.label)
    expect(labels).toEqual(['A', 'c', 'B', 'X', undefined])
  })

  it('does not record a name that did not change', () => {
    editor().addComponent('input', { x: 0, y: 0 })
    editor().setLabel('c1', 'A')
    const steps = editor().past.length
    editor().setLabel('c1', ' A ')
    expect(editor().past).toHaveLength(steps)
  })
})

describe('circuits of a project', () => {
  /** Makes the open circuit an inverter: switch c1 "A", NOT c2, output c3 "Y". */
  function drawInverter(): void {
    editor().addComponent('input', { x: 0, y: 0 })
    editor().addComponent('not', { x: 8, y: 0 })
    editor().addComponent('output', { x: 16, y: 0 })
    editor().connect(at('c1', 'out'), at('c2', 'in'))
    editor().connect(at('c2', 'out'), at('c3', 'in'))
    editor().setLabel('c1', 'A')
    editor().setLabel('c3', 'Y')
  }

  /** k1 "Main" holds one part, c1, that stands for the inverter k2. */
  function mainUsingInverter(): void {
    editor().addCircuit('Inverter')
    drawInverter()
    editor().selectCircuit('k1')
    editor().addComponent(SUB_TYPE, { x: 0, y: 0 }, 'k2')
  }

  it('duplicates a circuit right after it, with its steps and tests, and opens the copy', () => {
    mainUsingInverter()
    editor().addCircuit('Last')
    editor().selectCircuit('k2')
    editor().setTests('a b\n0 1')
    useEditor.setState({
      circuits: { ...editor().circuits, k2: { ...editor().circuits.k2, challenge: 'not' } },
    })
    expect(editor().duplicateCircuit('k2')).toEqual({ circuit: 'k4' })
    expect(editor().order).toEqual(['k1', 'k2', 'k4', 'k3'])
    expect(editor().active).toBe('k4')
    const copy = editor().circuits.k4
    expect(copy.name).toBe('Inverter copy')
    expect(copy.tests).toBe('a b\n0 1')
    expect(copy.challenge).toBeUndefined()
    expect(copy.doc).toBe(editor().circuits.k2.doc)
    // A second copy takes a free name.
    editor().duplicateCircuit('k2')
    expect(editor().circuits.k5.name).toBe('Inverter copy 2')
    expect(editor().duplicateCircuit('nope')).toHaveProperty('problem')
  })

  it('moves a tab to another place of the order, within its ends', () => {
    editor().addCircuit('B')
    editor().addCircuit('C')
    editor().moveCircuit('k1', 2)
    expect(editor().order).toEqual(['k2', 'k3', 'k1'])
    editor().moveCircuit('k3', -5)
    expect(editor().order).toEqual(['k3', 'k2', 'k1'])
    editor().moveCircuit('k9', 0)
    expect(editor().order).toEqual(['k3', 'k2', 'k1'])
  })

  it('starts with one circuit, which is open', () => {
    expect(editor().order).toEqual(['k1'])
    expect(editor().active).toBe('k1')
    expect(editor().circuits.k1.name).toBe('Main')
    expect(editor().circuits.k1.doc).toBe(editor().doc)
  })

  it('adds a circuit, names it and opens it', () => {
    const id = editor().addCircuit('  Half   adder ')
    expect(id).toBe('k2')
    expect(editor().order).toEqual(['k1', 'k2'])
    expect(editor().active).toBe('k2')
    expect(editor().circuits.k2.name).toBe('Half adder')
    expect(editor().doc.components).toEqual({})
  })

  it('finds a free name for a circuit that is given none', () => {
    editor().addCircuit()
    editor().addCircuit()
    expect(editor().order.map((id) => editor().circuits[id].name)).toEqual([
      'Main',
      'Circuit 2',
      'Circuit 3',
    ])
    editor().removeCircuit('k2')
    editor().addCircuit()
    expect(new Set(Object.values(editor().circuits).map((circuit) => circuit.name)).size).toBe(3)
  })

  it('keeps the open drawing and its circuit the same object through edits', () => {
    editor().addComponent('and', { x: 0, y: 0 })
    expect(editor().circuits.k1.doc).toBe(editor().doc)
    editor().undo()
    expect(editor().circuits.k1.doc).toBe(editor().doc)
    editor().redo()
    expect(editor().circuits.k1.doc).toBe(editor().doc)
  })

  it('gives every circuit its own undo history, view and selection', () => {
    editor().addComponent('and', { x: 0, y: 0 })
    editor().setView({ panX: 10, panY: 20, zoom: 2 })
    editor().addCircuit('Other')
    expect(editor().past).toEqual([])
    expect(editor().selection.size).toBe(0)
    editor().addComponent('or', { x: 0, y: 0 })
    editor().addComponent('or', { x: 4, y: 4 })
    editor().setView({ panX: 0, panY: 0, zoom: 1 })

    editor().selectCircuit('k1')
    expect(editor().past).toHaveLength(1)
    expect(editor().view).toEqual({ panX: 10, panY: 20, zoom: 2 })
    expect([...editor().selection]).toEqual(['c1'])
    editor().undo()
    expect(editor().doc.components).toEqual({})

    editor().selectCircuit('k2')
    expect(editor().past).toHaveLength(2)
    expect(Object.keys(editor().doc.components)).toEqual(['c1', 'c2'])
    expect(editor().view).toEqual({ panX: 0, panY: 0, zoom: 1 })
  })

  it('ignores opening a circuit that is open or does not exist', () => {
    const before = useEditor.getState()
    editor().selectCircuit('k1')
    editor().selectCircuit('k9')
    expect(useEditor.getState()).toBe(before)
  })

  it('uses a circuit as a part of another, with its pins', () => {
    mainUsingInverter()
    const part = editor().doc.components.c1
    expect(part.type).toBe(SUB_TYPE)
    expect(part.sub).toEqual({
      circuit: 'k2',
      name: 'Inverter',
      inputs: [{ port: 'c1', label: 'A' }],
      outputs: [{ port: 'c3', label: 'Y' }],
    })
    expect([...editor().selection]).toEqual(['c1'])
  })

  it('does not let a circuit end up inside itself', () => {
    mainUsingInverter()
    editor().addComponent(SUB_TYPE, { x: 0, y: 10 }, 'k1')
    editor().addComponent(SUB_TYPE, { x: 0, y: 10 }, 'k9')
    editor().addComponent(SUB_TYPE, { x: 0, y: 10 })
    expect(Object.keys(editor().doc.components)).toEqual(['c1'])
    editor().selectCircuit('k2')
    const before = editor().doc
    editor().addComponent(SUB_TYPE, { x: 0, y: 10 }, 'k1')
    expect(editor().doc).toBe(before)
  })

  it('updates every use when the circuit changes', () => {
    mainUsingInverter()
    editor().selectCircuit('k2')
    editor().setLabel('c1', 'In')
    editor().addComponent('output', { x: 16, y: 6 })
    expect(editor().circuits.k1.doc.components.c1.sub).toMatchObject({
      inputs: [{ port: 'c1', label: 'In' }],
      outputs: [
        { port: 'c3', label: 'Y' },
        { port: 'c6', label: 'X' },
      ],
    })
    editor().selectCircuit('k1')
    expect(editor().doc.components.c1.sub?.outputs).toHaveLength(2)
  })

  it('disconnects the wires on a pin that is deleted from the circuit', () => {
    mainUsingInverter()
    editor().addComponent('input', { x: -12, y: 0 })
    editor().addComponent('output', { x: 12, y: 0 })
    editor().connect(at('c2', 'out'), at('c1', 'c1'))
    editor().connect(at('c1', 'c3'), at('c3', 'in'))
    expect(Object.keys(editor().doc.wires)).toHaveLength(2)

    editor().selectCircuit('k2')
    editor().setSelection(['c3'])
    editor().deleteSelection()
    editor().selectCircuit('k1')
    expect(editor().doc.components.c1.sub?.outputs).toEqual([])
    expect(Object.values(editor().doc.wires).map((wire) => wire.to)).toEqual([
      { kind: 'pin', component: 'c1', port: 'c1' },
    ])
  })

  it('brings an old drawing up to date when undo returns to it', () => {
    mainUsingInverter()
    editor().addComponent('and', { x: 0, y: 12 })
    editor().renameCircuit('k2', 'NOT')
    editor().undo()
    expect(editor().doc.components.c1.sub?.name).toBe('NOT')
    expect(editor().circuits.k1.doc).toBe(editor().doc)
  })

  it('renames a circuit everywhere, and ignores a blank name', () => {
    mainUsingInverter()
    editor().renameCircuit('k2', '  NOT gate ')
    expect(editor().circuits.k2.name).toBe('NOT gate')
    expect(editor().doc.components.c1.sub?.name).toBe('NOT gate')
    const steps = editor().past.length
    editor().renameCircuit('k2', '   ')
    editor().renameCircuit('k9', 'Nothing')
    expect(editor().circuits.k2.name).toBe('NOT gate')
    // A name is not part of a drawing, so not part of undo either.
    expect(editor().past).toHaveLength(steps)
  })

  it('deletes a circuit together with the parts that stood for it', () => {
    mainUsingInverter()
    editor().addComponent('input', { x: -12, y: 0 })
    editor().connect(at('c2', 'out'), at('c1', 'c1'))
    editor().setSelection(['c1'])
    editor().removeCircuit('k2')
    expect(editor().order).toEqual(['k1'])
    expect(editor().circuits.k2).toBeUndefined()
    expect(Object.keys(editor().doc.components)).toEqual(['c2'])
    expect(editor().doc.wires).toEqual({})
    expect([...editor().selection]).toEqual([])
  })

  it('opens the neighbour when the open circuit is deleted', () => {
    editor().addCircuit('Second')
    editor().addCircuit('Third')
    editor().selectCircuit('k2')
    editor().removeCircuit('k2')
    expect(editor().active).toBe('k3')
    editor().removeCircuit('k3')
    expect(editor().active).toBe('k1')
    expect(editor().doc).toBe(editor().circuits.k1.doc)
  })

  it('never deletes the last circuit', () => {
    editor().removeCircuit('k1')
    expect(editor().order).toEqual(['k1'])
  })

  it('does not paste a part where it would hold its own circuit', () => {
    mainUsingInverter()
    editor().addComponent('and', { x: 0, y: 12 })
    editor().selectAll()
    editor().copy()
    editor().selectCircuit('k2')
    const before = Object.keys(editor().doc.components).length
    editor().paste()
    const pasted = Object.values(editor().doc.components).slice(before)
    expect(pasted.map((component) => component.type)).toEqual(['and'])
  })
})

describe('whole projects', () => {
  it('writes a project out and reads it back the same', () => {
    editor().addCircuit('Inverter')
    editor().addComponent('input', { x: 0, y: 0 })
    editor().addComponent('output', { x: 8, y: 0 })
    editor().connect(at('c1', 'out'), at('c2', 'in'))
    editor().setLabel('c1', 'A')
    editor().selectCircuit('k1')
    editor().addComponent(SUB_TYPE, { x: 0, y: 0 }, 'k2')
    editor().setRadix(3)
    const { circuits, order, settings } = editor()
    const data = toProjectData(editor())

    editor().newProject()
    editor().loadProject(data)
    expect(editor().order).toEqual(order)
    expect(editor().active).toBe('k1')
    expect(editor().settings).toEqual(settings)
    expect(editor().circuits).toEqual(circuits)
    expect(editor().doc).toBe(editor().circuits.k1.doc)
  })

  it('starts a loaded project with a clean slate', () => {
    editor().addComponent('and', { x: 0, y: 0 })
    editor().copy()
    const epoch = editor().epoch
    editor().loadProject(toProjectData(editor()))
    expect(editor().past).toEqual([])
    expect(editor().clipboard).toBeNull()
    expect(editor().selection.size).toBe(0)
    expect(editor().epoch).toBe(epoch + 1)
  })

  it('goes on numbering circuits after the ones that were loaded', () => {
    editor().addCircuit('Second')
    editor().addCircuit('Third')
    editor().removeCircuit('k2')
    editor().loadProject(toProjectData(editor()))
    expect(editor().addCircuit()).toBe('k4')
  })

  it('starts over with one empty circuit', () => {
    editor().addCircuit('Second')
    editor().addComponent('and', { x: 0, y: 0 })
    editor().setRadix(5)
    const epoch = editor().epoch
    editor().newProject()
    expect(editor().order).toEqual(['k1'])
    expect(editor().doc.components).toEqual({})
    expect(editor().settings).toEqual(DEFAULT_SETTINGS)
    expect(editor().epoch).toBe(epoch + 1)
  })

  it('hands the switch values of a loaded project on, by circuit', () => {
    editor().addComponent('input', { x: 0, y: 0 })
    const data = toProjectData(editor(), { inputs: { k1: { c1: 1 } } })
    editor().loadProject(data)
    expect(editor().restoredInputs).toEqual({ k1: { c1: 1 } })
  })
})

describe('framing a circuit', () => {
  /** A project file with a wide drawing and no word on where to look. */
  function wideProject(): ProjectData {
    editor().addComponent('input', { x: 0, y: 0 })
    editor().addComponent('output', { x: 200, y: 80 })
    return toProjectData(editor())
  }

  it('fits a loaded circuit that has no view of its own, once', () => {
    editor().loadProject(wideProject())
    expect(editor().unframed.has('k1')).toBe(true)
    editor().frame(800, 600)
    const fitted = editor().view
    expect(fitted.zoom).toBeLessThan(1)
    expect(editor().unframed.has('k1')).toBe(false)

    editor().setView({ panX: 5, panY: 5, zoom: 1 })
    editor().frame(800, 600)
    expect(editor().view).toEqual({ panX: 5, panY: 5, zoom: 1 })
  })

  it('leaves a circuit alone that came with a view', () => {
    const data = wideProject()
    const view = { panX: 30, panY: 40, zoom: 0.5 }
    editor().loadProject({ ...data, circuits: [{ ...data.circuits[0], view }] })
    editor().frame(800, 600)
    expect(editor().view).toEqual(view)
  })

  it('leaves the view of work in progress alone', () => {
    editor().addComponent('input', { x: 300, y: 300 })
    const before = editor().view
    editor().frame(800, 600)
    expect(editor().view).toBe(before)
  })
})

describe('tidying and regrouping a selection', () => {
  it('duplicates the selection and selects the copy, as one step of undo', () => {
    inverter()
    editor().setSelection(['c1', 'c2'])
    editor().duplicateSelection(0, 10)
    expect(Object.keys(editor().doc.components)).toHaveLength(4)
    expect(Object.keys(editor().doc.wires)).toHaveLength(2)
    expect([...editor().selection]).toEqual(['c4', 'c5'])
    editor().undo()
    expect(Object.keys(editor().doc.components)).toHaveLength(2)
  })

  it('does not duplicate onto the same spot', () => {
    inverter()
    editor().setSelection(['c1'])
    editor().duplicateSelection(0, 0)
    expect(Object.keys(editor().doc.components)).toHaveLength(2)
  })

  it('lines up and spaces the selected parts', () => {
    editor().addComponent('not', { x: 0, y: 0 })
    editor().addComponent('not', { x: 5, y: 9 })
    editor().addComponent('not', { x: 3, y: 30 })
    editor().setSelection(['c1', 'c2', 'c3'])
    editor().alignSelection('left')
    expect(Object.values(editor().doc.components).map((part) => part.pos.x)).toEqual([0, 0, 0])
    editor().distributeSelection('y')
    expect(Object.values(editor().doc.components).map((part) => part.pos.y)).toEqual([0, 15, 30])
  })

  it('adds a text label and changes its writing', () => {
    editor().addComponent('text', { x: 0, y: 0 })
    expect(editor().doc.components.c1).toMatchObject({ type: 'text', text: 'Text' })
    editor().setText('c1', 'Carry chain')
    expect(editor().doc.components.c1.text).toBe('Carry chain')
    editor().undo()
    expect(editor().doc.components.c1.text).toBe('Text')
  })

  it('turns the selection into a circuit of its own', () => {
    inverter()
    editor().addComponent('output', { x: 20, y: 0 })
    editor().connect(at('c2', 'out'), at('c4', 'in'))
    editor().setSelection(['c2'])
    const id = editor().selectionToCircuit()!
    expect(editor().order).toEqual(['k1', id])
    expect(editor().active).toBe('k1')
    expect(editor().circuits[id].name).toBe('Circuit 2')
    const parts = Object.values(editor().doc.components)
    expect(parts.map((part) => part.type).sort()).toEqual(['circuit', 'input', 'output'])
    const chip = parts.find((part) => part.type === SUB_TYPE)!
    expect([...editor().selection]).toEqual([chip.id])
    expect(chip.sub).toMatchObject({ circuit: id, name: 'Circuit 2' })
    expect(Object.keys(editor().doc.wires)).toHaveLength(2)
    // Undo brings the parts back; the new circuit stays in the project.
    editor().undo()
    expect(Object.values(editor().doc.components).map((part) => part.type)).toEqual([
      'input',
      'not',
      'output',
    ])
    expect(id in editor().circuits).toBe(true)
  })

  it('makes no circuit of a selection with nothing that can move', () => {
    inverter()
    editor().setSelection(['c1'])
    expect(editor().selectionToCircuit()).toBeNull()
    expect(editor().order).toEqual(['k1'])
  })
})

describe('presentation steps', () => {
  const steps = () => editor().circuits[editor().active].steps ?? []

  it('adds steps after the one on show and shows the new one', () => {
    editor().addStep({ c1: 0 })
    editor().addStep({ c1: 1 })
    expect(steps().map((step) => step.inputs.c1)).toEqual([0, 1])
    expect(editor().stepIndex).toBe(1)
    editor().setStepIndex(0)
    editor().addStep({ c1: 2 })
    expect(steps().map((step) => step.inputs.c1)).toEqual([0, 2, 1])
    expect(editor().stepIndex).toBe(1)
  })

  it('changes the note and the switches of a step, outside undo', () => {
    inverter()
    const before = editor().past.length
    editor().addStep({ c1: 0 })
    editor().setStepNote(0, 'The input is off')
    editor().setStepInputs(0, { c1: 1 })
    expect(steps()).toEqual([{ note: 'The input is off', inputs: { c1: 1 } }])
    expect(editor().past.length).toBe(before)
    expect(editor().circuits.k1.doc).toBe(editor().doc)
  })

  it('deletes a step and keeps the index inside the list', () => {
    editor().addStep({})
    editor().addStep({})
    editor().addStep({})
    editor().deleteStep(2)
    expect(steps()).toHaveLength(2)
    expect(editor().stepIndex).toBe(1)
    editor().deleteStep(0)
    expect(editor().stepIndex).toBe(0)
    editor().setStepIndex(9)
    expect(editor().stepIndex).toBe(0)
  })

  it('keeps the steps of a circuit through an edit and through saving', () => {
    inverter()
    editor().addStep({ c1: 1 })
    editor().setStepNote(0, 'On')
    editor().addComponent('output', { x: 20, y: 0 })
    expect(steps()).toHaveLength(1)
    const data = toProjectData(editor())
    expect(data.circuits[0].steps).toEqual([{ note: 'On', inputs: { c1: 1 } }])
    editor().newProject()
    expect(steps()).toEqual([])
    editor().loadProject(data)
    expect(steps()).toEqual([{ note: 'On', inputs: { c1: 1 } }])
  })

  it('starts each circuit at its first step', () => {
    editor().addStep({})
    editor().addStep({})
    const second = editor().addCircuit()
    expect(editor().stepIndex).toBe(0)
    editor().selectCircuit('k1')
    expect(editor().active).not.toBe(second)
    expect(editor().stepIndex).toBe(0)
  })
})

describe('placing a part that chooses', () => {
  it('gives it one way for every value of the radix', () => {
    editor().addComponent('mux', { x: 0, y: 0 })
    expect(Object.values(editor().doc.components)[0].params.inputs).toBe(2)
    editor().newProject()
    editor().setRadix(3)
    editor().addComponent('mux', { x: 0, y: 0 })
    editor().addComponent('decoder', { x: 20, y: 0 })
    const [mux, decoder] = Object.values(editor().doc.components)
    expect(mux.params.inputs).toBe(3)
    expect(decoder.params.outputs).toBe(3)
  })
})

describe('fitToScreen', () => {
  it('brings the whole circuit into a canvas of the given size', () => {
    editor().addComponent('and', { x: 0, y: 0 })
    editor().addComponent('and', { x: 100, y: 60 })
    editor().setView({ panX: 9000, panY: 9000, zoom: 3 })
    editor().fitToScreen(800, 600)
    const { view } = editor()
    expect(view.zoom).toBeLessThan(1)
    for (const part of Object.values(editor().doc.components)) {
      const x = part.pos.x * 16 * view.zoom + view.panX
      const y = part.pos.y * 16 * view.zoom + view.panY
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(800)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(600)
    }
  })

  it('leaves the view alone for an empty circuit', () => {
    editor().setView({ panX: 12, panY: 34, zoom: 2 })
    editor().fitToScreen(800, 600)
    expect(editor().view).toEqual({ panX: 12, panY: 34, zoom: 2 })
  })
})

describe('the limits of a file', () => {
  it('make an edit that would go past them not happen, so the project can be read back', () => {
    inverter()
    editor().setSelection(['c2'])
    editor().moveSelection(MAX_COORD, 0)
    expect(editor().doc.components.c2.pos).toEqual({ x: 10, y: 0 })
    const steps = editor().past.length
    editor().moveSelection(MAX_COORD - 10, 0)
    expect(editor().doc.components.c2.pos).toEqual({ x: MAX_COORD, y: 0 })
    expect(editor().past.length).toBe(steps + 1)
  })
})

describe('a state machine', () => {
  it('starts with a machine, changes it in one step of undo, and copies it with the part', () => {
    editor().addComponent('fsm', { x: 0, y: 0 })
    const placed = editor().doc.components.c1
    expect(placed.machine?.states.map((state) => state.name)).toEqual(['Off', 'On'])
    expect(placed.params.states).toBe(2)
    const machine = {
      ...placed.machine!,
      inputs: ['a', 'b'],
      states: [...placed.machine!.states, { id: 's3', name: 'Wait', pos: { x: 200, y: 300 }, outputs: [1] }],
    }
    const steps = editor().past.length
    editor().setMachine('c1', machine)
    expect(editor().doc.components.c1.params).toMatchObject({ states: 3, inputs: 2 })
    expect(editor().doc.components.c1.machine?.rules[0].when).toEqual([1, null])
    expect(editor().past.length).toBe(steps + 1)
    editor().undo()
    expect(editor().doc.components.c1).toBe(placed)
    editor().redo()
    editor().duplicateSelection(4, 4)
    expect(editor().doc.components.c2.machine).toBe(editor().doc.components.c1.machine)
  })

  it('drops the wires of pins a new machine no longer has', () => {
    editor().addComponent('fsm', { x: 0, y: 0 })
    editor().addComponent('input', { x: -10, y: 0 })
    editor().connect(at('c2', 'out'), at('c1', 'in0'))
    expect(Object.keys(editor().doc.wires)).toHaveLength(1)
    editor().setMachine('c1', { ...editor().doc.components.c1.machine!, inputs: [] })
    expect(Object.keys(editor().doc.wires)).toHaveLength(0)
  })

  it('is built from flip-flops and gates as a new circuit, or says why not', () => {
    editor().addComponent('fsm', { x: 0, y: 0 })
    editor().setLabel('c1', 'Lamp')
    const first = editor().active
    const built = editor().machineToCircuit('c1')
    expect(built).toEqual({ circuit: editor().active })
    expect(editor().active).not.toBe(first)
    expect(editor().circuits[editor().active].name).toBe('Lamp gates')
    expect(Object.values(editor().doc.components).some((part) => part.type === 'dff')).toBe(true)

    editor().selectCircuit(first)
    const machine = editor().doc.components.c1.machine!
    editor().setMachine('c1', { ...machine, states: [{ ...machine.states[0], outputs: [5] }, machine.states[1]] })
    expect(editor().machineToCircuit('c1')).toEqual({ problem: expect.stringMatching(/no room for/) })
    expect(editor().machineToCircuit('c9')).toEqual({ problem: expect.stringMatching(/not a state machine/) })
  })
})

describe('circuits built from a text', () => {
  const TEXT = `
    module half (input a, input b, output s, output c);
      xor (s, a, b);
      and (c, a, b);
    endmodule
    module pair (input a, input b, output s, output c);
      half first (a, b, s, c);
    endmodule`
  const read = () => {
    const state = editor()
    const built = verilogCircuits(TEXT, {
      gates: new Set(['and', 'xor']),
      circuits: state.circuits,
      nextCircuit: state.nextCircuit,
    })
    if ('problem' in built) throw new Error(built.problem)
    return built
  }

  it('join the project, and the last module that no other uses is opened', () => {
    inverter()
    const before = editor().order.length
    const built = read()
    expect(editor().addBuiltCircuits(built.circuits, built.top)).toBeUndefined()
    expect(editor().order.length).toBe(before + 2)
    expect(editor().circuits[editor().active].name).toBe('pair')
    expect(Object.values(editor().doc.components).filter((part) => part.type === SUB_TYPE)).toHaveLength(1)
    // The circuit that was open is as it was.
    expect(Object.keys(editor().circuits[editor().order[0]].doc.components)).toEqual(['c1', 'c2'])
  })

  it('are refused when the project has moved on since they were built', () => {
    const built = read()
    expect(editor().addBuiltCircuits(built.circuits, built.top)).toBeUndefined()
    expect(editor().addBuiltCircuits(built.circuits, built.top)).toEqual({
      problem: 'The project changed while the circuits were built. Build them again.',
    })
    // Read again, they take new names and join as well.
    const again = read()
    expect(editor().addBuiltCircuits(again.circuits, again.top)).toBeUndefined()
    expect(editor().order.map((id) => editor().circuits[id].name).slice(-2)).toEqual(['half 2', 'pair 2'])
  })
})

describe('pins that touch join', () => {
  it('wires a pin dragged onto a pin it fits, in the same step', () => {
    const editor = () => useEditor.getState()
    editor().addComponent('not', { x: 0, y: 0 })
    editor().addComponent('not', { x: 20, y: 0 })
    const doc = editor().doc
    const [first, second] = Object.keys(doc.components)
    const out = terminalEnd(doc, { kind: 'pin', component: first, port: 'out' })!.pos
    const into = terminalEnd(doc, { kind: 'pin', component: second, port: 'in' })!.pos
    editor().setSelection([second])
    editor().moveSelection(out.x - into.x, out.y - into.y, true)
    const wires = Object.values(editor().doc.wires)
    expect(wires).toHaveLength(1)
    expect(describeEdit(doc, editor().doc, (part) => part.type.toUpperCase())).toBe('Move NOT and connect it')
    // One undo takes back the move and the wire together.
    editor().undo()
    expect(Object.keys(editor().doc.wires)).toHaveLength(0)
    expect(editor().doc.components[second].pos).toEqual({ x: 20, y: 0 })
  })

  it('leaves pins that only touch after a nudge by the keys alone', () => {
    const editor = () => useEditor.getState()
    editor().addComponent('not', { x: 0, y: 0 })
    editor().addComponent('not', { x: 20, y: 0 })
    const doc = editor().doc
    const [first, second] = Object.keys(doc.components)
    const out = terminalEnd(doc, { kind: 'pin', component: first, port: 'out' })!.pos
    const into = terminalEnd(doc, { kind: 'pin', component: second, port: 'in' })!.pos
    editor().setSelection([second])
    editor().moveSelection(out.x - into.x, out.y - into.y)
    expect(Object.keys(editor().doc.wires)).toHaveLength(0)
  })
})

describe('turning what is carried', () => {
  it('turns and moves the parts of a drag in one step', () => {
    const editor = () => useEditor.getState()
    editor().addComponent('not', { x: 0, y: 0 })
    const [id] = Object.keys(editor().doc.components)
    const before = editor().doc
    editor().setSelection([id])
    editor().moveSelection(4, 2, true, 1)
    expect(editor().doc.components[id]).toMatchObject({ pos: { x: 4, y: 2 }, rotation: 1 })
    editor().undo()
    expect(editor().doc).toBe(before)
    // Turns alone, with no move, are an edit too; four turns come round to none.
    editor().moveSelection(0, 0, true, 2)
    expect(editor().doc.components[id].rotation).toBe(2)
    expect(turnComponents(editor().doc, [id], 4)).toBe(editor().doc)
  })

  it('lands a part from the palette with the turns it was given', () => {
    useEditor.getState().addComponent('and', { x: 3, y: 3 }, undefined, true, 3)
    const [part] = Object.values(useEditor.getState().doc.components)
    expect(part.rotation).toBe(3)
  })
})

describe('cleaning up the circuit', () => {
  it('takes the bends out in one step, says what it took, and undoes in one step', () => {
    const editor = () => useEditor.getState()
    editor().addComponent('input', { x: 0, y: 0 })
    editor().addComponent('not', { x: 10, y: 4 })
    const [from, to] = Object.keys(editor().doc.components)
    editor().connect(
      { kind: 'terminal', terminal: { kind: 'pin', component: from, port: 'out' } },
      { kind: 'terminal', terminal: { kind: 'pin', component: to, port: 'in' } },
    )
    const [wire] = Object.keys(editor().doc.wires)
    editor().bendWire(wire, [{ x: 5, y: 0 }, { x: 5, y: 4 }], 2, 0)
    const bent = editor().doc
    expect(editor().tidyCircuit()).toEqual({ wires: 2, junctions: 2 })
    expect(editor().doc.junctions).toEqual({})
    editor().undo()
    expect(editor().doc).toBe(bent)
    // Nothing more to take away: no step.
    editor().redo()
    const clean = editor().doc
    expect(editor().tidyCircuit()).toEqual({ wires: 0, junctions: 0 })
    expect(editor().doc).toBe(clean)
  })
})
