import { describe, expect, it } from 'vitest'
import * as editor from '../editor/index.ts'
import { EXAMPLES } from '../editor/index.ts'
import { addComponent, emptyDoc } from '../editor/document.ts'
import { DEFAULT_SETTINGS, fromProjectData, toProjectData } from '../editor/project.ts'
import * as io from '../io/index.ts'
import { parseProject, serializeProject } from '../io/index.ts'

/*
 * The editor and the file format describe the same shapes without importing
 * each other. This is where they meet, so this is where they are held together.
 */

describe('a project through the file format', () => {
  it('reads every example back as it was written', () => {
    for (const example of EXAMPLES) {
      const data = example.build()
      const text = serializeProject(data)
      expect(parseProject(text)).toEqual(data)
      const loaded = fromProjectData(parseProject(text))
      expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(data)))
    }
  })

  it('reads frames and net labels back as they were written', () => {
    const data = EXAMPLES[0].build()
    const [first, ...rest] = data.circuits
    const frame = {
      id: 'c900',
      type: 'frame',
      params: {},
      delay: 1,
      pos: { x: -4, y: -6 },
      rotation: 0,
      text: 'Inputs',
      size: { x: 12, y: 9 },
    }
    const label = {
      id: 'c901',
      type: 'net',
      params: {},
      delay: 1,
      pos: { x: -8, y: 4 },
      rotation: 2,
      label: 'CARRY',
    }
    const withExtras = {
      ...data,
      circuits: [{ ...first, nextId: 902, components: [...first.components, frame, label] }, ...rest],
    }
    const text = serializeProject(withExtras)
    expect(parseProject(text)).toEqual(withExtras)
    const loaded = fromProjectData(parseProject(text))
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(withExtras)))
    const parts = loaded.circuits[first.id].doc.components
    expect(parts.c900).toMatchObject({ text: 'Inputs', size: { x: 12, y: 9 } })
    expect(parts.c901).toMatchObject({ type: 'net', label: 'CARRY', rotation: 2 })
  })

  it('reads how a text label is written back, and refuses a setting it does not know', () => {
    const data = EXAMPLES[0].build()
    const [first, ...rest] = data.circuits
    const heading = {
      id: 'c900',
      type: 'text',
      params: { size: 3, bold: 1, align: 1, color: 4 },
      delay: 1,
      pos: { x: 0, y: -8 },
      rotation: 0,
      text: 'Adder',
    }
    const withText = { ...data, circuits: [{ ...first, nextId: 901, components: [...first.components, heading] }, ...rest] }
    const text = serializeProject(withText)
    expect(parseProject(text)).toEqual(withText)
    const loaded = fromProjectData(parseProject(text))
    expect(loaded.circuits[first.id].doc.components.c900.params).toEqual({ size: 3, bold: 1, align: 1, color: 4 })
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(withText)))
    // A size past the largest, or a setting a label does not have, is refused, and cut by the editor.
    for (const params of [{ size: 9 }, { align: 3 }, { color: 6 }, { tint: 2 }] as Record<string, number>[]) {
      const wrong = { ...withText, circuits: [{ ...first, nextId: 901, components: [...first.components, { ...heading, params }] }, ...rest] }
      expect(() => parseProject(serializeProject(wrong))).toThrow(/text label/)
      expect(fromProjectData(wrong).circuits[first.id].doc.components.c900.params).toEqual({})
    }
    expect(io.MAX_TEXT_SIZE).toBe(editor.TEXT_SIZES.length - 1)
    expect(io.MAX_TEXT_ALIGN).toBe(editor.TEXT_ALIGNS.length - 1)
    expect(io.MAX_TEXT_COLOR).toBe(editor.TEXT_COLORS)
  })

  it('reads a state machine back, and makes its parameters again from the machine', () => {
    const data = EXAMPLES[0].build()
    const [first, ...rest] = data.circuits
    const machine = {
      inputs: ['a', 'b'],
      outputs: ['y'],
      states: [
        { id: 's1', name: 'Idle', pos: { x: 100, y: 100 }, outputs: [0] },
        { id: 's2', name: 'Busy', pos: { x: 300, y: 100 }, outputs: [1] },
      ],
      rules: [
        { from: 's1', to: 's2', when: [1, null] },
        { from: 's2', to: 's1', when: [null, 0] },
      ],
    }
    const doc = { ...emptyDoc(), nextId: first.nextId }
    const placed = addComponent(doc, 'fsm', { x: 20, y: 0 }, { machine }).doc.components[`c${first.nextId}`]
    const withMachine = {
      ...data,
      circuits: [{ ...first, nextId: first.nextId + 1, components: [...first.components, placed] }, ...rest],
    }
    const text = serializeProject(withMachine)
    expect(parseProject(text)).toEqual(withMachine)
    const loaded = fromProjectData(parseProject(text))
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(withMachine)))
    expect(loaded.circuits[first.id].doc.components[placed.id]).toEqual(placed)

    // Parameters that disagree with the machine are made again from it.
    const tampered = text.replace('"states":2', '"states":1')
    expect(tampered).not.toBe(text)
    expect(fromProjectData(parseProject(tampered)).circuits[first.id].doc.components[placed.id].params.states).toBe(2)
    expect(() => parseProject(text.replace('"to":"s1"', '"to":"s9"'))).toThrow(/a state it does not have/)
    expect(() => parseProject(text.replace('"Busy"', '"A very long name"'))).toThrow(/name is not 1 to 12/)
  })

  it('reads a Mealy machine back with the outputs of its rules', () => {
    const data = EXAMPLES[0].build()
    const [first, ...rest] = data.circuits
    const machine = {
      inputs: ['x'],
      outputs: ['y', 'z'],
      states: [
        { id: 's1', name: 'Low', pos: { x: 100, y: 100 }, outputs: [0, 0] },
        { id: 's2', name: 'High', pos: { x: 300, y: 100 }, outputs: [0, 1] },
      ],
      rules: [
        { from: 's1', to: 's2', when: [1], outputs: [1, 0] },
        { from: 's2', to: 's1', when: [0], outputs: [0, 1] },
      ],
      mealy: true as const,
    }
    const doc = { ...emptyDoc(), nextId: first.nextId }
    const placed = addComponent(doc, 'fsm', { x: 20, y: 0 }, { machine }).doc.components[`c${first.nextId}`]
    expect(placed.params).toMatchObject({ mealy: 1, r0o0: 1, r0o1: 0, r1o0: 0, r1o1: 1 })
    const withMachine = {
      ...data,
      circuits: [{ ...first, nextId: first.nextId + 1, components: [...first.components, placed] }, ...rest],
    }
    const text = serializeProject(withMachine)
    expect(parseProject(text)).toEqual(withMachine)
    const loaded = fromProjectData(parseProject(text))
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(withMachine)))
    expect(loaded.circuits[first.id].doc.components[placed.id]).toEqual(placed)

    expect(() => parseProject(text.replace('"mealy":true', '"mealy":"yes"'))).toThrow(/true or false/)
    expect(() => parseProject(text.replace('"outputs":[1,0]', '"outputs":[1]'))).toThrow(/does not give a digit/)
    // The lenient reader fills what a rule lacks from its state.
    const lacking = JSON.parse(text.replace('"outputs":[1,0]', '"outputs":[1]')) as Parameters<typeof fromProjectData>[0]
    const filled = fromProjectData(lacking).circuits[first.id].doc.components[placed.id]
    expect(filled.machine?.rules[0].outputs).toEqual([1, 0])
  })

  it('reads the format of a bus back, and refuses one it does not know', () => {
    const data = EXAMPLES[0].build()
    const [first, ...rest] = data.circuits
    const [wire, ...others] = first.wires
    const withFormat = {
      ...data,
      circuits: [{ ...first, wires: [{ ...wire, format: 'hex' as const }, ...others] }, ...rest],
    }
    const text = serializeProject(withFormat)
    expect(parseProject(text)).toEqual(withFormat)
    const loaded = fromProjectData(parseProject(text))
    expect(loaded.circuits[first.id].doc.wires[wire.id].format).toBe('hex')
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(withFormat)))
    expect(() => parseProject(text.replace('"hex"', '"octal"'))).toThrow(/written in a way/)
  })

  it('reads a flipped and locked part, a net color and a test table back, and refuses a color out of range', () => {
    const data = EXAMPLES[0].build()
    const [first, ...rest] = data.circuits
    const [wire, ...others] = first.wires
    const [part, ...parts] = first.components
    const marked = {
      ...data,
      circuits: [
        {
          ...first,
          components: [{ ...part, flip: true, locked: true }, ...parts],
          wires: [{ ...wire, color: 4 }, ...others],
          tests: 'a | b\n0 | -\n',
          challenge: 'half-adder',
        },
        ...rest,
      ],
    }
    const text = serializeProject(marked)
    expect(parseProject(text)).toEqual(marked)
    const loaded = fromProjectData(parseProject(text))
    expect(loaded.circuits[first.id].doc.components[part.id].flip).toBe(true)
    expect(loaded.circuits[first.id].doc.components[part.id].locked).toBe(true)
    expect(() => parseProject(text.replace('"locked":true', '"locked":1'))).toThrow(/lock/)
    expect(loaded.circuits[first.id].doc.wires[wire.id].color).toBe(4)
    expect(loaded.circuits[first.id].tests).toBe('a | b\n0 | -\n')
    expect(loaded.circuits[first.id].challenge).toBe('half-adder')
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(marked)))
    expect(() => parseProject(text.replace('"color":4', '"color":9'))).toThrow(/color/)
  })

  it('reads the look of a named circuit and its place in the library back, and refuses what this app could not give', () => {
    const data = EXAMPLES[0].build()
    const [first, ...rest] = data.circuits
    const port = first.components.find((part) => part.type === 'input')!.id
    const look = { shape: 'notch' as const, color: 2, width: 12, sides: { [port]: 'top' as const } }
    const library = { entry: 'lab', version: 3, origin: 'k2' }
    const marked = { ...data, circuits: [{ ...first, look, library }, ...rest] }
    const text = serializeProject(marked)
    expect(parseProject(text)).toEqual(marked)
    const loaded = fromProjectData(parseProject(text))
    expect(loaded.circuits[first.id].look).toEqual(look)
    expect(loaded.circuits[first.id].library).toEqual(library)
    expect(() => parseProject(text.replace('"version":3', '"version":0'))).toThrow(/library/)
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(marked)))
    expect(() => parseProject(text.replace('"width":12', '"width":13'))).toThrow(/look of the circuit/)
    expect(() => parseProject(text.replace('"top"', '"middle"'))).toThrow(/look of the circuit/)
    // The lenient reader drops what it cannot use.
    const odd = fromProjectData({ ...marked, circuits: [{ ...first, look: { shape: 'star', width: 13 } as never }, ...rest] })
    expect(odd.circuits[first.id].look).toEqual({ width: 14 })
  })

  it('reads the program of a ROM back, and refuses one this app could not write', () => {
    const data = EXAMPLES.find((example) => example.id === 'small-processor')!.build()
    const [first, ...rest] = data.circuits
    const rom = first.components.find((part) => part.type === 'rom')!
    const program = {
      source: 'top: ADD 3\n  JMP top ; again\n',
      set: { operandDigits: 4, instructions: [{ name: 'ADD', code: 0, operand: true }, { name: 'JMP', code: 9, operand: true }] },
    }
    const marked = {
      ...data,
      circuits: [{ ...first, components: first.components.map((part) => (part === rom ? { ...part, program } : part)) }, ...rest],
    }
    const text = serializeProject(marked)
    expect(parseProject(text)).toEqual(marked)
    const loaded = fromProjectData(parseProject(text))
    expect(loaded.circuits[first.id].doc.components[rom.id].program).toEqual(program)
    expect(toProjectData(loaded)).toEqual(toProjectData(fromProjectData(marked)))
    expect(() => parseProject(text.replace('"code":9', '"code":-1'))).toThrow(/program/)
    expect(() => parseProject(text.replace('"name":"JMP"', '"name":"ADD"'))).toThrow(/program/)
    // The lenient reader keeps the instructions it can use.
    const odd = { ...program, set: { ...program.set, instructions: [...program.set.instructions, { name: '9x', code: 1, operand: true }] } }
    const cut = fromProjectData({
      ...marked,
      circuits: [{ ...first, components: first.components.map((part) => (part === rom ? { ...part, program: odd } : part)) }, ...rest],
    })
    expect(cut.circuits[first.id].doc.components[rom.id].program).toEqual(program)
  })

  it('gives a file without colors the colors a new project starts with', () => {
    const data = EXAMPLES[0].build()
    const text = serializeProject({ ...data, settings: { ...data.settings, palette: [] } })
    expect(parseProject(text).settings.palette).toEqual(DEFAULT_SETTINGS.palette)
  })
})

describe('the limits of a file', () => {
  it('are the same in the strict reader and in the editor', () => {
    expect(io.MAX_COORD).toBe(editor.MAX_COORD)
    expect(io.MAX_ITEMS).toBe(editor.MAX_ITEMS)
    expect(io.MAX_CIRCUITS).toBe(editor.MAX_CIRCUITS)
    expect(io.MAX_FLAT_PARTS).toBe(editor.MAX_FLAT_PARTS)
    expect(io.MAX_ID_NUMBER).toBe(editor.MAX_ID_NUMBER)
    expect(io.MAX_FILE_DELAY).toBe(editor.MAX_DELAY)
    expect(io.MAX_PIN_NAME).toBe(editor.MAX_PIN_NAME)
    expect(io.MAX_STATE_NAME).toBe(editor.MAX_STATE_NAME)
    expect(io.MAX_TESTS_LENGTH).toBe(editor.MAX_TESTS_LENGTH)
    expect(io.NET_COLORS).toBe(editor.NET_COLORS)
    expect(io.MACHINE_SPACE).toBe(editor.MACHINE_SPACE)
    expect(io.MAX_PROGRAM_LENGTH).toBe(editor.MAX_PROGRAM_LENGTH)
    expect(io.MAX_INSTRUCTIONS).toBe(editor.MAX_INSTRUCTIONS)
    expect(io.MAX_INSTRUCTION_NAME).toBe(editor.MAX_NAME)
    expect(io.MAX_INSTRUCTION_CODE).toBe(editor.MAX_CODE)
    for (const id of ['k1', 'c12', 'constructor', '__proto__', '1a', 'a'.repeat(33)]) {
      expect(io.isSafeId(id)).toBe(editor.isSafeId(id))
    }
  })
})
