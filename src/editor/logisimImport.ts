import { MAX_WIDTH } from '../core/index.ts'
import { t } from '../i18n/index.ts'
import { addComponent, addNetLabel, addText, addWire, cleanText, emptyDoc, MAX_COORD, MAX_ITEMS, terminalEnd } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import type { Point, Rotation } from './geometry.ts'
import { MAX_CIRCUITS } from './project.ts'
import { MAX_CIRCUIT_NAME, cleanCircuitName } from './subcircuit.ts'
import type { Circuit } from './subcircuit.ts'
import { NET_PIN } from './symbols.ts'
import { XmlError, parseXml } from './xml.ts'
import type { XmlElement } from './xml.ts'

/*
 * Reading a Logisim file (.circ, from Logisim 2.7 or Logisim Evolution) into
 * circuits of a project, at radix 2. Each circuit of the file becomes one,
 * its parts where they stood and its wires routed again. Logisim joins
 * pins by where they touch, so the places of pins are worked out the way
 * Logisim lays them out. What is not read is refused with its circuit and
 * place, never skipped.
 */

/** What reading a Logisim file gives: its circuits, the main one first in `top`. */
export interface LogisimBuilt {
  readonly circuits: readonly Circuit[]
  readonly top: string
}

export interface LogisimProblem {
  readonly problem: string
}

/** Pixels of Logisim to one grid unit. */
const STEP = 10

type Facing = 'east' | 'south' | 'west' | 'north'

/** A pin of a part as Logisim places it, before the drawing has it. */
interface PinAt {
  readonly at: Point
  readonly port: string
}

/** A part to add, with the pin whose place it is set by. */
interface Planned {
  readonly type: string
  readonly params: Record<string, number>
  readonly label?: string
  readonly rotation: Rotation
  /** The pin that sits at `anchor` in Logisim. */
  readonly anchorPort: string
  readonly anchor: Point
  readonly pins: PinAt[]
  /** A text label or a net label is placed by its own rules. */
  readonly special?: 'text' | 'net'
  readonly text?: string
}

class LogisimError extends Error {}

const GATES: Readonly<Record<string, string>> = {
  'AND Gate': 'and',
  'OR Gate': 'or',
  'NAND Gate': 'nand',
  'NOR Gate': 'nor',
  'XOR Gate': 'xor',
  'XNOR Gate': 'xnor',
}

const GATE_TYPES: ReadonlySet<string> = new Set(Object.values(GATES))

/** Turns a point given for a part facing east to where it is for `facing`. */
function turn(point: Point, facing: Facing): Point {
  switch (facing) {
    case 'east':
      return point
    case 'south':
      return { x: -point.y, y: point.x }
    case 'west':
      return { x: -point.x, y: -point.y }
    case 'north':
      return { x: point.y, y: -point.x }
  }
}

const ROTATION: Readonly<Record<Facing, Rotation>> = { east: 0, south: 1, west: 2, north: 3 }
/** An output pin points the other way round from the drawing's output part. */
const OUTPUT_ROTATION: Readonly<Record<Facing, Rotation>> = { west: 0, north: 1, east: 2, south: 3 }

function readPoint(text: string | undefined): Point | null {
  const match = /^\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/.exec(text ?? '')
  return match ? { x: Number(match[1]), y: Number(match[2]) } : null
}

const key = (point: Point): string => `${point.x},${point.y}`

/**
 * Where Logisim puts input `index` of a gate facing east, from its output:
 * `AbstractGate.getInputOffset` of Logisim, written again.
 */
export function gateInputOffset(inputs: number, size: number, index: number, extra: number): Point {
  let start: number
  let step: number
  let lowerEven: number
  if (inputs <= 3) {
    if (size < 40) [start, step, lowerEven] = [-5, 10, 10]
    else if (size < 60 || inputs <= 2) [start, step, lowerEven] = [-10, 20, 20]
    else [start, step, lowerEven] = [-15, 30, 30]
  } else if (inputs === 4 && size >= 60) [start, step, lowerEven] = [-5, 20, 0]
  else [start, step, lowerEven] = [-5, 10, 10]
  let dy: number
  if (inputs % 2 === 1) dy = start * (inputs - 1) + step * index
  else {
    dy = start * inputs + step * index
    if (index >= inputs / 2) dy += lowerEven
  }
  return { x: -(size + extra), y: dy }
}

function attributesOf(element: XmlElement): Map<string, string> {
  const attributes = new Map<string, string>()
  for (const child of element.children) {
    if (child.name === 'a' && child.attributes.name !== undefined) {
      attributes.set(child.attributes.name, child.attributes.val ?? child.text)
    }
  }
  return attributes
}

function readNumber(text: string | undefined, fallback: number): number {
  if (text === undefined) return fallback
  const value = text.startsWith('0x') ? parseInt(text.slice(2), 16) : Number(text)
  return Number.isFinite(value) ? value : fallback
}

function readFacing(text: string | undefined, fallback: Facing): Facing {
  return text === 'east' || text === 'west' || text === 'north' || text === 'south' ? text : fallback
}

function readWidth(attributes: Map<string, string>, where: string): number {
  const width = readNumber(attributes.get('width'), 1)
  if (!Number.isInteger(width) || width < 1 || width > MAX_WIDTH) {
    throw new LogisimError(t('{where} is {width} bits wide; at most {max} are read.', { where, width, max: MAX_WIDTH }))
  }
  return width
}

/**
 * The part a component of the file becomes, with its pins where Logisim
 * has them: undefined for one this app does not read, null for one that
 * adds nothing (an empty text). `points` holds every place a wire ends, for the parts whose
 * size differs between versions of Logisim.
 */
function plan(
  element: XmlElement,
  library: string,
  loc: Point,
  evolution: boolean,
  points: ReadonlySet<string>,
  where: string,
): Planned | null | undefined {
  const name = element.attributes.name ?? ''
  const attributes = attributesOf(element)
  const facing = readFacing(attributes.get('facing'), 'east')
  const at = (offset: Point): Point => {
    const turned = turn(offset, facing)
    return { x: loc.x + turned.x, y: loc.y + turned.y }
  }
  const label = attributes.get('label')?.trim() || undefined

  if (library === '#Gates' && Object.hasOwn(GATES, name)) {
    const type = GATES[name]
    const inputs = readNumber(attributes.get('inputs'), evolution ? 2 : 5)
    if (!Number.isInteger(inputs) || inputs < 1 || inputs > 32) {
      throw new LogisimError(t('{where} has {count} inputs, more than are read.', { where, count: inputs }))
    }
    for (let index = 0; index < inputs; index++) {
      if (attributes.get(`negate${index}`) === 'true') {
        throw new LogisimError(t('{where} turns an input over; inputs turned over are not read.', { where }))
      }
    }
    const size = readNumber(attributes.get('size'), 50)
    const extra = (type.startsWith('x') ? 10 : 0) + (type === 'nand' || type === 'nor' || type === 'xnor' ? 10 : 0)
    const pins: PinAt[] = [{ at: loc, port: 'out' }]
    for (let index = 0; index < inputs; index++) {
      pins.push({ at: at(gateInputOffset(inputs, size, index, extra)), port: `in${index}` })
    }
    const params = { inputs, width: readWidth(attributes, where) }
    return { type, params, label, rotation: ROTATION[facing], anchorPort: 'out', anchor: loc, pins }
  }

  if (library === '#Gates' && (name === 'NOT Gate' || name === 'Buffer')) {
    // The input is 20 or 30 behind the output, by version and size: where a wire ends.
    const near = [30, 20, 40, 10].map((back) => at({ x: -back, y: 0 }))
    const input = near.find((point) => points.has(key(point))) ?? near[0]
    return {
      type: name === 'NOT Gate' ? 'not' : 'buffer',
      params: { width: readWidth(attributes, where) },
      label,
      rotation: ROTATION[facing],
      anchorPort: 'out',
      anchor: loc,
      pins: [
        { at: loc, port: 'out' },
        { at: input, port: 'in' },
      ],
    }
  }

  if ((library === '#Wiring' || library === '#Base') && name === 'Pin') {
    const width = readWidth(attributes, where)
    const output = attributes.get('output') === 'true' || attributes.get('type') === 'output'
    return output
      ? { type: 'output', params: { width }, label, rotation: OUTPUT_ROTATION[readFacing(attributes.get('facing'), 'west')], anchorPort: 'in', anchor: loc, pins: [{ at: loc, port: 'in' }] }
      : { type: 'input', params: { width }, label, rotation: ROTATION[facing], anchorPort: 'out', anchor: loc, pins: [{ at: loc, port: 'out' }] }
  }

  if (library === '#Wiring' && name === 'Probe') {
    const probeFacing = readFacing(attributes.get('facing'), 'west')
    return { type: 'output', params: {}, label, rotation: OUTPUT_ROTATION[probeFacing], anchorPort: 'in', anchor: loc, pins: [{ at: loc, port: 'in' }] }
  }

  if (library === '#Wiring' && name === 'Clock') {
    return { type: 'clock', params: {}, label, rotation: ROTATION[facing], anchorPort: 'out', anchor: loc, pins: [{ at: loc, port: 'out' }] }
  }

  if (library === '#Wiring' && (name === 'Constant' || name === 'Power' || name === 'Ground')) {
    const width = readWidth(attributes, where)
    const value = name === 'Constant' ? readNumber(attributes.get('value'), 1) : name === 'Power' ? 2 ** width - 1 : 0
    if (width > 1 || value > 1 || value < 0) {
      throw new LogisimError(t('{where} is a constant of more than one bit; only one bit is read.', { where }))
    }
    return { type: 'const', params: { value, width: 1 }, rotation: ROTATION[facing], anchorPort: 'out', anchor: loc, pins: [{ at: loc, port: 'out' }] }
  }

  if (library === '#Wiring' && name === 'Tunnel') {
    if (!label) throw new LogisimError(t('{where} is a tunnel with no name.', { where }))
    return { type: 'net', params: {}, label, rotation: 0, anchorPort: NET_PIN, anchor: loc, pins: [{ at: loc, port: NET_PIN }], special: 'net' }
  }

  if (library === '#I/O' && name === 'LED') {
    return { type: 'output', params: {}, label, rotation: OUTPUT_ROTATION[readFacing(attributes.get('facing'), 'west')], anchorPort: 'in', anchor: loc, pins: [{ at: loc, port: 'in' }] }
  }

  if (library === '#I/O' && name === 'Button') {
    return { type: 'button', params: {}, label, rotation: ROTATION[facing], anchorPort: 'out', anchor: loc, pins: [{ at: loc, port: 'out' }] }
  }

  if (library === '#Base' && name === 'Text') {
    const text = cleanText(attributes.get('text'))
    if (!text) return null
    return { type: 'text', params: {}, rotation: 0, anchorPort: '', anchor: loc, pins: [], special: 'text', text }
  }

  return undefined
}

/** Unions of places, for the wires that join them. */
class Places {
  private readonly parent = new Map<string, string>()
  find(place: string): string {
    let root = place
    while (this.parent.has(root) && this.parent.get(root) !== root) root = this.parent.get(root)!
    if (!this.parent.has(root)) this.parent.set(root, root)
    this.parent.set(place, root)
    return root
  }
  join(a: string, b: string): void {
    this.parent.set(this.find(a), this.find(b))
  }
}

interface Segment {
  readonly from: Point
  readonly to: Point
}

/** Whether `point` lies on the segment, between its ends. */
function onSegment(point: Point, { from, to }: Segment): boolean {
  if (from.x === to.x && point.x === from.x) return point.y > Math.min(from.y, to.y) && point.y < Math.max(from.y, to.y)
  if (from.y === to.y && point.y === from.y) return point.x > Math.min(from.x, to.x) && point.x < Math.max(from.x, to.x)
  return false
}

/** The drawing of one circuit of the file. */
function buildCircuit(element: XmlElement, libraries: ReadonlyMap<string, string>, evolution: boolean, circuitNames: ReadonlySet<string>): CircuitDoc {
  const circuitName = element.attributes.name ?? ''
  const segments: Segment[] = []
  const points = new Set<string>()
  for (const child of element.children) {
    if (child.name !== 'wire') continue
    const from = readPoint(child.attributes.from)
    const to = readPoint(child.attributes.to)
    if (!from || !to) throw new LogisimError(t('A wire of “{circuit}” has ends that cannot be read.', { circuit: circuitName }))
    segments.push({ from, to })
    points.add(key(from))
    points.add(key(to))
  }

  const planned: Planned[] = []
  for (const child of element.children) {
    if (child.name !== 'comp') continue
    const loc = readPoint(child.attributes.loc)
    const name = child.attributes.name ?? ''
    const where = t('“{part}” at {place} in “{circuit}”', { part: name, place: child.attributes.loc ?? '?', circuit: circuitName })
    if (!loc) throw new LogisimError(t('{where} has a place that cannot be read.', { where }))
    const lib = child.attributes.lib
    if (lib === undefined && circuitNames.has(name)) {
      throw new LogisimError(t('{where} uses one circuit inside another; that is not read yet. Build it again with a named circuit.', { where }))
    }
    const library = lib === undefined ? '' : (libraries.get(lib) ?? '')
    const part = plan(child, library, loc, evolution, points, where)
    if (part === undefined) throw new LogisimError(t('{where} is a part this app does not read from Logisim.', { where }))
    if (part !== null) planned.push(part)
    if (planned.length > MAX_ITEMS) throw new LogisimError(t('“{circuit}” has more parts than a drawing can hold.', { circuit: circuitName }))
  }

  // Which places are one node: the ends of each wire, and a place where a
  // wire or a pin touches the middle of another wire.
  const places = new Places()
  for (const { from, to } of segments) places.join(key(from), key(to))
  const touching = [...points].map((text) => {
    const [x, y] = text.split(',').map(Number)
    return { x, y }
  })
  for (const part of planned) for (const pin of part.pins) touching.push(pin.at)
  for (const point of touching) {
    for (const segment of segments) if (onSegment(point, segment)) places.join(key(point), key(segment.from))
  }

  // A gate takes only the inputs something reaches; Logisim leaves the others out.
  const reached = new Map<string, number>()
  for (const point of touching) {
    const root = places.find(key(point))
    reached.set(root, (reached.get(root) ?? 0) + 1)
  }
  const used = (pin: PinAt): boolean => (reached.get(places.find(key(pin.at))) ?? 0) > 1 || points.has(key(pin.at))

  let doc = emptyDoc()
  const nodes = new Map<string, Terminal[]>()
  const note = (place: Point, terminal: Terminal): void => {
    const root = places.find(key(place))
    nodes.set(root, [...(nodes.get(root) ?? []), terminal])
  }
  const grid = (point: Point): Point => ({ x: Math.round(point.x / STEP), y: Math.round(point.y / STEP) })

  for (const part of planned) {
    if (part.special === 'text') {
      doc = addText(doc, grid(part.anchor), part.text).doc
      continue
    }
    let { type, params, pins } = part
    if (GATE_TYPES.has(type)) {
      const inputs = pins.filter((pin) => pin.port !== 'out' && used(pin))
      if (inputs.length >= 2) {
        params = { ...params, inputs: inputs.length }
        pins = [pins[0], ...inputs.map((pin, index) => ({ at: pin.at, port: `in${index}` }))]
      } else if (inputs.length === 1) {
        // One input left: the gate passes it, or turns it over.
        type = type === 'and' || type === 'or' || type === 'xor' ? 'buffer' : 'not'
        params = { width: params.width }
        pins = [pins[0], { at: inputs[0].at, port: 'in' }]
      } else {
        params = { ...params, inputs: 2 }
        pins = pins.slice(0, 3)
      }
    }
    // Placed so the pin Logisim places it by lands where Logisim has it.
    const target = grid(part.anchor)
    let pos = target
    if (part.special !== 'net') {
      const probe = addComponent(emptyDoc(), type, { x: 0, y: 0 }, { params, rotation: part.rotation })
      const end = terminalEnd(probe.doc, { kind: 'pin', component: probe.id, port: part.anchorPort })
      if (end) pos = { x: target.x - Math.round(end.pos.x), y: target.y - Math.round(end.pos.y) }
    }
    if (Math.abs(pos.x) > MAX_COORD || Math.abs(pos.y) > MAX_COORD) {
      throw new LogisimError(t('“{circuit}” reaches further than a drawing can.', { circuit: circuitName }))
    }
    const added =
      part.special === 'net'
        ? addNetLabel(doc, pos, part.label ?? '')
        : addComponent(doc, type, pos, { params, rotation: part.rotation, ...(part.label ? { label: part.label } : {}) })
    doc = added.doc
    for (const pin of pins) note(pin.at, { kind: 'pin', component: added.id, port: pin.port })
  }

  for (const terminals of nodes.values()) {
    for (const terminal of terminals.slice(1)) {
      const wired = addWire(doc, terminals[0], terminal)
      if (wired) doc = wired.doc
    }
  }
  return doc
}

/** Whether a file names the Logisim that wrote it as Logisim Evolution (3.x and on). */
function isEvolution(source: string | undefined): boolean {
  return source !== undefined && !/^2\./.test(source)
}

/**
 * The circuits a Logisim file holds, or what is wrong with it. The ids of
 * the circuits start at `k{nextCircuit}`.
 */
export function logisimCircuits(text: string, nextCircuit = 1): LogisimBuilt | LogisimProblem {
  let root: XmlElement
  try {
    root = parseXml(text)
  } catch (error) {
    if (error instanceof XmlError) {
      const line = text.slice(0, error.offset).split('\n').length
      return { problem: t('This is not a Logisim file: its XML breaks at line {line}.', { line }) }
    }
    throw error
  }
  if (root.name !== 'project') return { problem: t('This is not a Logisim file: it holds no Logisim project.') }
  try {
    const libraries = new Map<string, string>()
    for (const child of root.children) {
      if (child.name === 'lib' && child.attributes.name !== undefined) libraries.set(child.attributes.name, child.attributes.desc ?? '')
    }
    const elements = root.children.filter((child) => child.name === 'circuit')
    if (elements.length === 0) return { problem: t('This Logisim file holds no circuit.') }
    if (elements.length > MAX_CIRCUITS) return { problem: t('A project holds at most {max} circuits, and this file has more.', { max: MAX_CIRCUITS }) }
    const names = new Set(elements.map((element) => element.attributes.name ?? ''))
    const evolution = isEvolution(root.attributes.source)
    const main = root.children.find((child) => child.name === 'main')?.attributes.name
    const taken = new Set<string>()
    const circuits: Circuit[] = []
    let top = ''
    let next = nextCircuit
    for (const element of elements) {
      const doc = buildCircuit(element, libraries, evolution, names)
      const base = cleanCircuitName(element.attributes.name ?? '') ?? 'Circuit'
      let name = base
      for (let count = 2; taken.has(name); count++) name = `${base.slice(0, MAX_CIRCUIT_NAME - 4)} ${count}`
      taken.add(name)
      const circuit: Circuit = { id: `k${next++}`, name, doc }
      if (element.attributes.name === main || top === '') top = circuit.id
      circuits.push(circuit)
    }
    return { circuits, top }
  } catch (error) {
    if (error instanceof LogisimError) return { problem: error.message }
    throw error
  }
}
