import { MAX_WIDTH } from '../core/index.ts'
import { t } from '../i18n/index.ts'
import { addComponent, addNetLabel, addSubcircuit, addText, addWire, cleanText, emptyDoc, MAX_COORD, MAX_ITEMS, SUB_TYPE, terminalEnd } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import type { Point, Rotation } from './geometry.ts'
import { MAX_CIRCUITS } from './project.ts'
import { MAX_CIRCUIT_NAME, cleanCircuitName, subRefOf } from './subcircuit.ts'
import type { Circuit } from './subcircuit.ts'
import type { SubRef } from './symbols.ts'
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
 *
 * A circuit used inside another becomes a named circuit, its pins where
 * Logisim's look for it puts them (classic, Evolution or one drawn by hand).
 * A splitter becomes a splitter or a merger, by the side its value comes
 * from; when Logisim spreads the bits in a way one part cannot, it is made
 * of a splitter into single bits and a merger for each end.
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
  /** The pin gives a value to its wire. */
  readonly drives?: boolean
}

/** A Pin of a circuit: where it is and which way it faces, for the look of the circuit's uses. */
interface PortPin {
  readonly at: Point
  readonly facing: Facing
  readonly output: boolean
  readonly label: string
}

/** What a use of a circuit needs: the part that stands for it and its pins from the place of a use. */
interface SubLook {
  readonly ref: SubRef
  /** Where each pin of a use facing east is, from the place of the use, with the port it is. */
  readonly ports: readonly { readonly offset: Point; readonly port: string; readonly output: boolean }[]
  /** Which way the look's anchor faces; a use turns from there. */
  readonly facing: Facing
}

/** How a splitter spreads its bits: the bits of each end, lowest first. */
interface Spread {
  readonly width: number
  readonly ends: readonly (readonly number[])[]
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
  /** A text label, a net label, a splitter or a use of a circuit is placed by its own rules. */
  readonly special?: 'text' | 'net' | 'splitter' | 'sub'
  readonly text?: string
  /** A Pin of Logisim: a pin of the circuit when it is used inside another. */
  readonly port?: PortPin
  readonly spread?: Spread
  readonly sub?: SubRef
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
    // Logisim faces every pin east unless the file says otherwise.
    const port: PortPin = { at: loc, facing, output, label: label ?? '' }
    return output
      ? { type: 'output', params: { width }, label, rotation: OUTPUT_ROTATION[readFacing(attributes.get('facing'), 'west')], anchorPort: 'in', anchor: loc, pins: [{ at: loc, port: 'in' }], port }
      : { type: 'input', params: { width }, label, rotation: ROTATION[facing], anchorPort: 'out', anchor: loc, pins: [{ at: loc, port: 'out' }], port }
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

  if (library === '#Wiring' && name === 'Splitter') {
    const spread = readSpread(attributes, where)
    const ends = splitterEnds(attributes, facing, spread.ends.length, loc, where)
    return {
      type: 'splitter',
      params: {},
      rotation: ROTATION[facing],
      anchorPort: 'in',
      anchor: loc,
      pins: [{ at: loc, port: 'combined' }, ...ends.map((at, index) => ({ at, port: `end${index}` }))],
      special: 'splitter',
      spread,
    }
  }

  if (library === '#Base' && name === 'Text') {
    const text = cleanText(attributes.get('text'))
    if (!text) return null
    return { type: 'text', params: {}, rotation: 0, anchorPort: '', anchor: loc, pins: [], special: 'text', text }
  }

  return undefined
}

/** How a splitter spreads its bits: Logisim's even spread, then each `bitN` the file gives. */
function readSpread(attributes: Map<string, string>, where: string): Spread {
  const width = readNumber(attributes.get('incoming'), 2)
  const fanout = readNumber(attributes.get('fanout'), 2)
  if (!Number.isInteger(width) || width < 1 || width > MAX_WIDTH) {
    throw new LogisimError(t('{where} is {width} bits wide; at most {max} are read.', { where, width, max: MAX_WIDTH }))
  }
  if (!Number.isInteger(fanout) || fanout < 1 || fanout > 64) {
    throw new LogisimError(t('{where} has {count} ends, more than are read.', { where, count: fanout }))
  }
  // Even, in order, the first ends taking one bit more when the bits do not share out.
  const endOf: number[] = []
  if (fanout >= width) for (let bit = 0; bit < width; bit++) endOf.push(bit)
  else {
    const each = Math.floor(width / fanout)
    let extra = width % fanout
    for (let end = 0; end < fanout; end++) {
      const size = each + (extra > 0 ? 1 : 0)
      if (extra > 0) extra--
      for (let n = 0; n < size; n++) endOf.push(end)
    }
  }
  for (let bit = 0; bit < width; bit++) {
    const given = attributes.get(`bit${bit}`)
    if (given === undefined) continue
    const end = given === 'none' ? -1 : Number(given)
    if (!Number.isInteger(end) || end < -1 || end >= fanout) {
      throw new LogisimError(t('{where} sends a bit to an end it does not have.', { where }))
    }
    endOf[bit] = end
  }
  const ends: number[][] = Array.from({ length: fanout }, () => [])
  endOf.forEach((end, bit) => {
    if (end >= 0) ends[end].push(bit)
  })
  return { width, ends }
}

/** Where Logisim puts the ends of a splitter, from where its bus end is. */
function splitterEnds(attributes: Map<string, string>, facing: Facing, fanout: number, loc: Point, where: string): Point[] {
  const appear = attributes.get('appear') ?? 'left'
  const justify = appear === 'center' || appear === 'legacy' ? 0 : appear === 'right' ? 1 : appear === 'left' ? -1 : null
  const spacing = readNumber(attributes.get('spacing'), 1)
  if (justify === null || !Number.isInteger(spacing) || spacing < 1 || spacing > 9) {
    throw new LogisimError(t('{where} is drawn in a way that is not read.', { where }))
  }
  const gap = spacing * 10
  let first: Point
  let step: Point
  if (facing === 'north' || facing === 'south') {
    const m = facing === 'north' ? 1 : -1
    const x = justify === 0 ? gap * (Math.trunc((fanout + 1) / 2) - 1) : m * justify < 0 ? -10 : 10 + gap * (fanout - 1)
    first = { x, y: -m * 20 }
    step = { x: -gap, y: 0 }
  } else {
    const m = facing === 'west' ? -1 : 1
    const y = justify === 0 ? -gap * Math.trunc(fanout / 2) : m * justify > 0 ? 10 : -(10 + gap * (fanout - 1))
    first = { x: m * 20, y }
    step = { x: 0, y: gap }
  }
  return Array.from({ length: fanout }, (_, index) => ({ x: loc.x + first.x + step.x * index, y: loc.y + first.y + step.y * index }))
}

const FACINGS: readonly Facing[] = ['east', 'south', 'west', 'north']

/** Turns a point a quarter at a time, clockwise on the screen, as a part facing east turns to face south. */
function turnBy(point: Point, quarters: number): Point {
  return turn(point, FACINGS[((quarters % 4) + 4) % 4])
}

/** A use of a circuit: its pins where the look puts them, turned the way the use faces. */
function planUse(look: SubLook, attributes: Map<string, string>, loc: Point): Planned {
  const facing = readFacing(attributes.get('facing'), 'east')
  const quarters = (FACINGS.indexOf(facing) - FACINGS.indexOf(look.facing) + 4) % 4
  const pins = look.ports.map(({ offset, port, output }) => {
    const turned = turnBy(offset, quarters)
    return { at: { x: loc.x + turned.x, y: loc.y + turned.y }, port, drives: output }
  })
  return {
    type: SUB_TYPE,
    params: {},
    rotation: quarters as Rotation,
    anchorPort: pins[0]?.port ?? '',
    // The first pin lands where Logisim has it; the others are joined by wires wherever the symbol puts them.
    anchor: pins[0]?.at ?? loc,
    pins,
    special: 'sub',
    sub: look.ref,
  }
}

/** A place written "x,y", or null. */
function readPair(text: string | undefined): Point | null {
  const match = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*$/.exec(text ?? '')
  return match ? { x: Number(match[1]), y: Number(match[2]) } : null
}

/** The middle of a shape of a drawn look: Logisim 2.7 gives its corner and size, Evolution its middle. */
function lookPlace(element: XmlElement): Point | null {
  const x = Number(element.attributes.x)
  const y = Number(element.attributes.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  const width = Number(element.attributes.width ?? 0)
  const height = Number(element.attributes.height ?? 0)
  return { x: x + (Number.isFinite(width) ? width / 2 : 0), y: y + (Number.isFinite(height) ? height / 2 : 0) }
}

/**
 * Where the pins of a circuit sit on a use of it, from the use's place, by
 * the look Logisim gives it: one drawn by hand, Evolution's or the classic
 * box. The ports are the parts the Pins became.
 */
function lookOf(element: XmlElement, ref: SubRef, pins: readonly { pin: PortPin; id: string }[]): SubLook {
  const circuit = element.attributes.name ?? ''
  const where = t('The look of “{circuit}”', { circuit })
  const attributes = attributesOf(element)
  const appearance = attributes.get('appearance')
  const drawn = element.children.find((child) => child.name === 'appear')
  if (appearance === 'custom' || (appearance === undefined && drawn)) {
    const anchor = drawn?.children.find((child) => child.name === 'circ-anchor')
    const center = anchor ? lookPlace(anchor) : null
    if (!drawn || !anchor || !center) throw new LogisimError(t('{where} has no anchor, so its pins cannot be placed.', { where }))
    const ports = drawn.children
      .filter((child) => child.name === 'circ-port')
      .map((child) => {
        const at = readPair(child.attributes.pin)
        const place = lookPlace(child)
        const found = at && pins.find(({ pin }) => pin.at.x === at.x && pin.at.y === at.y)
        if (!found || !place) throw new LogisimError(t('{where} has a pin that is not in the circuit.', { where }))
        return { offset: { x: place.x - center.x, y: place.y - center.y }, port: found.id, output: found.pin.output }
      })
    return { ref, ports, facing: readFacing(anchor.attributes.facing, 'east') }
  }
  if (appearance === 'logisim_evolution') return evolutionLook(ref, pins, circuit, attributes.get('circuitnamedboxfixedsize') === 'true')
  if (appearance !== undefined && appearance !== 'classic') {
    throw new LogisimError(t('{where} is a look that is not read; give the circuit the classic or the Evolution look.', { where }))
  }
  return classicLook(ref, pins)
}

const byRow = (a: PortPin, b: PortPin): number => a.at.y - b.at.y || a.at.x - b.at.x
const byColumn = (a: PortPin, b: PortPin): number => a.at.x - b.at.x || a.at.y - b.at.y

/** Logisim's classic box: each Pin on the side it faces away from, ten apart, the anchor on the first of the east side. */
function classicLook(ref: SubRef, pins: readonly { pin: PortPin; id: string }[]): SubLook {
  const side = (facing: Facing) =>
    pins
      .filter(({ pin }) => FACINGS[(FACINGS.indexOf(pin.facing) + 2) % 4] === facing)
      .sort((a, b) => (facing === 'north' || facing === 'south' ? byColumn : byRow)(a.pin, b.pin))
  const [east, south, west, north] = FACINGS.map(side)
  const maxVert = Math.max(north.length, south.length)
  const maxHorz = Math.max(east.length, west.length)
  const offset = (facing: number, opposite: number, others: number): number => {
    const most = Math.max(facing, opposite)
    const first = most <= 1 ? (others === 0 ? 15 : 10) : most === 2 ? 10 : others === 0 ? 5 : 10
    return first + 10 * Math.trunc((most - facing) / 2)
  }
  const size = (most: number, others: number): number => (most < 3 ? 30 : others === 0 ? 10 * most : 10 * most + 10)
  const offsNorth = offset(north.length, south.length, maxHorz)
  const offsSouth = offset(south.length, north.length, maxHorz)
  const offsEast = offset(east.length, west.length, maxVert)
  const offsWest = offset(west.length, east.length, maxVert)
  const width = size(maxVert, maxHorz)
  const height = size(maxHorz, maxVert)
  const anchor =
    east.length > 0 ? { x: width, y: offsEast }
    : north.length > 0 ? { x: offsNorth, y: 0 }
    : west.length > 0 ? { x: 0, y: offsWest }
    : south.length > 0 ? { x: offsSouth, y: height }
    : { x: 0, y: 0 }
  const ports: SubLook['ports'][number][] = []
  const place = (list: typeof east, x: number, y: number, dx: number, dy: number): void => {
    list.forEach(({ pin, id }, index) => {
      ports.push({ offset: { x: x + dx * index - anchor.x, y: y + dy * index - anchor.y }, port: id, output: pin.output })
    })
  }
  place(west, 0, offsWest, 0, 10)
  place(east, width, offsEast, 0, 10)
  place(north, offsNorth, 0, 10, 0)
  place(south, offsSouth, height, 10, 0)
  return { ref, ports, facing: 'east' }
}

/** Logisim Evolution's box: inputs on the west, outputs on the east, twenty apart, as wide as its words. */
function evolutionLook(ref: SubRef, pins: readonly { pin: PortPin; id: string }[], circuit: string, fixed: boolean): SubLook {
  const CHAR = 8
  const west = pins.filter(({ pin }) => !pin.output).sort((a, b) => byRow(a.pin, b.pin))
  const east = pins.filter(({ pin }) => pin.output).sort((a, b) => byRow(a.pin, b.pin))
  const longest = (list: typeof west): number => Math.max(0, ...list.map(({ pin }) => pin.label.length * CHAR))
  const text = fixed ? 25 * CHAR : Math.max(longest(west) + longest(east) + 35, circuit.length * CHAR + 15)
  const width = Math.trunc(text / 10) * 10 + 20
  const step = 20
  const anchor = east.length > 0 ? { x: width, y: 10 } : west.length > 0 ? { x: 0, y: 10 } : { x: 0, y: 0 }
  const ports = [
    ...west.map(({ pin, id }, index) => ({ offset: { x: -anchor.x, y: 10 + step * index - anchor.y }, port: id, output: pin.output })),
    ...east.map(({ pin, id }, index) => ({ offset: { x: width - anchor.x, y: 10 + step * index - anchor.y }, port: id, output: pin.output })),
  ]
  return { ref, ports, facing: 'east' }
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

/** The drawing of one circuit of the file, with its Logisim Pins by the parts they became. */
function buildCircuit(
  element: XmlElement,
  libraries: ReadonlyMap<string, string>,
  evolution: boolean,
  looks: ReadonlyMap<string, SubLook>,
): { doc: CircuitDoc; ports: { pin: PortPin; id: string }[] } {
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
    if (lib === undefined && looks.has(name)) {
      planned.push(planUse(looks.get(name)!, attributesOf(child), loc))
      continue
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

  // A splitter of one bit is only a joint: its bus end and the ends with the bit are one node.
  for (const part of planned) {
    if (part.special !== 'splitter' || part.spread!.width !== 1) continue
    part.spread!.ends.forEach((bits, index) => {
      if (bits.length > 0) places.join(key(part.pins[index + 1].at), key(part.anchor))
    })
  }

  // A gate takes only the inputs something reaches; Logisim leaves the others out.
  const reached = new Map<string, number>()
  for (const point of touching) {
    const root = places.find(key(point))
    reached.set(root, (reached.get(root) ?? 0) + 1)
  }
  const used = (pin: PinAt): boolean => (reached.get(places.find(key(pin.at))) ?? 0) > 1 || points.has(key(pin.at))

  const directions = splitterDirections(planned, places, circuitName)

  let doc = emptyDoc()
  const nodes = new Map<string, Terminal[]>()
  const note = (place: Point, terminal: Terminal): void => {
    const root = places.find(key(place))
    nodes.set(root, [...(nodes.get(root) ?? []), terminal])
  }
  let links = 0
  /** Two pins of parts this reader adds between them, joined by a wire of their own. */
  const link = (a: Terminal, b: Terminal): void => {
    nodes.set(`link ${links++}`, [a, b])
  }
  const grid = (point: Point): Point => ({ x: Math.round(point.x / STEP), y: Math.round(point.y / STEP) })
  const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

  /** Adds a part so that its pin `port` lands on `at`, where Logisim has it. */
  const put = (type: string, params: Record<string, number>, rotation: Rotation, port: string, at: Point, options: { label?: string; sub?: SubRef } = {}): string => {
    const target = grid(at)
    const probe = options.sub
      ? addSubcircuit(emptyDoc(), options.sub, { x: 0, y: 0 }, { rotation })
      : addComponent(emptyDoc(), type, { x: 0, y: 0 }, { params, rotation })
    const end = port === '' ? undefined : terminalEnd(probe.doc, pin(probe.id, port))
    const pos = end ? { x: target.x - Math.round(end.pos.x), y: target.y - Math.round(end.pos.y) } : target
    if (Math.abs(pos.x) > MAX_COORD || Math.abs(pos.y) > MAX_COORD) {
      throw new LogisimError(t('“{circuit}” reaches further than a drawing can.', { circuit: circuitName }))
    }
    const added = options.sub
      ? addSubcircuit(doc, options.sub, pos, { rotation })
      : addComponent(doc, type, pos, { params, rotation, ...(options.label ? { label: options.label } : {}) })
    doc = added.doc
    return added.id
  }

  const ports: { pin: PortPin; id: string }[] = []
  for (const part of planned) {
    if (part.special === 'text') {
      doc = addText(doc, grid(part.anchor), part.text).doc
      continue
    }
    if (part.special === 'net') {
      const target = grid(part.anchor)
      if (Math.abs(target.x) > MAX_COORD || Math.abs(target.y) > MAX_COORD) {
        throw new LogisimError(t('“{circuit}” reaches further than a drawing can.', { circuit: circuitName }))
      }
      const added = addNetLabel(doc, target, part.label ?? '')
      doc = added.doc
      note(part.anchor, pin(added.id, NET_PIN))
      continue
    }
    if (part.special === 'splitter') {
      if (part.spread!.width > 1) buildSplitter(part, directions.get(part) ?? 'split')
      continue
    }
    if (part.special === 'sub') {
      const id = put(SUB_TYPE, {}, part.rotation, part.anchorPort, part.anchor, { sub: part.sub })
      for (const at of part.pins) note(at.at, pin(id, at.port))
      continue
    }
    let { type, params, pins } = part
    if (GATE_TYPES.has(type)) {
      const inputs = pins.filter((at) => at.port !== 'out' && used(at))
      if (inputs.length >= 2) {
        params = { ...params, inputs: inputs.length }
        pins = [pins[0], ...inputs.map((at, index) => ({ at: at.at, port: `in${index}` }))]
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
    const id = put(type, params, part.rotation, part.anchorPort, part.anchor, { label: part.label })
    for (const at of pins) note(at.at, pin(id, at.port))
    if (part.port) ports.push({ pin: part.port, id })
  }

  /**
   * A splitter as parts of the drawing: one splitter or merger when its ends
   * hold the bits in order, in groups the way ours are; otherwise a splitter
   * into single bits and a merger for each end of more than one, or the
   * other way round for a merger.
   */
  function buildSplitter(part: Planned, direction: 'split' | 'merge'): void {
    const { width, ends } = part.spread!
    const combined = part.anchor
    const endAt = (index: number): Point => part.pins[index + 1].at
    const turned = ((part.rotation + (direction === 'merge' ? 2 : 0)) % 4) as Rotation
    const each = evenGroups(part.spread!)
    if (each !== undefined) {
      const id = direction === 'split'
        ? put('split', { width, each }, turned, 'in', combined)
        : put('merge', { width, each }, turned, 'out', combined)
      note(combined, pin(id, direction === 'split' ? 'in' : 'out'))
      ends.forEach((_, index) => note(endAt(index), pin(id, `d${index}`)))
      return
    }
    if (direction === 'split') {
      const bits = put('split', { width, each: 1 }, turned, 'in', combined)
      note(combined, pin(bits, 'in'))
      ends.forEach((group, index) => {
        if (group.length === 1) note(endAt(index), pin(bits, `d${group[0]}`))
        else if (group.length > 1) {
          const join = put('merge', { width: group.length, each: 1 }, turned, 'out', endAt(index))
          note(endAt(index), pin(join, 'out'))
          group.forEach((bit, at) => link(pin(bits, `d${bit}`), pin(join, `d${at}`)))
        }
      })
    } else {
      const join = put('merge', { width, each: 1 }, turned, 'out', combined)
      note(combined, pin(join, 'out'))
      ends.forEach((group, index) => {
        if (group.length === 1) note(endAt(index), pin(join, `d${group[0]}`))
        else if (group.length > 1) {
          const apart = put('split', { width: group.length, each: 1 }, turned, 'in', endAt(index))
          note(endAt(index), pin(apart, 'in'))
          group.forEach((bit, at) => link(pin(apart, `d${at}`), pin(join, `d${bit}`)))
        }
      })
    }
  }

  for (const terminals of nodes.values()) {
    for (const terminal of terminals.slice(1)) {
      const wired = addWire(doc, terminals[0], terminal)
      if (wired) doc = wired.doc
    }
  }
  return { doc, ports }
}

/**
 * The size of each branch when one splitter of ours spreads the bits as
 * Logisim does: in order, every end but the last of one size. Undefined
 * when it takes more than one part.
 */
function evenGroups({ width, ends }: Spread): number | undefined {
  const each = ends[0]?.length ?? 0
  if (each === 0) return undefined
  let bit = 0
  for (const group of ends) {
    const size = Math.min(each, width - bit)
    if (size <= 0 || group.length !== size || group.some((value, index) => value !== bit + index)) return undefined
    bit += size
  }
  return bit === width ? each : undefined
}

/**
 * Which way each splitter passes values: from its bus end to its ends
 * ("split") or back ("merge"), by the side something drives. A splitter
 * driven from both sides is refused; one driven from neither splits.
 */
function splitterDirections(planned: readonly Planned[], places: Places, circuitName: string): Map<Planned, 'split' | 'merge'> {
  // Tunnels of one name are one node too, for what drives what.
  const named = new Places()
  const firstOf = new Map<string, string>()
  for (const part of planned) {
    if (part.special !== 'net') continue
    const root = places.find(key(part.anchor))
    const first = firstOf.get(part.label ?? '')
    if (first === undefined) firstOf.set(part.label ?? '', root)
    else named.join(root, first)
  }
  const nodeOf = (point: Point): string => named.find(places.find(key(point)))
  const driven = new Set<string>()
  for (const part of planned) {
    if (part.special === 'splitter' || part.special === 'text' || part.special === 'net') continue
    for (const pin of part.pins) {
      if (pin.drives ?? (part.special !== 'sub' && pin.port === 'out')) driven.add(nodeOf(pin.at))
    }
  }
  const splitters = planned.filter((part) => part.special === 'splitter' && part.spread!.width > 1)
  const directions = new Map<Planned, 'split' | 'merge'>()
  for (let changed = true; changed; ) {
    changed = false
    for (const part of splitters) {
      if (directions.has(part)) continue
      const ends = part.pins.slice(1).filter((_, index) => part.spread!.ends[index].length > 0)
      const fromBus = driven.has(nodeOf(part.anchor))
      const fromEnds = ends.some((pin) => driven.has(nodeOf(pin.at)))
      if (fromBus && fromEnds) {
        throw new LogisimError(t('A splitter at {place} in “{circuit}” is driven from both sides; that is not read.', { place: `(${part.anchor.x},${part.anchor.y})`, circuit: circuitName }))
      }
      if (fromBus) {
        directions.set(part, 'split')
        for (const pin of ends) driven.add(nodeOf(pin.at))
        changed = true
      } else if (fromEnds) {
        directions.set(part, 'merge')
        driven.add(nodeOf(part.anchor))
        changed = true
      }
    }
  }
  return directions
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
    const evolution = isEvolution(root.attributes.source)
    const main = root.children.find((child) => child.name === 'main')?.attributes.name
    const byName = new Map(elements.map((element) => [element.attributes.name ?? '', element]))
    // Names and ids in the order of the file, whatever order they are built in.
    const taken = new Set<string>()
    const names = new Map<XmlElement, { id: string; name: string }>()
    elements.forEach((element, index) => {
      const base = cleanCircuitName(element.attributes.name ?? '') ?? 'Circuit'
      let name = base
      for (let count = 2; taken.has(name); count++) name = `${base.slice(0, MAX_CIRCUIT_NAME - 4)} ${count}`
      taken.add(name)
      names.set(element, { id: `k${nextCircuit + index}`, name })
    })
    // A circuit is built after every circuit it uses, so their looks are known.
    const looks = new Map<string, SubLook>()
    const built = new Map<XmlElement, Circuit>()
    const busy = new Set<XmlElement>()
    const build = (element: XmlElement): void => {
      if (built.has(element)) return
      if (busy.has(element)) {
        throw new LogisimError(t('“{circuit}” is used inside itself, through the circuits it uses.', { circuit: element.attributes.name ?? '' }))
      }
      busy.add(element)
      for (const child of element.children) {
        const inner = child.name === 'comp' && child.attributes.lib === undefined ? byName.get(child.attributes.name ?? '') : undefined
        if (inner) build(inner)
      }
      const { doc, ports } = buildCircuit(element, libraries, evolution, looks)
      const circuit: Circuit = { ...names.get(element)!, doc }
      looks.set(element.attributes.name ?? '', lookOf(element, subRefOf(circuit), ports))
      built.set(element, circuit)
      busy.delete(element)
    }
    for (const element of elements) build(element)
    const circuits = elements.map((element) => built.get(element)!)
    const top = circuits[Math.max(0, elements.findIndex((element) => element.attributes.name === main))].id
    return { circuits, top }
  } catch (error) {
    if (error instanceof LogisimError) return { problem: error.message }
    throw error
  }
}
