import {
  MAX_MACHINE_INPUTS,
  MAX_MACHINE_OUTPUTS,
  MAX_RADIX,
  MAX_RULES,
  MAX_STATES,
  MIN_RADIX,
  builtinComponents,
  defaultPresetId,
  findPreset,
  presetAvailable,
  resolveParams,
} from '../core/index.ts'
import { msg, t } from '../i18n/index.ts'

/*
 * The project file: a whole project as JSON. `parseProject` checks a text
 * before the editor sees it, so a broken or foreign file gives a message the
 * user can act on instead of a half-loaded drawing.
 */

/** Marks a JSON document as a Bitwise project. */
export const FILE_FORMAT = 'cedar-logic'

/**
 * Version written into every saved project file. Bump it on any breaking
 * change to the format and add a migration for the previous version to
 * `MIGRATIONS`.
 */
export const FILE_FORMAT_VERSION = 1

/** The type of a part that stands for another circuit of the project. */
const CIRCUIT_PART = 'circuit'
/** The type of a part that is only writing on the canvas. */
const TEXT_PART = 'text'
const FRAME_PART = 'frame'
const NET_PART = 'net'
/** The type of a state machine, which carries the machine it runs. */
const MACHINE_PART = 'fsm'

export interface FilePoint {
  readonly x: number
  readonly y: number
}

export type FileTerminal =
  | { readonly kind: 'pin'; readonly component: string; readonly port: string }
  | { readonly kind: 'junction'; readonly junction: string }

export interface FileComponent {
  readonly id: string
  readonly type: string
  readonly params: Readonly<Record<string, number>>
  readonly delay: number
  readonly pos: FilePoint
  /** Quarter turns clockwise, 0 to 3. */
  readonly rotation: number
  /** Set on a part seen in a mirror: turned over left to right before it is rotated. */
  readonly flip?: boolean
  /** Set on a part locked in place. */
  readonly locked?: boolean
  readonly label?: string
  /** The keyboard key that works a switch or a push button, as a key code. */
  readonly key?: string
  /** On a part of type "circuit": the id of the circuit it stands for. */
  readonly circuit?: string
  /** On a part of type "text": the writing of the label. On a "frame": its title. */
  readonly text?: string
  /** On a part of type "frame": its width and height. */
  readonly size?: FilePoint
  /** On a part of type "fsm": the machine it runs. */
  readonly machine?: FileMachine
  /** On a ROM or a RAM: the program its words were assembled from. */
  readonly program?: FileProgram
}

/** A program of a memory part and the instruction set that assembles it. */
export interface FileProgram {
  readonly source: string
  readonly set: {
    readonly operandDigits: number
    readonly instructions: readonly { readonly name: string; readonly code: number; readonly operand: boolean }[]
  }
}

/**
 * A state machine as it is drawn. The first state is where it starts; a
 * rule asks each input for a digit (written for radix 16), or null for any.
 * A Mealy machine says so, and each of its rules gives its own outputs.
 */
export interface FileMachine {
  readonly inputs: readonly string[]
  readonly outputs: readonly string[]
  readonly states: readonly {
    readonly id: string
    readonly name: string
    readonly pos: FilePoint
    readonly outputs: readonly number[]
  }[]
  readonly rules: readonly {
    readonly from: string
    readonly to: string
    readonly when: readonly (number | null)[]
    /** In a Mealy machine: the digit the rule gives on each output. */
    readonly outputs?: readonly number[]
  }[]
  /** The outputs sit on the rules. Left out, the machine is Moore. */
  readonly mealy?: true
}

export interface FileJunction {
  readonly id: string
  readonly pos: FilePoint
}

export interface FileWire {
  readonly id: string
  readonly from: FileTerminal
  readonly to: FileTerminal
  /** How a bus on the wire is written, when not as its digits. */
  readonly format?: 'decimal' | 'balanced' | 'hex'
  /** A color the user gave the wire's net, 1 to `NET_COLORS`. */
  readonly color?: number
}

/** How many colors a net can be given. The same as the editor's. */
export const NET_COLORS = 5

const WIRE_FORMATS: readonly string[] = ['decimal', 'balanced', 'hex']

/*
 * Limits on what a file may hold. A file can come from anyone, so nothing in
 * it may make the browser loop for ever or run out of memory. The editor's
 * loader in `src/editor/project.ts` keeps the same limits; a test in
 * `src/ui` holds the two together.
 */

/** The longest text read as a project, in characters: about what the browser keeps. */
export const MAX_FILE_LENGTH = 5_000_000
/** How far from the origin a part or junction may sit, in grid units. */
export const MAX_COORD = 10_000
/** The most circuits one project holds. */
export const MAX_CIRCUITS = 200
/** The most parts, junctions and wires one circuit holds together. */
export const MAX_ITEMS = 20_000
/** The most parts a circuit may come to once every named circuit in it is opened up. */
export const MAX_FLAT_PARTS = 50_000
/** The longest delay of a part, in ticks; the inspector stops at the same. */
export const MAX_FILE_DELAY = 99
/** The largest number in an id, so the next id is always a safe integer. */
export const MAX_ID_NUMBER = 1_000_000_000
/** The longest name of a state in a state machine. */
export const MAX_STATE_NAME = 12
/** The longest name of an input or output of a state machine. */
export const MAX_PIN_NAME = 6
/** The longest a circuit's test table may be, in characters. */
export const MAX_TESTS_LENGTH = 8000
/** How far a state may sit in the machine editor, both ways, in pixels. */
export const MACHINE_SPACE = 2000
/** The longest program of a memory part, in characters. */
export const MAX_PROGRAM_LENGTH = 20000
/** The most instructions in the instruction set of a program. */
export const MAX_INSTRUCTIONS = 64
/** The longest name of an instruction. */
export const MAX_INSTRUCTION_NAME = 12
/** The largest code of an instruction. */
export const MAX_INSTRUCTION_CODE = 65535
/** The most digits of a memory word, as in the core. */
const MAX_PROGRAM_DIGITS = 8
/** The largest `size` of a text label: 0 small, 1 normal (left out), 2 large, 3 a heading. */
export const MAX_TEXT_SIZE = 3

/** The last way a text label's writing can sit on its point (`TEXT_ALIGNS` in the editor). */
export const MAX_TEXT_ALIGN = 2

/** The last color a text label can take (`TEXT_COLORS` in the editor). */
export const MAX_TEXT_COLOR = 5

/**
 * Whether `id` can name a circuit, part, junction or wire: a letter and then
 * letters, digits, `_` or `-`, and never the name of something every object
 * has (such as `constructor` or `__proto__`), since ids become keys.
 */
export function isSafeId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z][\w-]{0,31}$/.test(id) && !(id in Object.prototype)
}

/** A name from the file as a message shows it: never longer than a line. */
function shown(name: string): string {
  return name.length > 40 ? `${name.slice(0, 39)}…` : name
}

export interface FileView {
  readonly panX: number
  readonly panY: number
  readonly zoom: number
}

export interface FileCircuit {
  readonly id: string
  readonly name: string
  /** Counter behind the ids of the parts, junctions and wires. */
  readonly nextId: number
  readonly components: readonly FileComponent[]
  readonly junctions: readonly FileJunction[]
  readonly wires: readonly FileWire[]
  readonly view?: FileView
  /** The value each switch was on, by part id. */
  readonly inputs?: Readonly<Record<string, FileInput>>
  /** The presentation steps: a note and the switch values to show with it. */
  readonly steps?: readonly FileStep[]
  /** The test table, as its text. */
  readonly tests?: string
  /** The id of the challenge level the circuit was started for. */
  readonly challenge?: string
  /** How the circuit is drawn where it is used, if not the plain box. */
  readonly look?: FileChipLook
  /** Where in the circuit library the circuit came from: the entry, its version and the circuit's id there. */
  readonly library?: FileLibraryMark
}

export interface FileLibraryMark {
  readonly entry: string
  readonly version: number
  readonly origin: string
}

/** The highest version a library entry can reach. The same as the editor's. */
export const MAX_LIBRARY_VERSION = 1_000_000

/**
 * How a named circuit is drawn where it is used: its outline, the color of
 * its name band (1 to `NET_COLORS`), the width of its body (an even number,
 * `MIN_CHIP_WIDTH` to `MAX_CHIP_WIDTH`) and the side of each pin, by port.
 */
export interface FileChipLook {
  readonly shape?: 'box' | 'round' | 'notch'
  readonly color?: number
  readonly width?: number
  readonly sides?: Readonly<Record<string, 'left' | 'right' | 'top' | 'bottom'>>
}

/** The narrowest and widest the body of a named circuit can be. The same as the editor's. */
export const MIN_CHIP_WIDTH = 4
export const MAX_CHIP_WIDTH = 24

/**
 * What a switch is on: a digit, or for a switch on a bus its digits as
 * text, the most significant first.
 */
export type FileInput = number | string

export interface FileStep {
  readonly note: string
  readonly inputs: Readonly<Record<string, FileInput>>
}

function isFileInput(value: unknown): value is FileInput {
  if (typeof value === 'string') return /^[0-9A-F]{2,64}$/.test(value)
  return isWhole(value) && value >= 0 && value < MAX_RADIX
}

export interface FileSettings {
  readonly radix: number
  readonly preset: string
  readonly sandbox: boolean
  readonly palette: readonly string[]
  readonly classicColors: boolean
  readonly showDigits: boolean
  readonly balanced: boolean
}

export interface ProjectFile {
  readonly settings: FileSettings
  readonly circuits: readonly FileCircuit[]
  /** Id of the circuit that was open. */
  readonly active: string
}

/** Why a text could not be read as a project. The message is for the user. */
export class ProjectFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProjectFileError'
  }
}

type Json = Record<string, unknown>

/**
 * Upgrades of older formats, by the version they start from: entry 1 turns a
 * version 1 document into version 2, and so on. Empty while there is only
 * one version.
 */
const MIGRATIONS: Readonly<Record<number, (data: Json) => Json>> = {}

const PALETTE_SIZE = 10
/**
 * The colors a file without a palette of its own gets: black, blue, red,
 * green, yellow, purple, orange, turquoise, pink, white. The editor starts a
 * new project with the same ones; a test in `src/ui` holds the two together.
 */
const FALLBACK_PALETTE: readonly string[] = [
  '#14181b',
  '#2f6fed',
  '#e03131',
  '#1f9d55',
  '#e8b400',
  '#9141d9',
  '#f2710c',
  '#12b5cb',
  '#e64d9a',
  '#ffffff',
]

function fail(message: string): never {
  throw new ProjectFileError(message)
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isWhole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value)

function listOf(value: unknown, what: string): unknown[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) fail(t('{what} must be a list.', { what }))
  return value
}

function pointOf(value: unknown, what: string): FilePoint {
  if (
    !isObject(value) ||
    typeof value.x !== 'number' ||
    typeof value.y !== 'number' ||
    !Number.isFinite(value.x) ||
    !Number.isFinite(value.y)
  ) {
    fail(t('{what} has no valid position.', { what }))
  }
  if (Math.abs(value.x) > MAX_COORD || Math.abs(value.y) > MAX_COORD) {
    fail(t('{what} lies more than {most} grid units from the middle.', { what, most: MAX_COORD }))
  }
  return { x: value.x, y: value.y }
}

function idOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '') fail(t('{what} has no id.', { what }))
  if (!isSafeId(value)) fail(t('{what} has the id "{id}", which this app cannot use.', { what, id: shown(value) }))
  return value
}

function settingsOf(value: unknown): FileSettings {
  const given = isObject(value) ? value : {}
  let radix = 2
  if (given.radix !== undefined) {
    if (!isWhole(given.radix) || given.radix < MIN_RADIX || given.radix > MAX_RADIX) {
      fail(t('The radix must be a whole number from {min} to {max}.', { min: MIN_RADIX, max: MAX_RADIX }))
    }
    radix = given.radix
  }
  const kit = typeof given.preset === 'string' ? findPreset(given.preset) : undefined
  const colors = given.palette
  const palette =
    Array.isArray(colors) &&
    colors.length === PALETTE_SIZE &&
    colors.every((color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))
      ? (colors as string[])
      : FALLBACK_PALETTE
  const flag = (name: string, fallback: boolean): boolean => {
    const stored = given[name]
    return typeof stored === 'boolean' ? stored : fallback
  }
  return {
    radix,
    preset: kit && presetAvailable(kit, radix) ? kit.id : defaultPresetId(radix),
    sandbox: flag('sandbox', false),
    palette,
    classicColors: flag('classicColors', true),
    showDigits: flag('showDigits', radix > 2),
    balanced: flag('balanced', false),
  }
}

function programOf(value: unknown, what: string): FileProgram {
  const bad = (): never => fail(t('{what} has a program this app could not have written.', { what }))
  if (!isObject(value) || typeof value.source !== 'string' || value.source.length > MAX_PROGRAM_LENGTH) bad()
  const record = value as Record<string, unknown>
  const set = record.set
  if (!isObject(set) || !Array.isArray(set.instructions) || set.instructions.length > MAX_INSTRUCTIONS) bad()
  const { operandDigits, instructions } = set as Record<string, unknown>
  if (!isWhole(operandDigits) || operandDigits < 0 || operandDigits > MAX_PROGRAM_DIGITS) bad()
  const names = new Set<string>()
  const list = (instructions as unknown[]).map((item) => {
    if (!isObject(item)) return bad()
    const { name, code, operand } = item
    const fits =
      typeof name === 'string' &&
      name.length <= MAX_INSTRUCTION_NAME &&
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
      !names.has(name.toUpperCase()) &&
      isWhole(code) &&
      code >= 0 &&
      code <= MAX_INSTRUCTION_CODE &&
      typeof operand === 'boolean'
    if (!fits) return bad()
    names.add((name as string).toUpperCase())
    return { name: name as string, code: code as number, operand: operand as boolean }
  })
  return { source: record.source as string, set: { operandDigits: operandDigits as number, instructions: list } }
}

function machineOf(value: unknown, what: string): FileMachine {
  if (!isObject(value)) fail(t('{what} is a state machine with no machine.', { what }))
  const isDigit = (digit: unknown): digit is number => isWhole(digit) && digit >= 0 && digit < MAX_RADIX
  // The messages for a list of names that is too long, and for a name that does not fit.
  const names = (list: unknown, most: number, tooMany: string, badName: string): string[] => {
    if (!Array.isArray(list) || list.length > most) fail(t(tooMany, { what, most }))
    return list.map((name) => {
      if (typeof name !== 'string' || name.trim() === '' || name.length > MAX_PIN_NAME) {
        fail(t(badName, { what, most: MAX_PIN_NAME }))
      }
      return name
    })
  }
  const inputs = names(
    value.inputs,
    MAX_MACHINE_INPUTS,
    msg('{what} must have a list of up to {most} inputs.'),
    msg('{what} has inputs whose names are not 1 to {most} characters.'),
  )
  const outputs = names(
    value.outputs,
    MAX_MACHINE_OUTPUTS,
    msg('{what} must have a list of up to {most} outputs.'),
    msg('{what} has outputs whose names are not 1 to {most} characters.'),
  )

  const stateList = value.states
  if (!Array.isArray(stateList) || stateList.length === 0 || stateList.length > MAX_STATES) {
    fail(t('{what} must have from 1 to {most} states.', { what, most: MAX_STATES }))
  }
  const ids = new Set<string>()
  const states = stateList.map((state) => {
    if (!isObject(state) || typeof state.id !== 'string' || !/^[A-Za-z]\w{0,15}$/.test(state.id)) {
      fail(t('{what} has a state without a usable id.', { what }))
    }
    if (ids.has(state.id)) fail(t('{what} has two states with the id {id}.', { what, id: state.id }))
    ids.add(state.id)
    const name = state.name
    if (typeof name !== 'string' || name.trim() === '' || name.length > MAX_STATE_NAME) {
      fail(t('{what} has a state whose name is not 1 to {most} characters.', { what, most: MAX_STATE_NAME }))
    }
    const pos = pointOf(state.pos, what)
    if (pos.x < 0 || pos.y < 0 || pos.x > MACHINE_SPACE || pos.y > MACHINE_SPACE) {
      fail(t('{what} has a state outside the machine editor.', { what }))
    }
    const digits = state.outputs
    if (!Array.isArray(digits) || digits.length !== outputs.length || !digits.every(isDigit)) {
      fail(t('{what}: state "{name}" must give a digit from 0 to F on each output.', { what, name: shown(name) }))
    }
    return { id: state.id, name, pos, outputs: digits as number[] }
  })

  if (value.mealy !== undefined && typeof value.mealy !== 'boolean') {
    fail(t('{what} must say true or false for whether it is a Mealy machine.', { what }))
  }
  const mealy = value.mealy === true
  const ruleList = value.rules
  if (!Array.isArray(ruleList) || ruleList.length > MAX_RULES) {
    fail(t('{what} must have a list of up to {most} rules.', { what, most: MAX_RULES }))
  }
  const rules = ruleList.map((rule) => {
    if (!isObject(rule) || typeof rule.from !== 'string' || typeof rule.to !== 'string') {
      fail(t('{what} has a rule that does not say where it goes.', { what }))
    }
    if (!ids.has(rule.from) || !ids.has(rule.to)) fail(t('{what} has a rule to or from a state it does not have.', { what }))
    const when = rule.when
    if (
      !Array.isArray(when) ||
      when.length !== inputs.length ||
      !when.every((digit) => digit === null || isDigit(digit))
    ) {
      fail(t('{what} has a rule that does not ask each input for a digit from 0 to F or any.', { what }))
    }
    const digits = rule.outputs
    if (digits === undefined && !mealy) return { from: rule.from, to: rule.to, when: when as (number | null)[] }
    if (!Array.isArray(digits) || digits.length !== outputs.length || !digits.every(isDigit)) {
      fail(t('{what} has a rule that does not give a digit from 0 to F on each output.', { what }))
    }
    return { from: rule.from, to: rule.to, when: when as (number | null)[], outputs: digits as number[] }
  })
  return { inputs, outputs, states, rules, ...(mealy ? { mealy: true as const } : {}) }
}

function componentOf(value: unknown, where: string, circuitIds: ReadonlySet<string>): FileComponent {
  const some = t('{where}: a part', { where })
  if (!isObject(value)) fail(t('{what} is not an object.', { what: some }))
  const id = idOf(value.id, some)
  const what = t('{where}: part {id}', { where, id })
  const pos = pointOf(value.pos, what)
  const rotation = value.rotation ?? 0
  if (!isWhole(rotation) || rotation < 0 || rotation > 3) fail(t('{what} has an invalid rotation.', { what }))
  const delay = value.delay ?? 1
  if (!isWhole(delay) || delay < 1 || delay > MAX_FILE_DELAY) {
    fail(t('{what} must have a delay from 1 to {most}.', { what, most: MAX_FILE_DELAY }))
  }
  if (value.label !== undefined && typeof value.label !== 'string') {
    fail(t('{what} has a label that is not text.', { what }))
  }
  const label = typeof value.label === 'string' && value.label.trim() !== '' ? value.label : undefined
  const named = label === undefined ? {} : { label }
  const key = value.key
  if (key !== undefined) {
    const fits =
      typeof key === 'string' && /^(Key[A-Z]|Digit[0-9])$/.test(key) && key !== 'KeyR'
    if (!fits || (value.type !== 'input' && value.type !== 'button')) {
      fail(t('{what} has a keyboard key it cannot have.', { what }))
    }
  }
  const keyed = typeof key === 'string' ? { key } : {}
  if (value.flip !== undefined && typeof value.flip !== 'boolean') fail(t('{what} has a flip that is not true or false.', { what }))
  if (value.locked !== undefined && typeof value.locked !== 'boolean') fail(t('{what} has a lock that is not true or false.', { what }))
  const flipped = { ...(value.flip === true ? { flip: true } : {}), ...(value.locked === true ? { locked: true } : {}) }

  if (value.type === CIRCUIT_PART) {
    if (typeof value.circuit !== 'string' || !circuitIds.has(value.circuit)) {
      fail(t('{what} stands for a circuit that is not in the file.', { what }))
    }
    return { id, type: CIRCUIT_PART, params: {}, delay: 1, pos, rotation, ...flipped, circuit: value.circuit }
  }
  if (value.type === TEXT_PART) {
    if (typeof value.text !== 'string' || value.text.trim() === '') {
      fail(t('{what} is a text label with nothing written on it.', { what }))
    }
    return { id, type: TEXT_PART, params: textStyleParams(value.params, what), delay: 1, pos, rotation: 0, text: value.text }
  }
  if (value.type === NET_PART) {
    if (label === undefined) fail(t('{what} is a net label with no name.', { what }))
    return { id, type: NET_PART, params: {}, delay: 1, pos, rotation, ...flipped, label }
  }
  if (value.type === FRAME_PART) {
    if (typeof value.text !== 'string' || value.text.trim() === '') fail(t('{what} is a frame with no title.', { what }))
    const size = pointOf(value.size, what)
    if (size.x <= 0 || size.y <= 0) fail(t('{what} is a frame with no size.', { what }))
    return { id, type: FRAME_PART, params: {}, delay: 1, pos, rotation: 0, text: value.text, size }
  }
  const machine = value.type === MACHINE_PART ? { machine: machineOf(value.machine, what) } : {}
  if (typeof value.type !== 'string' || !builtinComponents.has(value.type)) {
    fail(t('{what} has the unknown type "{type}".', { what, type: shown(String(value.type)) }))
  }
  const given = value.params ?? {}
  if (!isObject(given) || !Object.values(given).every((item) => typeof item === 'number')) {
    fail(t('{what} has parameters that are not numbers.', { what }))
  }
  let params: Readonly<Record<string, number>>
  try {
    params = resolveParams(builtinComponents.get(value.type), given as Record<string, number>)
  } catch (error) {
    fail(t('{what}: {problem}.', { what, problem: error instanceof Error ? error.message : t('invalid parameters') }))
  }
  let programmed = {}
  if (value.program !== undefined) {
    if (value.type !== 'rom' && value.type !== 'ram') fail(t('{what} has a program, which only a ROM or a RAM can have.', { what }))
    programmed = { program: programOf(value.program, what) }
  }
  return { id, type: value.type, params, delay, pos, rotation, ...flipped, ...named, ...keyed, ...machine, ...programmed }
}

function terminalOf(
  value: unknown,
  what: string,
  parts: ReadonlySet<string>,
  junctions: ReadonlySet<string>,
): FileTerminal {
  if (isObject(value) && value.kind === 'pin') {
    if (typeof value.component !== 'string' || !parts.has(value.component)) {
      fail(t('{what} ends on a part that is not in the circuit.', { what }))
    }
    if (typeof value.port !== 'string' || value.port === '') fail(t('{what} ends on no pin.', { what }))
    return { kind: 'pin', component: value.component, port: value.port }
  }
  if (isObject(value) && value.kind === 'junction') {
    if (typeof value.junction !== 'string' || !junctions.has(value.junction)) {
      fail(t('{what} ends on a junction that is not in the circuit.', { what }))
    }
    return { kind: 'junction', junction: value.junction }
  }
  return fail(t('{what} has an end that is neither a pin nor a junction.', { what }))
}

function viewOf(value: unknown): FileView | undefined {
  if (!isObject(value)) return undefined
  const { panX, panY, zoom } = value
  if (typeof panX !== 'number' || typeof panY !== 'number' || typeof zoom !== 'number') {
    return undefined
  }
  if (![panX, panY, zoom].every(Number.isFinite) || zoom <= 0) return undefined
  return { panX, panY, zoom }
}

function circuitOf(value: Json, id: string, circuitIds: ReadonlySet<string>): FileCircuit {
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  if (name === '') fail(t('Circuit {id} has no name.', { id }))
  const where = t('Circuit "{name}"', { name: shown(name) })
  const count = [value.components, value.junctions, value.wires]
    .map((list) => (Array.isArray(list) ? list.length : 0))
    .reduce((sum, length) => sum + length, 0)
  if (count > MAX_ITEMS) fail(t('{what} has more than {most} parts, junctions and wires.', { what: where, most: MAX_ITEMS }))

  const taken = new Set<string>()
  const claim = (itemId: string): void => {
    if (taken.has(itemId)) fail(t('{what}: the id {id} is used twice.', { what: where, id: itemId }))
    taken.add(itemId)
  }

  const components = listOf(value.components, t('{where}: the parts', { where })).map((item) =>
    componentOf(item, where, circuitIds),
  )
  for (const component of components) claim(component.id)
  const parts = new Set(taken)

  const junctions = listOf(value.junctions, t('{where}: the junctions', { where })).map((item): FileJunction => {
    const some = t('{where}: a junction', { where })
    if (!isObject(item)) fail(t('{what} is not an object.', { what: some }))
    const junctionId = idOf(item.id, some)
    return { id: junctionId, pos: pointOf(item.pos, t('{where}: junction {id}', { where, id: junctionId })) }
  })
  for (const junction of junctions) claim(junction.id)
  const junctionIds = new Set(junctions.map((junction) => junction.id))

  const wires = listOf(value.wires, t('{where}: the wires', { where })).map((item): FileWire => {
    const some = t('{where}: a wire', { where })
    if (!isObject(item)) fail(t('{what} is not an object.', { what: some }))
    const wireId = idOf(item.id, some)
    const what = t('{where}: wire {id}', { where, id: wireId })
    if (item.format !== undefined && !WIRE_FORMATS.includes(item.format as string)) {
      fail(t('{what} is written in a way this app does not know.', { what }))
    }
    if (item.color !== undefined && (!isWhole(item.color) || item.color < 1 || item.color > NET_COLORS)) {
      fail(t('{what} has a color that is not from 1 to {most}.', { what, most: NET_COLORS }))
    }
    return {
      id: wireId,
      from: terminalOf(item.from, what, parts, junctionIds),
      to: terminalOf(item.to, what, parts, junctionIds),
      ...(item.format === undefined ? {} : { format: item.format as FileWire['format'] }),
      ...(item.color === undefined ? {} : { color: item.color as number }),
    }
  })
  for (const wire of wires) claim(wire.id)

  let highest = 0
  for (const itemId of taken) {
    const number = Number(itemId.slice(1))
    if (Number.isInteger(number)) highest = Math.max(highest, number)
  }
  if (highest >= MAX_ID_NUMBER) {
    fail(t('{what} has an id with a number of {most} or more.', { what: where, most: MAX_ID_NUMBER }))
  }
  const nextId =
    isWhole(value.nextId) && value.nextId < MAX_ID_NUMBER
      ? Math.max(value.nextId, highest + 1)
      : highest + 1

  const inputs: Record<string, FileInput> = {}
  if (isObject(value.inputs)) {
    for (const [partId, digit] of Object.entries(value.inputs)) {
      if (parts.has(partId) && isFileInput(digit)) inputs[partId] = digit
    }
  }
  const steps: FileStep[] = []
  if (value.steps !== undefined) {
    const some = t('{where}: a step', { where })
    for (const item of listOf(value.steps, t('{where}: the steps', { where }))) {
      if (!isObject(item)) fail(t('{what} is not an object.', { what: some }))
      if (item.note !== undefined && typeof item.note !== 'string') {
        fail(t('{what} has a note that is not text.', { what: some }))
      }
      const shown: Record<string, FileInput> = {}
      if (isObject(item.inputs)) {
        for (const [partId, digit] of Object.entries(item.inputs)) {
          if (parts.has(partId) && isFileInput(digit)) shown[partId] = digit
        }
      }
      steps.push({ note: item.note ?? '', inputs: shown })
    }
  }
  if (value.tests !== undefined && typeof value.tests !== 'string') {
    fail(t('{where}: the test table is not text.', { where }))
  }
  if (typeof value.tests === 'string' && value.tests.length > MAX_TESTS_LENGTH) {
    fail(t('{where}: the test table is longer than {max} characters.', { where, max: MAX_TESTS_LENGTH }))
  }
  const tests = typeof value.tests === 'string' && value.tests !== '' ? value.tests : undefined
  if (value.challenge !== undefined && !isSafeId(value.challenge)) {
    fail(t('{where}: the challenge is not a name this app could give one.', { where }))
  }
  const challenge = typeof value.challenge === 'string' ? value.challenge : undefined
  const look = value.look === undefined ? undefined : chipLookOf(value.look, where)
  const library = value.library === undefined ? undefined : libraryMarkOf(value.library, where)
  const view = viewOf(value.view)
  return {
    id,
    name,
    nextId,
    components,
    junctions,
    wires,
    ...(view ? { view } : {}),
    ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
    ...(steps.length > 0 ? { steps } : {}),
    ...(tests ? { tests } : {}),
    ...(challenge ? { challenge } : {}),
    ...(look ? { look } : {}),
    ...(library ? { library } : {}),
  }
}

/** Where a circuit came from in the library, refused when it is not a mark this app could give. */
function libraryMarkOf(value: unknown, where: string): FileLibraryMark {
  const given = isObject(value) ? value : {}
  const { entry, version, origin } = given
  if (
    !isSafeId(entry) ||
    !isSafeId(origin) ||
    !Number.isInteger(version) ||
    (version as number) < 1 ||
    (version as number) > MAX_LIBRARY_VERSION
  ) {
    fail(t('{where}: the place of the circuit in the library is not one this app could give.', { where }))
  }
  return { entry, version: version as number, origin }
}

/** The look of a named circuit, refused when anything in it is not one this app could give. */
function chipLookOf(value: unknown, where: string): FileChipLook {
  const bad = (): never => fail(t('{where}: the look of the circuit is not one this app could give it.', { where }))
  if (!isObject(value)) bad()
  const given = value as Json
  const shape = given.shape
  if (shape !== undefined && shape !== 'box' && shape !== 'round' && shape !== 'notch') bad()
  const color = given.color
  if (color !== undefined && !(Number.isInteger(color) && (color as number) >= 1 && (color as number) <= NET_COLORS)) bad()
  const width = given.width
  if (
    width !== undefined &&
    !(Number.isInteger(width) && (width as number) % 2 === 0 && (width as number) >= MIN_CHIP_WIDTH && (width as number) <= MAX_CHIP_WIDTH)
  ) {
    bad()
  }
  const sides: Record<string, 'left' | 'right' | 'top' | 'bottom'> = {}
  if (given.sides !== undefined) {
    if (!isObject(given.sides) || Object.keys(given.sides).length > 512) bad()
    for (const [port, side] of Object.entries(given.sides as Json)) {
      if (!isSafeId(port) || (side !== 'left' && side !== 'right' && side !== 'top' && side !== 'bottom')) bad()
      sides[port] = side as 'left' | 'right' | 'top' | 'bottom'
    }
  }
  return {
    ...(shape !== undefined ? { shape: shape as FileChipLook['shape'] } : {}),
    ...(color !== undefined ? { color: color as number } : {}),
    ...(width !== undefined ? { width: width as number } : {}),
    ...(Object.keys(sides).length > 0 ? { sides } : {}),
  }
}

/**
 * Fails if a circuit has itself inside, directly or through others, or comes
 * to more than `MAX_FLAT_PARTS` parts once its named circuits are opened up:
 * a few circuits that each hold two of the one before grow twice as large
 * at every step.
 */
function checkNesting(circuits: readonly FileCircuit[]): void {
  const uses = new Map<string, string[]>()
  const names = new Map<string, string>()
  const partCount = new Map<string, number>()
  for (const circuit of circuits) {
    names.set(circuit.id, circuit.name)
    partCount.set(circuit.id, circuit.components.length)
    uses.set(
      circuit.id,
      circuit.components.flatMap((part) => (part.circuit === undefined ? [] : [part.circuit])),
    )
  }
  const size = new Map<string, number>()
  const open = new Set<string>()
  const visit = (id: string): number => {
    const known = size.get(id)
    if (known !== undefined) return known
    const name = shown(names.get(id) ?? id)
    if (open.has(id)) fail(t('Circuit "{name}" contains itself.', { name }))
    open.add(id)
    const used = uses.get(id) ?? []
    let parts = (partCount.get(id) ?? 0) - used.length
    for (const inner of used) parts += visit(inner)
    open.delete(id)
    if (parts > MAX_FLAT_PARTS) {
      fail(t('Circuit "{name}" comes to more than {most} parts with its circuits opened up.', { name, most: MAX_FLAT_PARTS }))
    }
    size.set(id, parts)
    return parts
  }
  for (const circuit of circuits) visit(circuit.id)
}

/**
 * Reads a project from the text of a file. Throws a `ProjectFileError`, with
 * a message meant for the user, when the text is not a project this version
 * can open.
 */
/**
 * How a text label is written, from its parameters: `size` 0 to
 * `MAX_TEXT_SIZE`, `bold` 1, `align` up to `MAX_TEXT_ALIGN` and `color`
 * up to `MAX_TEXT_COLOR`, each only when it is not the default.
 */
function textStyleParams(given: unknown, what: string): Record<string, number> {
  if (given === undefined) return {}
  if (typeof given !== 'object' || given === null || Array.isArray(given)) {
    fail(t('{what} has parameters that are not numbers.', { what }))
  }
  const params = given as Record<string, unknown>
  const style: Record<string, number> = {}
  for (const key of Object.keys(params)) {
    const value = params[key]
    if (key === 'size' && Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_TEXT_SIZE) {
      if (value !== 1) style.size = value as number
    } else if (key === 'bold' && (value === 0 || value === 1)) {
      if (value === 1) style.bold = 1
    } else if (key === 'align' && Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_TEXT_ALIGN) {
      if (value !== 0) style.align = value as number
    } else if (key === 'color' && Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_TEXT_COLOR) {
      if (value !== 0) style.color = value as number
    } else {
      fail(t('{what} is a text label with the unknown setting "{name}".', { what, name: shown(key) }))
    }
  }
  return style
}

export function parseProject(text: string): ProjectFile {
  if (text.length > MAX_FILE_LENGTH) {
    fail(t('The file is larger than {size} MB, more than a project can be.', { size: MAX_FILE_LENGTH / 1_000_000 }))
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    fail(t('This is not a Bitwise project: the file is not valid JSON.'))
  }
  if (!isObject(data) || data.format !== FILE_FORMAT) {
    fail(t('This is not a Bitwise project file.'))
  }
  const version = data.version
  if (!isWhole(version) || version < 1) fail(t('The project file has no valid format version.'))
  if (version > FILE_FORMAT_VERSION) {
    fail(
      t('This project was saved by a newer version of Bitwise (file format {version}). Update the app to open it.', {
        version,
      }),
    )
  }
  let current: Json = data
  for (let from = version; from < FILE_FORMAT_VERSION; from++) {
    const migrate = MIGRATIONS[from]
    if (!migrate) fail(t('File format {version} can no longer be opened.', { version: from }))
    current = migrate(current)
  }

  const items = listOf(current.circuits, t('The circuits'))
  if (items.length === 0) fail(t('The project file has no circuits.'))
  if (items.length > MAX_CIRCUITS) fail(t('The project has more than {most} circuits.', { most: MAX_CIRCUITS }))
  const ids = new Set<string>()
  for (const item of items) {
    if (!isObject(item)) fail(t('{what} is not an object.', { what: t('A circuit') }))
    const id = idOf(item.id, t('A circuit'))
    if (ids.has(id)) fail(t('The circuit id {id} is used twice.', { id }))
    ids.add(id)
  }
  const circuits = items.map((item) => circuitOf(item as Json, (item as Json).id as string, ids))
  checkNesting(circuits)

  return {
    settings: settingsOf(current.settings),
    circuits,
    active:
      typeof current.active === 'string' && ids.has(current.active)
        ? current.active
        : circuits[0].id,
  }
}

/** Writes a project as the text of a file. */
export function serializeProject(project: ProjectFile, pretty = false): string {
  const document = {
    format: FILE_FORMAT,
    version: FILE_FORMAT_VERSION,
    settings: project.settings,
    active: project.active,
    circuits: project.circuits,
  }
  return JSON.stringify(document, null, pretty ? 2 : undefined)
}
