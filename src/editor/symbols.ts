import { branchWidths, builtinComponents, resolveParams } from '../core/index.ts'
import type { PortDirection } from '../core/index.ts'
import { DEFAULT_CHIP_WIDTH, chipWidth } from './chipLook.ts'
import type { ChipLook, PinSide } from './chipLook.ts'
import type { Point, Rect } from './geometry.ts'
import type { Machine } from './machine.ts'

/** A pin of a symbol, in the symbol's own unrotated coordinates. */
export interface PinGeometry {
  readonly name: string
  readonly direction: PortDirection
  /** The tip of the pin, where wires attach. Always on the grid. */
  readonly pos: Point
  /** Unit vector pointing away from the body. */
  readonly dir: Point
  /**
   * How far the pin's lead runs in from the tip to the body; 1 when left
   * out. The symbol does not draw it: the renderer does, under the body and
   * in the look of the wire on the pin, so a wire's color reaches the part.
   */
  readonly lead?: number
  /** The lead's line width as a multiple of the outline's; 1 when left out. */
  readonly weight?: number
}

/** Where the lead of `pin` meets the body. */
export function leadEnd(pin: PinGeometry): Point {
  const lead = pin.lead ?? 1
  return { x: pin.pos.x - lead * pin.dir.x, y: pin.pos.y - lead * pin.dir.y }
}

/**
 * How a component looks: where its pins are and how to draw it. A symbol
 * faces right: inputs on the left, outputs on the right, origin on the grid.
 */
export interface ComponentSymbol {
  readonly pins: readonly PinGeometry[]
  /** The area the symbol covers, pins included. */
  readonly bounds: Rect
  /**
   * Draws the symbol at the origin, without the leads of its pins. The
   * caller draws those first, then sets the stroke style, fill style and
   * line width. `lamps`, when given, are the colors a body may be tinted with.
   */
  draw(ctx: CanvasRenderingContext2D, lamps?: readonly string[]): void
  /** Writing on the body. The renderer keeps it upright when the part turns. */
  readonly label?: SymbolLabel
  /** A patch that shows a live value: the face of a switch, a lamp. */
  readonly face?: SymbolFace
  /** More writing on the body, such as the pin names of a named circuit. */
  readonly notes?: readonly SymbolLabel[]
  /** Where a number display writes the number that reaches it. */
  readonly readout?: SymbolReadout
  /**
   * The same part drawn as an IEC box ("&", "≥1", "=1", "1"), for a gate
   * that has one. Pins and bounds are shared, so a drawing does not move
   * when the user changes the style; only the leads differ.
   */
  readonly iec?: {
    draw(ctx: CanvasRenderingContext2D): void
    readonly label: SymbolLabel
    lead(pin: PinGeometry): number
  }
}

/** How gates are drawn: American distinctive shapes or IEC rectangles. */
export type GateStyle = 'ansi' | 'iec'

const iecFaces = new WeakMap<ComponentSymbol, ComponentSymbol>()

/** `symbol` as it is drawn in `style`: unchanged unless it has an IEC face. */
export function inStyle(symbol: ComponentSymbol, style: GateStyle | undefined): ComponentSymbol {
  if (style !== 'iec' || !symbol.iec) return symbol
  let face = iecFaces.get(symbol)
  if (!face) {
    const { iec } = symbol
    face = {
      ...symbol,
      draw: iec.draw,
      label: iec.label,
      pins: symbol.pins.map((pin) => ({ ...pin, lead: iec.lead(pin) })),
    }
    iecFaces.set(symbol, face)
  }
  return face
}

/**
 * An IEC box from `x0` to `x1`, `half` above and below the middle, with
 * input leads from `inX` to its left side, an output lead to `outX`, and a
 * bubble on the output when `inverted`.
 */
function iecBox(
  half: number,
  x0: number,
  x1: number,
  inX: number,
  outX: number,
  inverted: boolean,
  text: string,
): NonNullable<ComponentSymbol['iec']> {
  return {
    label: { text, pos: { x: (x0 + x1) / 2, y: half > 1.5 ? -half + 0.9 : 0 }, size: 0.9 },
    lead: (pin) => (pin.direction === 'in' ? x0 - inX : outX - (inverted ? x1 + 2 * BUBBLE_RADIUS : x1)),
    draw(ctx) {
      ctx.beginPath()
      ctx.rect(x0, -half, x1 - x0, 2 * half)
      ctx.fill()
      ctx.stroke()

      if (inverted) {
        ctx.beginPath()
        ctx.arc(x1 + BUBBLE_RADIUS, 0, BUBBLE_RADIUS, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    },
  }
}

/** What an IEC box says for each family of gate. */
const IEC_TEXT = { and: '&', or: '≥1', xor: '=1' } as const

export interface SymbolReadout {
  /**
   * How the digits are shown: as a number with its decimal value (the
   * default), as seven segments lit by their pins (`segments`, the pins in
   * the order a to g and the point), or as one character in seven segments
   * (`character`, the value of a bus), as lines of text from the part's
   * screen (`screen`, from `digits`, the top left, `size` the height of a
   * line), or as a grid of lamps, one row per pin (`matrix`).
   */
  readonly kind?: 'number' | 'segments' | 'character' | 'screen' | 'matrix'
  /** The pins that carry the digits, least significant first. */
  readonly pins: readonly string[]
  /** The middle of the digits, written in the circuit's radix. */
  readonly digits: Point
  /** The middle of the same number written in decimal, smaller. */
  readonly decimal: Point
  /** Height of the digits, in grid units. */
  readonly size: number
}

/** The type of a part that stands for a named circuit. */
export const SUB_TYPE = 'circuit'

/** The type of a part that is only writing on the canvas. */
export const TEXT_TYPE = 'text'

/** What a new text label says. */
export const DEFAULT_TEXT = 'Text'

/**
 * The type of a frame: a titled rectangle around part of the drawing. It
 * is not part of the circuit, and what lies inside it moves with it.
 */
export const FRAME_TYPE = 'frame'

/** The title of a new frame. */
export const DEFAULT_FRAME = 'Frame'

/** The size of a frame put down from the palette, in grid units. */
export const FRAME_SIZE = { x: 16, y: 10 } as const

/** Height of the band along the top of a frame that holds its title. */
export const FRAME_TITLE = 1.6

/**
 * The type of a net label: a tag with one pin and a name. Tags with the
 * same name in one circuit are one node, with no wire drawn between them.
 * The name is the part's `label`.
 */
export const NET_TYPE = 'net'

/** The one pin of a net label. */
export const NET_PIN = 'net'

/** Height of the name written on a net label. */
const NET_SIZE = 0.72

/**
 * Heights of the writing of a text label, in grid units, by its `size`
 * parameter: small, normal (the default), large and a heading.
 */
export const TEXT_SIZES = [0.7, 0.95, 1.4, 2] as const
/** The size a text label has when it says none. */
export const NORMAL_TEXT = 1

/**
 * Where a text label's writing sits on its point: around it, starting from
 * it, or ending on it. The canvas never turns, so left and right are the
 * screen's. The parameter `align` is the index, kept only when not 0.
 */
export const TEXT_ALIGNS = ['center', 'left', 'right'] as const
export type TextAlign = (typeof TEXT_ALIGNS)[number]

/** The colors a text label can take besides the ink: the lamps' colors, 1 to this. */
export const TEXT_COLORS = 5

/** How a text label is written. */
export interface TextStyle {
  /** An index of `TEXT_SIZES`. */
  readonly size: number
  readonly bold: boolean
  readonly align: TextAlign
  /** 0 for the ink, else a lamp color, 1 to `TEXT_COLORS`. */
  readonly color: number
}

const inRange = (value: number | undefined, top: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= top

/** How a text label is written, from its parameters; anything out of range reads as the default. */
export function textStyleOf(params: Readonly<Record<string, number>>): TextStyle {
  return {
    size: inRange(params.size, TEXT_SIZES.length - 1) ? params.size : NORMAL_TEXT,
    bold: params.bold === 1,
    align: inRange(params.align, TEXT_ALIGNS.length - 1) ? TEXT_ALIGNS[params.align] : 'center',
    color: inRange(params.color, TEXT_COLORS) ? params.color : 0,
  }
}

/** The parameters of a text label written in `style`: each only when it is not the default. */
export function textStyleParams(style: TextStyle): Record<string, number> {
  const align = TEXT_ALIGNS.indexOf(style.align)
  return {
    ...(style.size !== NORMAL_TEXT ? { size: style.size } : {}),
    ...(style.bold ? { bold: 1 } : {}),
    ...(align > 0 ? { align } : {}),
    ...(style.color > 0 ? { color: style.color } : {}),
  }
}

/** One pin of a named circuit, as a part that stands for it shows it. */
export interface SubPin {
  /** The port name: the id of the switch or output inside the circuit. */
  readonly port: string
  readonly label: string
}

/** What a part that stands for a named circuit knows about that circuit. */
export interface SubRef {
  /** Id of the circuit. */
  readonly circuit: string
  readonly name: string
  readonly inputs: readonly SubPin[]
  readonly outputs: readonly SubPin[]
  /** How the circuit asked to be drawn, if it did (`chipLook.ts`). */
  readonly look?: ChipLook
}

export interface SymbolLabel {
  readonly text: string
  /** A value written after the text, in the project's way of writing values. */
  readonly digit?: number
  readonly pos: Point
  /** Height of the writing, in grid units. */
  readonly size: number
  /** Drawn heavier than the rest, as a bold text label is. */
  readonly heavy?: boolean
  /** Written from `pos` to the right, or ending on it, rather than around it. */
  readonly align?: 'left' | 'right'
  /** A lamp color, 1 to `TEXT_COLORS`, instead of the outline's. */
  readonly color?: number
  /**
   * Set for a pin's name inside a box: `pos` is then on the box's edge, and
   * this is the way into the box (a unit vector). The drawing pushes the
   * writing in by as much as it needs, whatever its length and however the
   * part is turned, so no letter crosses the edge.
   */
  readonly inward?: Point
}

export interface SymbolFace {
  readonly shape: 'round' | 'square'
  readonly pos: Point
  /** Half the height of the patch, and half its width unless `wide` is set. */
  readonly reach: number
  /** Half the width of a patch that shows several digits. */
  readonly wide?: number
}

const LEFT: Point = { x: -1, y: 0 }
const RIGHT: Point = { x: 1, y: 0 }
const UP: Point = { x: 0, y: -1 }
const DOWN: Point = { x: 0, y: 1 }
/** Q with a bar over it: the mirrored output of a latch or flip-flop. */
const Q_BAR = 'Q\u0305'
const BUBBLE_RADIUS = 0.3

/**
 * Rows for n inputs, centred on 0 and one grid unit apart. An even count
 * skips the middle row, which is where the output sits.
 */
export function inputRows(count: number): number[] {
  const rows: number[] = []
  // "0 - half" instead of "-half" so a single row is 0 and never -0.
  if (count % 2 === 1) {
    const half = (count - 1) / 2
    for (let y = 0 - half; y <= half; y++) rows.push(y)
  } else {
    const half = count / 2
    for (let y = 0 - half; y <= half; y++) {
      if (y !== 0) rows.push(y)
    }
  }
  return rows
}

type GateShape = 'and' | 'or' | 'xor'

/** The lead of an output that is one unit from the body, or from its bubble. */
const outLead = (inverted: boolean): number => (inverted ? 1 - 2 * BUBBLE_RADIUS : 1)

function gateSymbol(shape: GateShape, inputs: number, inverted: boolean): ComponentSymbol {
  const rows = inputRows(inputs)
  const half = Math.max(1.5, rows[rows.length - 1] + 0.5)
  // Where the back of the body is at height y, so input leads end on it.
  const backX = (y: number): number => {
    if (shape === 'and') return -2
    const t = (1 - y / half) / 2
    return -2 + 1.6 * t * (1 - t) - (shape === 'xor' ? 0.5 : 0)
  }

  const pins: PinGeometry[] = rows.map((y, index) => ({
    name: `in${index}`,
    direction: 'in',
    pos: { x: -3, y },
    dir: LEFT,
    lead: backX(y) + 3,
  }))
  pins.push({ name: 'out', direction: 'out', pos: { x: 3, y: 0 }, dir: RIGHT, lead: outLead(inverted) })

  return {
    pins,
    bounds: { x0: -3, y0: -half, x1: 3, y1: half },
    iec: iecBox(half, -2, 2, -3, 3, inverted, IEC_TEXT[shape]),
    draw(ctx) {
      ctx.beginPath()
      if (shape === 'and') {
        ctx.moveTo(-2, -half)
        ctx.lineTo(0, -half)
        ctx.ellipse(0, 0, 2, half, 0, -Math.PI / 2, Math.PI / 2)
        ctx.lineTo(-2, half)
      } else {
        ctx.moveTo(-2, -half)
        ctx.quadraticCurveTo(0.7, -half, 2, 0)
        ctx.quadraticCurveTo(0.7, half, -2, half)
        ctx.quadraticCurveTo(-1.2, 0, -2, -half)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      if (shape === 'xor') {
        ctx.beginPath()
        ctx.moveTo(-2.5, half)
        ctx.quadraticCurveTo(-1.7, 0, -2.5, -half)
        ctx.stroke()
      }
      if (inverted) {
        ctx.beginPath()
        ctx.arc(2 + BUBBLE_RADIUS, 0, BUBBLE_RADIUS, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    },
  }
}

/** The triangle of a buffer, with a bubble on its tip for an inverter. */
function unarySymbol(inverted: boolean): ComponentSymbol {
  return {
    pins: [
      { name: 'in', direction: 'in', pos: { x: -2, y: 0 }, dir: LEFT },
      { name: 'out', direction: 'out', pos: { x: 2, y: 0 }, dir: RIGHT, lead: outLead(inverted) },
    ],
    bounds: { x0: -2, y0: -1, x1: 2, y1: 1 },
    iec: iecBox(1, -1, 1, -2, 2, inverted, '1'),
    draw(ctx) {

      ctx.beginPath()
      ctx.moveTo(-1, -1)
      ctx.lineTo(1, 0)
      ctx.lineTo(-1, 1)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      if (inverted) {
        ctx.beginPath()
        ctx.arc(1 + BUBBLE_RADIUS, 0, BUBBLE_RADIUS, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    },
  }
}

/**
 * Half the width of the body of a part that shows a value `width` digits
 * wide. A whole number, so the pin stays on the grid. 1 for a single digit.
 */
function busHalf(width: number): number {
  return width > 1 ? Math.max(2, Math.ceil(width * 0.27 + 0.6)) : 1
}

/**
 * A source set by hand: a square housing around a face that shows its value.
 * A switch has a square face, a push button a round one.
 */
function sourceSymbol(face: SymbolFace['shape'], width: number): ComponentSymbol {
  const half = busHalf(width)
  return {
    pins: [{ name: 'out', direction: 'out', pos: { x: half + 1, y: 0 }, dir: RIGHT }],
    bounds: { x0: 0 - half, y0: -1, x1: half + 1, y1: 1 },
    face: {
      shape: face,
      pos: { x: 0, y: 0 },
      reach: 0.64,
      ...(width > 1 ? { wide: half - 0.36 } : {}),
    },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(0 - half, -1, 2 * half, 2, 0.25)
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A constant: a tag pointing at its output, with the value on it. */
function constSymbol(width: number): ComponentSymbol {
  const half = busHalf(width)
  return {
    pins: [{ name: 'out', direction: 'out', pos: { x: half + 1, y: 0 }, dir: RIGHT }],
    bounds: { x0: 0 - half, y0: -1, x1: half + 1, y1: 1 },
    face: {
      shape: 'square',
      pos: { x: -0.25, y: 0 },
      reach: 0.5,
      ...(width > 1 ? { wide: half - 0.5 } : {}),
    },
    draw(ctx) {
      ctx.beginPath()
      ctx.moveTo(0 - half, -0.85)
      ctx.lineTo(half - 0.65, -0.85)
      ctx.lineTo(half, 0)
      ctx.lineTo(half - 0.65, 0.85)
      ctx.lineTo(0 - half, 0.85)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A lamp: a round body that takes the color of the value it is shown. */
function outputSymbol(width: number): ComponentSymbol {
  const half = busHalf(width)
  return {
    pins: [{ name: 'in', direction: 'in', pos: { x: 0 - half - 1, y: 0 }, dir: LEFT }],
    bounds: { x0: 0 - half - 1, y0: -1, x1: half, y1: 1 },
    face: {
      shape: 'round',
      pos: { x: 0, y: 0 },
      reach: 0.72,
      ...(width > 1 ? { wide: half - 0.28 } : {}),
    },
    draw(ctx) {
      ctx.beginPath()
      if (width > 1) ctx.roundRect(0 - half, -1, 2 * half, 2, 1)
      else ctx.arc(0, 0, 1, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    },
  }
}

/**
 * A splitter or a merger: a heavy bar with the bus on one side and its
 * branches on the other, each marked with the digits it carries. Branch 0,
 * the lowest digits, is on top.
 */
function busBarSymbol(width: number, each: number, split: boolean): ComponentSymbol {
  const sizes = branchWidths(width, each)
  const first = 0 - Math.floor((sizes.length - 1) / 2)
  const rows = sizes.map((_size, index) => first + index)
  const top = first - 0.6
  const bottom = rows[rows.length - 1] + 0.6
  const side = split ? 1 : -1
  const branches = rows.map((y, index): PinGeometry => ({
    name: `d${index}`,
    direction: split ? 'out' : 'in',
    pos: { x: 2 * side, y },
    dir: split ? RIGHT : LEFT,
    lead: 2,
  }))
  // The bus side is as heavy as the bar, and as a bus on the canvas.
  const bus: PinGeometry = split
    ? { name: 'in', direction: 'in', pos: { x: -2, y: 0 }, dir: LEFT, lead: 2, weight: 2.4 }
    : { name: 'out', direction: 'out', pos: { x: 2, y: 0 }, dir: RIGHT, lead: 2, weight: 2.4 }
  const pins = split ? [bus, ...branches] : [...branches, bus]

  return {
    pins,
    bounds: { x0: -2, y0: Math.min(top, -1), x1: 2, y1: Math.max(bottom, 1) },
    notes: rows.map((y, index): SymbolLabel => {
      const low = index * each
      const high = low + sizes[index] - 1
      return {
        text: high === low ? String(low) : `${high}:${low}`,
        pos: { x: 1.05 * side, y: y - 0.42 },
        size: 0.5,
      }
    }),
    draw(ctx) {
      // The bar is as heavy as a bus on the canvas.
      const plain = ctx.lineWidth
      ctx.lineWidth = plain * 2.4
      ctx.beginPath()
      ctx.moveTo(0, top)
      ctx.lineTo(0, bottom)
      ctx.stroke()
      ctx.lineWidth = plain
    },
  }
}

/**
 * A one-input gate with something written on it: a wide triangle for Shift,
 * a rounded bar for an IS detector.
 */
function taggedSymbol(shape: 'triangle' | 'bar', label: SymbolLabel): ComponentSymbol {
  const half = shape === 'triangle' ? 1.5 : 1
  return {
    pins: [
      { name: 'in', direction: 'in', pos: { x: -3, y: 0 }, dir: LEFT },
      { name: 'out', direction: 'out', pos: { x: 2, y: 0 }, dir: RIGHT },
    ],
    bounds: { x0: -3, y0: -half, x1: 2, y1: half },
    label,
    draw(ctx) {
      ctx.beginPath()
      if (shape === 'triangle') {
        ctx.moveTo(-2, -half)
        ctx.lineTo(1, 0)
        ctx.lineTo(-2, half)
        ctx.closePath()
      } else {
        ctx.roundRect(-2, -half, 3, 2 * half, half)
      }
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A gate with 2 to 8 inputs drawn as a rounded box with its operator on it. */
function operatorSymbol(inputs: number, operator: string): ComponentSymbol {
  const rows = inputRows(inputs)
  const half = Math.max(1.5, rows[rows.length - 1] + 0.5)
  const pins: PinGeometry[] = rows.map((y, index) => ({
    name: `in${index}`,
    direction: 'in',
    pos: { x: -3, y },
    dir: LEFT,
  }))
  pins.push({ name: 'out', direction: 'out', pos: { x: 3, y: 0 }, dir: RIGHT })

  return {
    pins,
    bounds: { x0: -3, y0: -half, x1: 3, y1: half },
    label: { text: operator, pos: { x: 0, y: 0 }, size: 1.5 },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-2, -half, 4, 2 * half, 0.6)
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A plain box for any component type that has no drawing of its own yet. */
function boxSymbol(type: string, params: Readonly<Record<string, number>>): ComponentSymbol {
  const def = builtinComponents.get(type)
  const ports = def.ports(resolveParams(def, params))
  const inputs = ports.filter((port) => port.direction === 'in')
  const outputs = ports.filter((port) => port.direction === 'out')
  const inRows = inputRows(Math.max(inputs.length, 1))
  const outRows = inputRows(Math.max(outputs.length, 1))
  const half = Math.max(1.5, inRows[inRows.length - 1] + 0.5, outRows[outRows.length - 1] + 0.5)

  const pins: PinGeometry[] = [
    ...inputs.map((port, index): PinGeometry => ({
      name: port.name,
      direction: 'in',
      pos: { x: -3, y: inRows[index] },
      dir: LEFT,
    })),
    ...outputs.map((port, index): PinGeometry => ({
      name: port.name,
      direction: 'out',
      pos: { x: 3, y: outRows[index] },
      dir: RIGHT,
    })),
  ]

  return {
    pins,
    bounds: { x0: -3, y0: -half, x1: 3, y1: half },
    draw(ctx) {
      ctx.beginPath()
      ctx.rect(-2, -half, 4, 2 * half)
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A clock: the housing of a source with a square wave on it. */
function clockSymbol(): ComponentSymbol {
  return {
    pins: [{ name: 'out', direction: 'out', pos: { x: 2, y: 0 }, dir: RIGHT }],
    bounds: { x0: -1, y0: -1, x1: 2, y1: 1 },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-1, -1, 2, 2, 0.25)
      ctx.fill()
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(-0.6, 0.35)
      ctx.lineTo(-0.3, 0.35)
      ctx.lineTo(-0.3, -0.35)
      ctx.lineTo(0.15, -0.35)
      ctx.lineTo(0.15, 0.35)
      ctx.lineTo(0.6, 0.35)
      ctx.stroke()
    },
  }
}

/** A cycling switch: the housing of a source with a staircase on it. */
function cycleSymbol(): ComponentSymbol {
  const clock = clockSymbol()
  return {
    pins: clock.pins,
    bounds: clock.bounds,
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-1, -1, 2, 2, 0.25)
      ctx.fill()
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(-0.65, 0.45)
      ctx.lineTo(-0.22, 0.45)
      ctx.lineTo(-0.22, 0)
      ctx.lineTo(0.22, 0)
      ctx.lineTo(0.22, -0.45)
      ctx.lineTo(0.65, -0.45)
      ctx.stroke()
    },
  }
}

/**
 * A part that turns a digit into bits or bits into a digit: a box with the
 * digit on one side and the bits on the other, each bit marked with what it
 * is worth. Bit 0 is on top, like the lowest digit of a number display.
 */
function converterSymbol(bits: number, toBits: boolean): ComponentSymbol {
  const rows = inputRows(bits)
  const half = Math.max(1.5, rows[rows.length - 1] + 0.5)
  const side = toBits ? 1 : -1
  const bitPins = rows.map((y, index): PinGeometry => ({
    name: `b${index}`,
    direction: toBits ? 'out' : 'in',
    pos: { x: 3 * side, y },
    dir: toBits ? RIGHT : LEFT,
  }))
  const digitPin: PinGeometry = toBits
    ? { name: 'in', direction: 'in', pos: { x: -3, y: 0 }, dir: LEFT }
    : { name: 'out', direction: 'out', pos: { x: 3, y: 0 }, dir: RIGHT }
  const pins = toBits ? [digitPin, ...bitPins] : [...bitPins, digitPin]

  return {
    pins,
    bounds: { x0: -3, y0: -half, x1: 3, y1: half },
    draw(ctx) {
      ctx.beginPath()
      ctx.rect(-2, -half, 4, 2 * half)
      ctx.fill()
      ctx.stroke()
    },
    label: { text: 'n', pos: { x: -1.25 * side, y: 0 }, size: 0.9 },
    notes: rows.map((y, index) => ({
      text: String(2 ** index),
      pos: { x: 1.4 * side, y },
      size: 0.6,
    })),
  }
}

/** One labelled pin on the left or right side of a memory part. */
interface SidePin {
  readonly name: string
  readonly text: string
  readonly y: number
  /** A clock input: marked with a small triangle instead of a name. */
  readonly clock?: boolean
}

/**
 * A latch or flip-flop: a box with its inputs on the left and Q and its
 * mirror on the right. A flip-flop also has Set on top and Reset below.
 */
function memorySymbol(inputs: readonly SidePin[], half: number, async: boolean): ComponentSymbol {
  const pins: PinGeometry[] = [
    ...inputs.map((pin): PinGeometry => ({
      name: pin.name,
      direction: 'in',
      pos: { x: -3, y: pin.y },
      dir: LEFT,
    })),
    { name: 'q', direction: 'out', pos: { x: 3, y: 1 - half }, dir: RIGHT },
    { name: 'nq', direction: 'out', pos: { x: 3, y: half - 1 }, dir: RIGHT },
  ]
  const notes: SymbolLabel[] = [
    ...inputs
      .filter((pin) => !pin.clock)
      .map((pin): SymbolLabel => ({ text: pin.text, pos: { x: -1.35, y: pin.y }, size: 0.72 })),
    { text: 'Q', pos: { x: 1.35, y: 1 - half }, size: 0.72 },
    { text: Q_BAR, pos: { x: 1.35, y: half - 1 }, size: 0.72 },
  ]
  if (async) {
    pins.push(
      { name: 'set', direction: 'in', pos: { x: 0, y: 0 - half - 1 }, dir: UP },
      { name: 'reset', direction: 'in', pos: { x: 0, y: half + 1 }, dir: DOWN },
    )
    notes.push(
      { text: 'S', pos: { x: 0, y: 0.62 - half }, size: 0.6 },
      { text: 'R', pos: { x: 0, y: half - 0.62 }, size: 0.6 },
    )
  }
  const reach = async ? half + 1 : half

  return {
    pins,
    notes,
    bounds: { x0: -3, y0: 0 - reach, x1: 3, y1: reach },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-2, 0 - half, 4, 2 * half, 0.3)
      ctx.fill()
      ctx.stroke()
      for (const pin of inputs) {
        if (!pin.clock) continue
        ctx.beginPath()
        ctx.moveTo(-2, pin.y - 0.45)
        ctx.lineTo(-1.3, pin.y)
        ctx.lineTo(-2, pin.y + 0.45)
        ctx.stroke()
      }
    },
  }
}

/** One pin of a block: its port, and what is written beside it. */
interface BlockPin {
  readonly name: string
  readonly text: string
  /** A clock input: marked with a small triangle instead of a name. */
  readonly clock?: boolean
  /** A pin that carries several digits, drawn as heavy as a bus. */
  readonly bus?: boolean
}

/** Rows for n pins, one grid unit apart, with row 0 in the middle or just above it. */
function blockRows(count: number): number[] {
  const first = 0 - Math.floor((count - 1) / 2)
  return Array.from({ length: count }, (_, index) => first + index)
}

/**
 * A larger part drawn as a box: its name on top, inputs down the left side,
 * outputs down the right, and the pins that steer it underneath.
 */
function blockSymbol(
  title: string,
  inputs: readonly BlockPin[],
  outputs: readonly BlockPin[],
  under: readonly BlockPin[] = [],
): ComponentSymbol {
  const inRows = blockRows(inputs.length)
  const outRows = blockRows(outputs.length)
  const rows = [...inRows, ...outRows, 0]
  // The name gets a strip of its own above the pin rows.
  const top = Math.min(...rows) - 2
  const bottom = Math.max(...rows) + 1
  const columns = under.length === 1 ? [0] : under.map((_pin, index) => 2 * index - (under.length - 1))

  // A pin that carries several digits has a lead as heavy as a bus.
  const heavy = (from: BlockPin): { weight?: number } => (from.bus ? { weight: 2.2 } : {})
  const placed: { readonly pin: PinGeometry; readonly from: BlockPin }[] = [
    ...inputs.map((from, index) => ({
      from,
      pin: { name: from.name, direction: 'in', pos: { x: -4, y: inRows[index] }, dir: LEFT, ...heavy(from) } as PinGeometry,
    })),
    ...outputs.map((from, index) => ({
      from,
      pin: { name: from.name, direction: 'out', pos: { x: 4, y: outRows[index] }, dir: RIGHT, ...heavy(from) } as PinGeometry,
    })),
    ...under.map((from, index) => ({
      from,
      pin: { name: from.name, direction: 'in', pos: { x: columns[index], y: bottom + 1 }, dir: DOWN, ...heavy(from) } as PinGeometry,
    })),
  ]
  const notes: SymbolLabel[] = [{ text: title, pos: { x: 0, y: top + 0.85 }, size: 0.74 }]
  for (const { pin, from } of placed) {
    if (from.clock || from.text === '') continue
    notes.push({
      text: from.text,
      pos: pin.dir === DOWN ? { x: pin.pos.x, y: bottom } : { x: 3 * pin.dir.x, y: pin.pos.y },
      size: 0.58,
      inward: { x: -pin.dir.x, y: -pin.dir.y },
    })
  }

  return {
    pins: placed.map((item) => item.pin),
    notes,
    bounds: { x0: -4, y0: top, x1: 4, y1: under.length > 0 ? bottom + 1 : bottom },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-3, top, 6, bottom - top, 0.3)
      ctx.fill()
      ctx.stroke()
      for (const { pin, from } of placed) {
        if (!from.clock) continue
        ctx.beginPath()
        ctx.moveTo(-3, pin.pos.y - 0.45)
        ctx.lineTo(-2.3, pin.pos.y)
        ctx.lineTo(-3, pin.pos.y + 0.45)
        ctx.stroke()
      }
    },
  }
}

/** Pins in0, in1, ... or out0, out1, ..., each with its number beside it. */
function numberedPins(name: string, count: number, bus: boolean): BlockPin[] {
  return Array.from({ length: count }, (_, index) => ({ name: `${name}${index}`, text: String(index), bus }))
}

/** The symbol of a larger part, or undefined for a type that is none. */
function largeSymbol(type: string, params: Readonly<Record<string, number>>): ComponentSymbol | undefined {
  const bus = (params.width ?? 1) > 1
  const select: BlockPin = { name: 'sel', text: 'Sel', bus: (params.select ?? 1) > 1 }
  switch (type) {
    case 'mux':
      return blockSymbol(
        'Mux',
        numberedPins('in', params.inputs, bus),
        [{ name: 'out', text: '', bus }],
        [select],
      )
    case 'demux':
      return blockSymbol(
        'Demux',
        [{ name: 'in', text: '', bus }],
        numberedPins('out', params.outputs, bus),
        [select],
      )
    case 'decoder':
      return blockSymbol('Decoder', [select], numberedPins('out', params.outputs, false))
    case 'adder':
      return blockSymbol(
        'Adder',
        [
          { name: 'a', text: 'A', bus },
          { name: 'b', text: 'B', bus },
          { name: 'cin', text: 'Cin' },
        ],
        [
          { name: 'sum', text: 'Sum', bus },
          { name: 'cout', text: 'Cout' },
        ],
      )
    case 'subtractor':
      return blockSymbol(
        'Subtract',
        [
          { name: 'a', text: 'A', bus },
          { name: 'b', text: 'B', bus },
          { name: 'bin', text: 'Bin' },
        ],
        [
          { name: 'diff', text: 'A−B', bus },
          { name: 'bout', text: 'Bout' },
        ],
      )
    case 'multiplier':
      return blockSymbol(
        'Multiply',
        [
          { name: 'a', text: 'A', bus },
          { name: 'b', text: 'B', bus },
        ],
        [{ name: 'p', text: 'A×B', bus: true }],
      )
    case 'alu':
      return blockSymbol(
        'ALU',
        [
          { name: 'a', text: 'A', bus },
          { name: 'b', text: 'B', bus },
        ],
        [
          { name: 'y', text: 'Y', bus },
          { name: 'zero', text: 'Zero' },
          { name: 'carry', text: 'Carry' },
        ],
        [{ name: 'op', text: 'Op', bus: (params.select ?? 1) > 1 }],
      )
    case 'shifter':
      return blockSymbol(
        params.rotate === 1 ? 'Rotate' : 'Shift',
        [{ name: 'in', text: params.left === 0 ? '>>' : '<<', bus }],
        [{ name: 'out', text: '', bus }],
        [{ name: 'amt', text: 'Amt', bus: (params.select ?? 1) > 1 }],
      )
    case 'compare':
      return blockSymbol(
        'Compare',
        [
          { name: 'a', text: 'A', bus },
          { name: 'b', text: 'B', bus },
        ],
        [
          { name: 'lt', text: 'A<B' },
          { name: 'eq', text: 'A=B' },
          { name: 'gt', text: 'A>B' },
        ],
      )
    case 'register':
      return blockSymbol(
        'Register',
        [
          { name: 'd', text: 'D', bus },
          { name: 'clk', text: '', clock: true },
          { name: 'en', text: 'En' },
        ],
        [{ name: 'q', text: 'Q', bus }],
        [{ name: 'reset', text: 'R' }],
      )
    case 'encoder':
      return blockSymbol(
        'Encoder',
        numberedPins('in', params.inputs, false),
        [
          { name: 'out', text: '', bus: (params.select ?? 1) > 1 },
          { name: 'valid', text: 'V' },
        ],
      )
    case 'extend':
      return blockSymbol(
        params.sign === 1 ? 'Sign ext' : 'Extend',
        [{ name: 'in', text: '', bus: (params.width ?? 4) > 1 }],
        [{ name: 'out', text: '', bus: (params.to ?? 8) > 1 }],
      )
    case 'random':
      return blockSymbol(
        'Random',
        [{ name: 'clk', text: '', clock: true }],
        [{ name: 'out', text: '', bus: (params.width ?? 4) > 1 }],
      )
    case 'shiftreg':
      return blockSymbol(
        'Shift',
        [
          { name: 'din', text: 'Din' },
          { name: 'clk', text: '', clock: true },
          { name: 'en', text: 'En' },
        ],
        [{ name: 'q', text: 'Q', bus }],
        [{ name: 'reset', text: 'R' }],
      )
    case 'counter':
      return blockSymbol(
        'Counter',
        [
          { name: 'clk', text: '', clock: true },
          { name: 'en', text: 'En' },
          { name: 'load', text: 'Load' },
          { name: 'd', text: 'D', bus },
        ],
        [
          { name: 'q', text: 'Q', bus },
          { name: 'co', text: 'Co' },
        ],
        [{ name: 'reset', text: 'R' }],
      )
    case 'rom':
      return blockSymbol(
        'ROM',
        [{ name: 'a', text: 'A', bus: (params.address ?? 1) > 1 }],
        [{ name: 'q', text: 'Q', bus }],
      )
    case 'ram':
      return blockSymbol(
        'RAM',
        [
          { name: 'a', text: 'A', bus: (params.address ?? 1) > 1 },
          { name: 'd', text: 'D', bus },
          { name: 'clk', text: '', clock: true },
        ],
        [{ name: 'q', text: 'Q', bus }],
        [{ name: 'we', text: 'WE' }],
      )
    case 'fsm':
      return machineSymbol(
        Array.from({ length: params.inputs ?? 0 }, (_, input) => `I${input}`),
        Array.from({ length: params.outputs ?? 0 }, (_, output) => `O${output}`),
      )
    default:
      return undefined
  }
}

/** A state machine: its inputs and the clock on the left, its outputs on the right, reset under it. */
function machineSymbol(inputs: readonly string[], outputs: readonly string[]): ComponentSymbol {
  return blockSymbol(
    'FSM',
    [...inputs.map((text, input) => ({ name: `in${input}`, text })), { name: 'clk', text: '', clock: true }],
    outputs.map((text, output) => ({ name: `out${output}`, text })),
    [{ name: 'reset', text: 'R' }],
  )
}

const CLOCK_PIN = { name: 'clk', text: '', clock: true } as const

/**
 * A number display: a screen with one input per digit down its left side,
 * the least significant on top.
 */
function displaySymbol(digits: number): ComponentSymbol {
  const first = 0 - Math.floor((digits - 1) / 2)
  const rows = Array.from({ length: digits }, (_, index) => first + index)
  const top = Math.min(first - 1, -2)
  const bottom = Math.max(rows[rows.length - 1] + 1, 2)
  const middle = (top + bottom) / 2
  const pins: PinGeometry[] = rows.map((y, index) => ({
    name: `in${index}`,
    direction: 'in',
    pos: { x: -4, y },
    dir: LEFT,
  }))

  return {
    pins,
    bounds: { x0: -4, y0: top, x1: 4, y1: bottom },
    notes: rows.map((y, index): SymbolLabel => ({
      text: String(index),
      pos: { x: -2.55, y },
      size: 0.5,
    })),
    readout: {
      pins: pins.map((pin) => pin.name),
      digits: { x: 1, y: middle - 0.4 },
      decimal: { x: 1, y: middle + 0.85 },
      size: 1.15,
    },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-3, top, 7, bottom - top, 0.3)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-2.1, top)
      ctx.lineTo(-2.1, bottom)
      ctx.stroke()
    },
  }
}

/**
 * A seven-segment display: its eight inputs, a to g and the point, down the
 * left side, and the segments on the face.
 */
function segmentsSymbol(): ComponentSymbol {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp']
  const pins: PinGeometry[] = names.map((name, index) => ({
    name,
    direction: 'in',
    pos: { x: -3, y: index - 4 },
    dir: LEFT,
  }))
  return {
    pins,
    bounds: { x0: -3, y0: -5, x1: 3, y1: 4 },
    notes: names.map((name, index): SymbolLabel => ({
      text: name === 'dp' ? '.' : name,
      pos: { x: -1.55, y: index - 4 },
      size: 0.5,
    })),
    readout: { kind: 'segments', pins: names, digits: { x: 0.4, y: -0.5 }, decimal: { x: 0, y: 0 }, size: 5 },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-2, -5, 5, 9, 0.3)
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A digit display: one bus in, its value as a character in seven segments. */
function characterSymbol(width: number): ComponentSymbol {
  return {
    pins: [{ name: 'in', direction: 'in', pos: { x: -3, y: 0 }, dir: LEFT, weight: width > 1 ? 2 : 1 }],
    bounds: { x0: -3, y0: -3, x1: 2, y1: 3 },
    readout: { kind: 'character', pins: ['in'], digits: { x: 0, y: 0 }, decimal: { x: 0, y: 0 }, size: 4.6 },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-2, -3, 4, 6, 0.3)
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A tri-state buffer: a buffer with its enable coming in from below. */
function triStateSymbol(width: number): ComponentSymbol {
  const weight = width > 1 ? 2 : 1
  return {
    pins: [
      { name: 'in', direction: 'in', pos: { x: -2, y: 0 }, dir: LEFT, weight },
      { name: 'out', direction: 'out', pos: { x: 2, y: 0 }, dir: RIGHT, weight },
      { name: 'en', direction: 'in', pos: { x: 0, y: 2 }, dir: DOWN, lead: 1.5 },
    ],
    bounds: { x0: -2, y0: -1, x1: 2, y1: 2 },
    draw(ctx) {
      ctx.beginPath()
      ctx.moveTo(-1, -1)
      ctx.lineTo(1, 0)
      ctx.lineTo(-1, 1)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    },
  }
}

/** A pull resistor: a resistor in the line, and a stub to the top rail or to ground. */
function pullSymbol(width: number, up: boolean): ComponentSymbol {
  const weight = width > 1 ? 2 : 1
  return {
    pins: [
      { name: 'in', direction: 'in', pos: { x: -2, y: 0 }, dir: LEFT, weight },
      { name: 'out', direction: 'out', pos: { x: 2, y: 0 }, dir: RIGHT, weight },
    ],
    bounds: { x0: -2, y0: -1.5, x1: 2, y1: 1.5 },
    draw(ctx) {
      ctx.beginPath()
      ctx.moveTo(-1, 0)
      ctx.lineTo(1, 0)
      ctx.stroke()
      // The resistor, on the stub that runs to the rail.
      const toward = up ? -1 : 1
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, 0.25 * toward)
      for (let i = 0; i < 4; i++) ctx.lineTo(i % 2 === 0 ? 0.3 : -0.3, (0.35 + 0.17 * i) * toward)
      ctx.lineTo(0, 1.05 * toward)
      ctx.stroke()
      ctx.beginPath()
      if (up) {
        ctx.moveTo(-0.45, -1.1)
        ctx.lineTo(0.45, -1.1)
      } else {
        ctx.moveTo(-0.45, 1.1)
        ctx.lineTo(0.45, 1.1)
        ctx.moveTo(-0.25, 1.3)
        ctx.lineTo(0.25, 1.3)
      }
      ctx.stroke()
    },
  }
}

/** A text terminal: a screen of a few lines, its data and controls on the left. */
function terminalSymbol(width: number): ComponentSymbol {
  const inputs: { name: string; text: string; clock?: boolean }[] = [
    { name: 'data', text: 'D' },
    { name: 'clk', text: '', clock: true },
    { name: 'we', text: 'WE' },
    { name: 'clear', text: 'Clr' },
  ]
  return {
    pins: inputs.map((pin, index): PinGeometry => ({
      name: pin.name,
      direction: 'in',
      pos: { x: -9, y: index * 2 - 3 },
      dir: LEFT,
      ...(pin.name === 'data' && width > 1 ? { weight: 2 } : {}),
    })),
    bounds: { x0: -9, y0: -5, x1: 9, y1: 5 },
    notes: inputs.map((pin, index): SymbolLabel => ({ text: pin.text, pos: { x: -6.9, y: index * 2 - 3 }, size: 0.55 })),
    readout: { kind: 'screen', pins: [], digits: { x: -5.4, y: -3.6 }, decimal: { x: 0, y: 0 }, size: 1.25 },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-8, -5, 17, 10, 0.3)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.roundRect(-5.8, -4.3, 14.1, 8.6, 0.2)
      ctx.stroke()
    },
  }
}

/** A keyboard: what waits in it written across, the clock and Read in, the data out. */
function keyboardSymbol(width: number): ComponentSymbol {
  return {
    pins: [
      { name: 'clk', direction: 'in', pos: { x: -7, y: -1 }, dir: LEFT },
      { name: 'read', direction: 'in', pos: { x: -7, y: 1 }, dir: LEFT },
      { name: 'data', direction: 'out', pos: { x: 7, y: -1 }, dir: RIGHT, ...(width > 1 ? { weight: 2 } : {}) },
      { name: 'avail', direction: 'out', pos: { x: 7, y: 1 }, dir: RIGHT },
    ],
    bounds: { x0: -7, y0: -3, x1: 7, y1: 3 },
    notes: [
      { text: 'Keyboard', pos: { x: 0, y: -2 }, size: 0.7 },
      { text: 'Rd', pos: { x: -4.9, y: 1 }, size: 0.55 },
      { text: 'D', pos: { x: 5.1, y: -1 }, size: 0.55 },
      { text: 'Av', pos: { x: 5, y: 1 }, size: 0.55 },
    ],
    readout: { kind: 'screen', pins: [], digits: { x: -3.6, y: -0.2 }, decimal: { x: 0, y: 0 }, size: 1.2 },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-6, -3, 12, 6, 0.3)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-6, -1.3)
      ctx.lineTo(6, -1.3)
      ctx.stroke()
    },
  }
}

/** A matrix of lamps, one row per input bus. */
function matrixSymbol(rows: number, cols: number): ComponentSymbol {
  const height = Math.max(rows, 2)
  const top = 0 - Math.floor(height / 2)
  const pins: PinGeometry[] = Array.from({ length: rows }, (_, index) => ({
    name: `r${index}`,
    direction: 'in',
    pos: { x: -2, y: top + index },
    dir: LEFT,
    ...(cols > 1 ? { weight: 2 } : {}),
  }))
  return {
    pins,
    bounds: { x0: -2, y0: top - 1, x1: cols, y1: top + height },
    readout: { kind: 'matrix', pins: pins.map((pin) => pin.name), digits: { x: 0, y: top }, decimal: { x: 0, y: 0 }, size: 1 },
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(-1, top - 1, cols + 1, height + 1, 0.3)
      ctx.fill()
      ctx.stroke()
    },
  }
}

function buildSymbol(type: string, params: Readonly<Record<string, number>>): ComponentSymbol {
  switch (type) {
    case 'clock':
      return clockSymbol()
    case 'cycle':
      return cycleSymbol()
    case 'tobits':
      return converterSymbol(params.bits, true)
    case 'frombits':
      return converterSymbol(params.bits, false)
    case 'sr':
      return memorySymbol(
        [
          { name: 's', text: 'S', y: -1 },
          { name: 'r', text: 'R', y: 1 },
        ],
        2,
        false,
      )
    case 'dff':
      return memorySymbol([{ name: 'd', text: 'D', y: -1 }, { ...CLOCK_PIN, y: 1 }], 2, true)
    case 'tff':
      return memorySymbol([{ name: 't', text: 'T', y: -1 }, { ...CLOCK_PIN, y: 1 }], 2, true)
    case 'jkff':
      return memorySymbol(
        [
          { name: 'j', text: 'J', y: -2 },
          { ...CLOCK_PIN, y: 0 },
          { name: 'k', text: 'K', y: 2 },
        ],
        3,
        true,
      )
    case 'display':
      return displaySymbol(params.digits)
    case 'seg7':
      return segmentsSymbol()
    case 'terminal':
      return terminalSymbol(params.width ?? 7)
    case 'keyboard':
      return keyboardSymbol(params.width ?? 7)
    case 'matrix':
      return matrixSymbol(params.rows ?? 5, params.cols ?? 5)
    case 'digit':
      return characterSymbol(params.width ?? 4)
    case 'tristate':
      return triStateSymbol(params.width ?? 1)
    case 'pull':
      return pullSymbol(params.width ?? 1, (params.up ?? 1) === 1)
    case 'dlatch':
      return memorySymbol(
        [
          { name: 'd', text: 'D', y: -1 },
          { name: 'en', text: 'EN', y: 1 },
        ],
        2,
        false,
      )
    case 'and':
      return gateSymbol('and', params.inputs, false)
    case 'nand':
      return gateSymbol('and', params.inputs, true)
    case 'or':
      return gateSymbol('or', params.inputs, false)
    case 'nor':
      return gateSymbol('or', params.inputs, true)
    case 'xor':
      return gateSymbol('xor', params.inputs, false)
    case 'xnor':
      return gateSymbol('xor', params.inputs, true)
    case 'not':
      return unarySymbol(true)
    case 'buffer':
      return unarySymbol(false)
    case 'shift':
      return taggedSymbol('triangle', {
        text: `+${params.by}`,
        pos: { x: -1.1, y: 0 },
        size: 0.85,
      })
    case 'is':
      return taggedSymbol('bar', {
        text: '=',
        digit: params.match,
        pos: { x: -0.5, y: 0 },
        size: 0.95,
      })
    case 'add':
      return operatorSymbol(params.inputs, '+')
    case 'mul':
      return operatorSymbol(params.inputs, '×')
    case 'table':
      return operatorSymbol(params.inputs, 'f')
    case 'input':
      return sourceSymbol('square', params.width ?? 1)
    case 'button':
      return sourceSymbol('round', params.width ?? 1)
    case 'const':
      return constSymbol(params.width ?? 1)
    case 'output':
      return outputSymbol(params.width ?? 1)
    case 'split':
      return busBarSymbol(params.width, params.each, true)
    case 'merge':
      return busBarSymbol(params.width, params.each, false)
    default:
      return largeSymbol(type, params) ?? boxSymbol(type, params)
  }
}

/** Shortens writing that would not fit, marking the cut. */
function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/**
 * A named circuit used as a part: a box with the circuit's name in a band
 * on top, by default its inputs down the left side and its outputs down the
 * right. Its look (`chipLook.ts`) can move pins to any side, widen the box,
 * round or notch it and tint the band.
 */
function chipSymbol(sub: SubRef): ComponentSymbol {
  const look = sub.look ?? {}
  const sideOf = (pin: SubPin, out: boolean): PinSide => look.sides?.[pin.port] ?? (out ? 'right' : 'left')
  const all = [
    ...sub.inputs.map((pin) => ({ pin, out: false })),
    ...sub.outputs.map((pin) => ({ pin, out: true })),
  ]
  const on = (side: PinSide) => all.filter(({ pin, out }) => sideOf(pin, out) === side)
  const left = on('left')
  const right = on('right')
  const above = on('top')
  const below = on('bottom')

  const leftRows = inputRows(Math.max(left.length, 1))
  const rightRows = inputRows(Math.max(right.length, 1))
  const half = Math.max(1, leftRows[leftRows.length - 1], rightRows[rightRows.length - 1]) + 0.5
  // Pins above and below stand two units apart, so their names fit.
  const across = Math.max(above.length, below.length)
  const width = Math.max(chipWidth(look.width ?? DEFAULT_CHIP_WIDTH), 2 * across)
  const side = width / 2
  // The name gets a band of its own above the pin rows, and a row of pins
  // on top a little more room under it.
  const band = 1.5
  const top = 0 - half - band - (above.length > 0 ? 1 : 0)
  const bottom = below.length > 0 ? half + 0.5 + 1 : half
  const columns = (count: number): number[] => Array.from({ length: count }, (_, i) => 2 * i - (count - 1))

  const pins: PinGeometry[] = []
  const notes: SymbolLabel[] = [{ text: clip(sub.name, Math.max(6, Math.floor(width * 1.75))), pos: { x: 0, y: top + 0.8 }, size: 0.78 }]
  const nameMax = Math.max(3, Math.floor(width * 0.65))
  const add = (list: typeof all, at: (index: number) => Point, dir: Point, note: (index: number) => Point, max: number): void => {
    list.forEach(({ pin, out }, index) => {
      pins.push({ name: pin.port, direction: out ? 'out' : 'in', pos: at(index), dir })
      notes.push({ text: clip(pin.label, max), pos: note(index), size: 0.6 })
    })
  }
  add(left, (i) => ({ x: -side - 1, y: leftRows[i] }), LEFT, (i) => ({ x: -side + 1.1, y: leftRows[i] }), nameMax)
  add(right, (i) => ({ x: side + 1, y: rightRows[i] }), RIGHT, (i) => ({ x: side - 1.1, y: rightRows[i] }), nameMax)
  const topColumns = columns(above.length)
  add(above, (i) => ({ x: topColumns[i], y: top - 1 }), UP, (i) => ({ x: topColumns[i], y: top + band + 0.55 }), 3)
  const bottomColumns = columns(below.length)
  add(below, (i) => ({ x: bottomColumns[i], y: bottom + 1 }), DOWN, (i) => ({ x: bottomColumns[i], y: bottom - 0.55 }), 3)

  const notch = Math.min(0.7, side / 3)
  // A pin in the middle of the top edge leaves no room for the notch.
  const notched = look.shape === 'notch' && above.length % 2 === 0
  const corner = look.shape === 'notch' ? 0 : look.shape === 'round' ? Math.min(1.2, side / 2) : 0.3
  // The top edge, from the left side at `y` round to the right side at `y`.
  const topEdge = (ctx: CanvasRenderingContext2D, y: number): void => {
    ctx.moveTo(-side, y)
    if (corner > 0) ctx.arc(-side + corner, top + corner, corner, Math.PI, 1.5 * Math.PI)
    else ctx.lineTo(-side, top)
    if (notched) {
      // A chip in its package: a half-round notch on top.
      ctx.lineTo(-notch, top)
      ctx.arc(0, top, notch, Math.PI, 0, true)
    }
    if (corner > 0) {
      ctx.lineTo(side - corner, top)
      ctx.arc(side - corner, top + corner, corner, 1.5 * Math.PI, 2 * Math.PI)
    } else ctx.lineTo(side, top)
    ctx.lineTo(side, y)
  }
  const outline = (ctx: CanvasRenderingContext2D): void => {
    ctx.beginPath()
    topEdge(ctx, bottom - corner)
    if (corner > 0) {
      ctx.arc(side - corner, bottom - corner, corner, 0, 0.5 * Math.PI)
      ctx.lineTo(-side + corner, bottom)
      ctx.arc(-side + corner, bottom - corner, corner, 0.5 * Math.PI, Math.PI)
    } else {
      ctx.lineTo(side, bottom)
      ctx.lineTo(-side, bottom)
    }
    ctx.closePath()
  }
  return {
    pins,
    notes,
    bounds: {
      x0: left.length > 0 ? -side - 1 : -side,
      y0: above.length > 0 ? top - 1 : top,
      x1: right.length > 0 ? side + 1 : side,
      y1: below.length > 0 ? bottom + 1 : bottom,
    },
    draw(ctx, lamps) {
      outline(ctx)
      ctx.fill()
      const tint = look.color === undefined ? undefined : lamps?.[look.color - 1]
      if (tint) {
        ctx.save()
        ctx.beginPath()
        topEdge(ctx, top + band)
        ctx.closePath()
        ctx.globalAlpha = 0.3
        ctx.fillStyle = tint
        ctx.fill()
        ctx.restore()
      }
      outline(ctx)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-side, top + band)
      ctx.lineTo(side, top + band)
      ctx.stroke()
    },
  }
}

/**
 * A text label: writing with no pins. The box is a guess at the width of the
 * writing, wide enough to select and drag it by.
 */
function textSymbol(text: string, { size, bold, align, color }: TextStyle): ComponentSymbol {
  const height = TEXT_SIZES[size]
  const half = Math.max(1, Math.ceil((text.length * height * (bold ? 0.6 : 0.56)) / 2 + 0.3))
  const reach = Math.max(0.8, height * 0.75)
  // Writing that starts or ends on its point reaches the whole width one way.
  const x0 = align === 'left' ? -0.5 : align === 'right' ? 0.5 - 2 * half : -half
  return {
    pins: [],
    notes: [
      {
        text,
        pos: { x: 0, y: 0 },
        size: height,
        ...(bold ? { heavy: true } : {}),
        ...(align !== 'center' ? { align } : {}),
        ...(color > 0 ? { color } : {}),
      },
    ],
    bounds: { x0, y0: -reach, x1: x0 + 2 * half, y1: reach },
    draw() {},
  }
}

const texts = new Map<string, ComponentSymbol>()

/** A frame is drawn apart from the parts, below the wires, so its symbol only holds its box. */
function frameSymbol(width: number, height: number): ComponentSymbol {
  return { pins: [], bounds: { x0: 0, y0: 0, x1: width, y1: height }, draw() {} }
}

const frames = new Map<string, ComponentSymbol>()

/** A net label: a short lead from its pin to a flag that carries its name. */
function netSymbol(name: string): ComponentSymbol {
  const body = Math.max(2, Math.ceil(name.length * NET_SIZE * 0.62 + 0.8))
  const start = 1
  const end = start + body
  const tip = end + 0.7
  return {
    pins: [{ name: NET_PIN, direction: 'in', pos: { x: 0, y: 0 }, dir: LEFT, lead: start }],
    notes: [{ text: name, pos: { x: (start + end) / 2, y: 0 }, size: NET_SIZE }],
    bounds: { x0: 0, y0: -0.8, x1: tip, y1: 0.8 },
    draw(ctx) {
      ctx.beginPath()
      ctx.moveTo(start, -0.7)
      ctx.lineTo(end, -0.7)
      ctx.lineTo(tip, 0)
      ctx.lineTo(end, 0.7)
      ctx.lineTo(start, 0.7)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    },
  }
}

const nets = new Map<string, ComponentSymbol>()

const UNKNOWN_CIRCUIT: SubRef = { circuit: '', name: '?', inputs: [], outputs: [] }
const chips = new WeakMap<SubRef, ComponentSymbol>()
const machines = new WeakMap<Machine, ComponentSymbol>()

/** The symbol of a part of the drawing, whether built in or a named circuit. */
export function symbolOf(part: {
  readonly type: string
  readonly params: Readonly<Record<string, number>>
  readonly sub?: SubRef
  readonly text?: string
  readonly size?: Point
  readonly label?: string
  readonly machine?: Machine
}): ComponentSymbol {
  if (part.machine) {
    // Its pins are named after the machine's inputs and outputs.
    let symbol = machines.get(part.machine)
    if (!symbol) {
      symbol = machineSymbol(part.machine.inputs, part.machine.outputs)
      machines.set(part.machine, symbol)
    }
    return symbol
  }
  if (part.type === NET_TYPE) {
    // Only a palette icon or a ghost has no name yet; a placed label always has one.
    const name = part.label ?? 'N1'
    let symbol = nets.get(name)
    if (!symbol) {
      symbol = netSymbol(name)
      nets.set(name, symbol)
    }
    return symbol
  }
  if (part.type === FRAME_TYPE) {
    const { x, y } = part.size ?? FRAME_SIZE
    const key = `${x}x${y}`
    let symbol = frames.get(key)
    if (!symbol) {
      symbol = frameSymbol(x, y)
      frames.set(key, symbol)
    }
    return symbol
  }
  if (part.type === TEXT_TYPE) {
    const text = part.text ?? DEFAULT_TEXT
    const style = textStyleOf(part.params)
    const key = `${style.size}${style.bold ? 'b' : ''}${style.align}${style.color}|${text}`
    let symbol = texts.get(key)
    if (!symbol) {
      symbol = textSymbol(text, style)
      texts.set(key, symbol)
    }
    return symbol
  }
  if (part.type !== SUB_TYPE) return symbolFor(part.type, part.params)
  const sub = part.sub ?? UNKNOWN_CIRCUIT
  let symbol = chips.get(sub)
  if (!symbol) {
    symbol = chipSymbol(sub)
    chips.set(sub, symbol)
  }
  return symbol
}

const cache = new Map<string, ComponentSymbol>()
// A part's parameters are one object until they change, so most lookups
// skip writing out every parameter, of which a memory has hundreds.
const byParams = new WeakMap<object, Map<string, ComponentSymbol>>()

/** The symbol for a component type with the given (complete) parameters. */
export function symbolFor(
  type: string,
  params: Readonly<Record<string, number>>,
): ComponentSymbol {
  let known = byParams.get(params)
  const hit = known?.get(type)
  if (hit) return hit
  const key = `${type}:${JSON.stringify(params)}`
  let symbol = cache.get(key)
  if (!symbol) {
    symbol = buildSymbol(type, params)
    cache.set(key, symbol)
  }
  if (!known) {
    known = new Map()
    byParams.set(params, known)
  }
  known.set(type, symbol)
  return symbol
}
