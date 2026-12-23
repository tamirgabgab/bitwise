import {
  X,
  builtinComponents,
  digitChar,
  filled,
  formatSignal,
  numberValue,
  resolveParams,
} from '../core/index.ts'
import type { Digit, Signal } from '../core/index.ts'
import { FRAME_TYPE, NET_TYPE, junctionDegrees, keyName, terminalKey } from './document.ts'
import type { BusFormat, CircuitDoc, DocComponent, SubRef } from './document.ts'
import { formatAt } from './busFormat.ts'
import { wireColors } from './netColor.ts'
import { placeRect } from './geometry.ts'
import type { Point, Rect, Rotation } from './geometry.ts'
import { FLOATING, type LiveValues, type WireValue } from './liveValues.ts'
import { DEFAULT_FRAME, FRAME_SIZE, FRAME_TITLE, inStyle, leadEnd, symbolOf } from './symbols.ts'
import type { ComponentSymbol, GateStyle, PinGeometry, SymbolFace, SymbolLabel, SymbolReadout } from './symbols.ts'
import type { CanvasTheme } from './theme.ts'
import { inkOn } from './valueStyle.ts'
import type { ValueStyle, WireLook } from './valueStyle.ts'
import type { ConeMarks } from './cone.ts'
import type { Guide } from './guides.ts'
import type { PinMarks } from './netMarks.ts'
import { UNIT } from './view.ts'
import type { View } from './view.ts'
import { wireBranches, wireHops, wirePath } from './wireLayout.ts'

/** Everything one frame shows. */
export interface Scene {
  readonly doc: CircuitDoc
  readonly selection: ReadonlySet<string>
  readonly view: View
  /** A pin, junction or wire point to ring, because a wire can attach there. */
  readonly highlight: Point | null
  /** The wires of the electrical node under the pointer, lit softly. */
  readonly hoverWires?: ReadonlySet<string>
  /** While a wire is drawn: the pins of its width, ringed, and those of another, dimmed. */
  readonly pins?: PinMarks
  /** The ends of the selected wire, each to be carried to another place: hollow handles. */
  readonly ends?: readonly Point[]
  /** Where the selected wire can be dragged by: the middle of each straight stretch. */
  readonly handles?: readonly Point[]
  /** The wire being drawn right now. */
  readonly wirePreview: readonly Point[] | null
  readonly marquee: Rect | null
  /**
   * A part being dragged in from the palette, and the wire it would go into
   * if it were dropped there.
   */
  readonly ghost: {
    readonly type: string
    readonly pos: Point
    /** Quarter turns it will land with. */
    readonly rotation?: Rotation
    readonly sub?: SubRef
    readonly onto?: string
  } | null
  /** The values of the running circuit, and how to show them. */
  readonly live: LiveValues
  readonly style: ValueStyle
  /** The parts a change is passing through at this tick, to be ringed. */
  readonly active: ReadonlySet<string>
  /** Where a breakpoint sits on a wire. */
  readonly marks: readonly Point[]
  /** The wave on a wire whose value just changed: how far it is, and which way it runs. */
  readonly pulse?: (wireId: string) => WirePulse | undefined
  /** The longest path through the circuit, to be marked, when the user asked for it. */
  readonly critical?: { readonly parts: ReadonlySet<string>; readonly wires: ReadonlySet<string> }
  /** Where the parts being dragged line up with the others. */
  readonly guides?: readonly Guide[]
  /**
   * The cone of influence of the selection, when the user asked for it:
   * what it drives is lit, what drives it is drawn as usual, and the rest
   * fades.
   */
  readonly cone?: ConeMarks
  /**
   * How busy each part was, from 0 to 1, for the heat map: a part is
   * tinted in amber, the busiest the deepest.
   */
  readonly heat?: ReadonlyMap<string, number>
  /** The parts the search found, ringed softly while it is open. */
  readonly found?: ReadonlySet<string>
  /** Writes the value of every wire of one digit beside it, as a bus's is. */
  readonly wireValues?: boolean
  /** Where a pin of the parts being carried lands on a pin it will join when let go. */
  readonly joins?: readonly Point[]
  /** The part under the mouse, not selected: outlined softly, so it is clear what a click takes. */
  readonly hoverPart?: string
  /** Inputs that need a wire and have none, each marked with a small hollow ring; never in a picture. */
  readonly openPins?: readonly Point[]
  /** Leave the grid out, as for a picture of the circuit. */
  readonly paper?: boolean
  /** How gates are drawn; ANSI shapes when left out. */
  readonly gates?: GateStyle
}

/** A wave on its way along a wire. */
export interface WirePulse {
  /** From 0, just started, to 1, gone. */
  readonly progress: number
  /** 1 from the first end of the wire to the second, -1 the other way, 0 unknown. */
  readonly direction: number
}

export const STROKE = 0.13
const WIRE_STROKE = 0.14
const PIN_DOT = 0.12
const CORNER_RADIUS = 0.4
/** How far a wire lifts over a wire of another net that it crosses. */
const HOP_RADIUS = 0.32

/** The least width of a locked part's padlock on the screen, in CSS pixels. */
const LOCK_MIN_PX = 10
const JUNCTION_DOT = 0.24
/** How strongly a part or wire outside the cone of influence is drawn. */
const FADED = 0.22
const FONT = '"IBM Plex Sans", system-ui, "Segoe UI", sans-serif'
/** Values are set in Plex Mono, falling back to Plex Sans (`--font-mono`). */
const VALUE_FONT = '"IBM Plex Mono", "IBM Plex Sans", system-ui, sans-serif'

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: CanvasTheme,
  view: View,
): void {
  let step = UNIT * view.zoom
  // Zoomed far out, every dot would turn the page grey: show every fifth.
  if (step < 9) step *= 5
  const size = view.zoom >= 1.5 ? 2 : 1.5
  const startX = ((view.panX % step) + step) % step
  const startY = ((view.panY % step) + step) % step
  ctx.fillStyle = theme.gridDot
  for (let x = startX; x < width; x += step) {
    for (let y = startY; y < height; y += step) {
      ctx.fillRect(x - size / 2, y - size / 2, size, size)
    }
  }
}

/**
 * Traces a wire with rounded corners. A rounded corner reads as one wire
 * turning, where a sharp one next to another wire can look like a crossing.
 */
function tracePath(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[],
  hops?: readonly Point[],
): void {
  ctx.beginPath()
  ctx.moveTo(points[0].x, points[0].y)
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i - 1]
    const corner = points[i]
    const after = points[i + 1]
    if (hops) traceHops(ctx, before, corner, hops)
    const room = Math.min(
      Math.hypot(corner.x - before.x, corner.y - before.y),
      Math.hypot(after.x - corner.x, after.y - corner.y),
    )
    ctx.arcTo(corner.x, corner.y, after.x, after.y, Math.min(CORNER_RADIUS, room / 2))
  }
  const last = points[points.length - 1]
  if (hops && points.length > 1) traceHops(ctx, points[points.length - 2], last, hops)
  ctx.lineTo(last.x, last.y)
}

/**
 * The hops on one level stretch of a wire, in the order the wire runs: up to
 * each, then half a circle over it, so a crossing never reads as a joint.
 */
function traceHops(ctx: CanvasRenderingContext2D, from: Point, to: Point, hops: readonly Point[]): void {
  if (from.y !== to.y || from.x === to.x) return
  const way = Math.sign(to.x - from.x)
  const low = Math.min(from.x, to.x)
  const high = Math.max(from.x, to.x)
  const here = hops
    .filter((hop) => hop.y === from.y && hop.x > low && hop.x < high)
    .sort((a, b) => (a.x - b.x) * way)
  for (const hop of here) {
    ctx.lineTo(hop.x - way * HOP_RADIUS, hop.y)
    // Over the top whichever way it runs: clockwise from the left, against the clock from the right.
    if (way > 0) ctx.arc(hop.x, hop.y, HOP_RADIUS, Math.PI, 2 * Math.PI)
    else ctx.arc(hop.x, hop.y, HOP_RADIUS, 0, Math.PI, true)
  }
}

function strokeWire(
  ctx: CanvasRenderingContext2D,
  path: readonly Point[],
  look: WireLook,
  hops?: readonly Point[],
): void {
  tracePath(ctx, path, hops)
  ctx.setLineDash(look.dash as number[])
  ctx.strokeStyle = look.color
  ctx.lineWidth = WIRE_STROKE * look.weight
  ctx.stroke()
  ctx.setLineDash([])
}

/**
 * The wave over a wire that just changed: a glow in the color of the new
 * value that fades, and gaps that run the way the value travels.
 */
function strokePulse(
  ctx: CanvasRenderingContext2D,
  path: readonly Point[],
  look: WireLook,
  pulse: WirePulse,
  theme: CanvasTheme,
  hops?: readonly Point[],
): void {
  const fade = 1 - pulse.progress
  ctx.globalAlpha = 0.4 * fade
  tracePath(ctx, path, hops)
  ctx.strokeStyle = look.color
  ctx.lineWidth = WIRE_STROKE * look.weight + 0.36
  ctx.stroke()
  if (pulse.direction !== 0) {
    ctx.globalAlpha = 0.85 * fade
    tracePath(ctx, path, hops)
    ctx.setLineDash([0.22, 0.9])
    ctx.lineDashOffset = -pulse.direction * pulse.progress * 3.36
    ctx.strokeStyle = theme.background
    ctx.lineWidth = WIRE_STROKE * look.weight * 0.5
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineDashOffset = 0
  }
  ctx.globalAlpha = 1
}

/** How the wire that carries `value` is stroked. */
function wireLook(style: ValueStyle, value: WireValue): WireLook {
  // Pins of different widths on one wire: a fault, shown like a conflict.
  if (value.mixed) return style.wire(X, true)
  if (value.signal.length > 1) return style.bus(value.signal, value.conflict)
  return style.wire(value.digit, value.conflict)
}

function fillDot(ctx: CanvasRenderingContext2D, at: Point, radius: number, look: WireLook): void {
  ctx.beginPath()
  ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
  ctx.fillStyle = look.color
  ctx.fill()
}

/** The smallest text worth drawing, in CSS pixels. */
export const MIN_TEXT_PX = 8.5

/**
 * How far small text may be enlarged to reach `MIN_TEXT_PX`. Text that would
 * need more is too small to read at this zoom and is left out instead, so it
 * does not crowd its neighbours.
 */
export const MAX_TEXT_BOOST = 1.6

/** The pixel size text is drawn at, or 0 to leave it out. */
export function textPixels(designed: number, floor: number): number {
  if (designed >= floor) return designed
  return designed * MAX_TEXT_BOOST >= floor ? floor : 0
}

/**
 * `MIN_TEXT_PX` in device pixels, for each context `renderScene` drew on.
 * Any other context, such as an icon's or an SVG export's, uses
 * `MIN_TEXT_PX` as it is.
 */
const textFloors = new WeakMap<CanvasRenderingContext2D, number>()

/** A letter of a script written right to left (Hebrew, Arabic and their neighbours). */
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/

/**
 * Writes text centred on a point given in the current coordinates, upright
 * and at a real pixel size whatever rotation and scale are in effect. Text
 * smaller than `MIN_TEXT_PX` is enlarged a little or, when even that would
 * not make it readable, left out.
 */
function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  at: Point,
  size: number,
  color: string,
  halo?: string,
  family = FONT,
  align: CanvasTextAlign = 'center',
  heavy = false,
): void {
  const matrix = ctx.getTransform()
  const scale = Math.hypot(matrix.a, matrix.b)
  const x = matrix.a * at.x + matrix.c * at.y + matrix.e
  const y = matrix.b * at.x + matrix.d * at.y + matrix.f
  const pixels = textPixels(size * scale, textFloors.get(ctx) ?? MIN_TEXT_PX)
  if (pixels === 0) return
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.font = `600 ${pixels}px ${family}`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  // The canvas is left to right; Hebrew mixed with Latin letters keeps its order only written right to left.
  ctx.direction = RIGHT_TO_LEFT.test(text) ? 'rtl' : 'ltr'
  // The visual middle of digits and capitals sits a little above the em middle.
  const baseline = y + pixels * 0.06
  if (halo) {
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(2, pixels * 0.28)
    ctx.strokeStyle = halo
    ctx.strokeText(text, x, baseline)
  }
  ctx.fillStyle = color
  ctx.fillText(text, x, baseline)
  if (heavy) {
    // Bold: the same writing traced once more in its own color, a little wider.
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(0.6, pixels * 0.06)
    ctx.strokeStyle = color
    ctx.strokeText(text, x, baseline)
  }
  ctx.restore()
}

/** The room left between a pin's name and the edge of its box, in grid units. */
export const EDGE_GAP = 0.3

/** Widths of names in pixels, by font size and text, so a frame measures each one once. */
const textWidths = new Map<string, number>()

/**
 * Where a note set against an edge is written: in from `note.pos` along
 * `inward` until none of it crosses the edge. A part turned a quarter needs
 * room for the height of the writing, not its length, because `drawText`
 * always writes level.
 */
export function insideEdge(ctx: CanvasRenderingContext2D, note: SymbolLabel, inward: Point): Point {
  const matrix = ctx.getTransform()
  const scale = Math.hypot(matrix.a, matrix.b)
  const pixels = textPixels(note.size * scale, textFloors.get(ctx) ?? MIN_TEXT_PX)
  if (pixels === 0) return note.pos
  const key = `${pixels}|${note.text}`
  let width = textWidths.get(key)
  if (width === undefined) {
    ctx.save()
    ctx.font = `600 ${pixels}px ${FONT}`
    width = ctx.measureText(note.text).width
    ctx.restore()
    if (textWidths.size > 2000) textWidths.clear()
    textWidths.set(key, width)
  }
  // How the way in lies on the screen, where the writing is level.
  const across = Math.abs(matrix.a * inward.x + matrix.c * inward.y) / scale
  const down = Math.abs(matrix.b * inward.x + matrix.d * inward.y) / scale
  const reach = EDGE_GAP + (across * width + down * pixels * 0.72) / (2 * scale)
  return { x: note.pos.x + inward.x * reach, y: note.pos.y + inward.y * reach }
}

/** Writes a value (a digit, a bus, a display reading) the way `drawText` does, in the value face. */
function drawValue(
  ctx: CanvasRenderingContext2D,
  text: string,
  at: Point,
  size: number,
  color: string,
  halo?: string,
): void {
  drawText(ctx, text, at, size, color, halo, VALUE_FONT)
}

function drawFace(
  ctx: CanvasRenderingContext2D,
  face: SymbolFace,
  signal: Signal | undefined,
  style: ValueStyle | null,
  theme: CanvasTheme,
  outline: string,
  tint?: { readonly color: string; readonly top: number },
): void {
  const { pos, reach } = face
  const wide = face.wide ?? reach
  ctx.beginPath()
  if (face.shape === 'round' && face.wide === undefined) ctx.arc(pos.x, pos.y, reach, 0, Math.PI * 2)
  else {
    const corner = face.shape === 'round' ? reach : 0.16
    ctx.roundRect(pos.x - wide, pos.y - reach, 2 * wide, 2 * reach, corner)
  }
  // Only a single digit has a color of its own; a bus is written out.
  const digit = signal?.length === 1 ? signal[0] : undefined
  const fill =
    digit === undefined ? null : tint && digit === tint.top ? tint.color : (style?.fill(digit) ?? null)
  ctx.fillStyle = fill ?? theme.partFill
  ctx.fill()
  ctx.strokeStyle = outline
  ctx.lineWidth = STROKE * 0.75
  ctx.stroke()
  if (signal === undefined) return
  if (digit === undefined) {
    const text = style ? style.label(signal) : formatSignal(signal)
    const size = Math.min(reach * 1.3, (2 * wide * 0.9) / (text.length * 0.6))
    drawValue(ctx, text, pos, size, theme.ink)
    return
  }
  const text = style ? style.text(digit) : digitChar(digit)
  const size = reach * (text.length > 1 ? 1.05 : 1.4)
  drawValue(ctx, text, pos, size, fill ? inkOn(fill) : theme.ink)
}

/** What a readout shows beside its digits: the lines of a screen, the rows of a matrix. */
interface ReadoutExtra {
  readonly lines?: readonly string[]
  readonly signals?: readonly Signal[]
}

/** Which of the segments a to g each character lights, 0 to F, then the dash. */
const CHARACTER_SEGMENTS = [
  'abcdef',
  'bc',
  'abdeg',
  'abcdg',
  'bcfg',
  'acdfg',
  'acdefg',
  'abc',
  'abcdefg',
  'abcdfg',
  'abcefg',
  'cdefg',
  'adef',
  'bcdeg',
  'adefg',
  'aefg',
  'g',
]

/**
 * Seven segments and a point, `height` tall around `center`: the lit ones
 * in the color of the top value, the others faint.
 */
function drawSegments(
  ctx: CanvasRenderingContext2D,
  lit: ReadonlySet<string>,
  center: Point,
  height: number,
  theme: CanvasTheme,
  dim: boolean,
  point = true,
): void {
  const h = height / 2
  const w = height * 0.28
  const t = height * 0.11
  const { x, y } = center
  const bars: Record<string, readonly [number, number, number, number]> = {
    a: [x - w, y - h, 2 * w, t],
    g: [x - w, y - t / 2, 2 * w, t],
    d: [x - w, y + h - t, 2 * w, t],
    f: [x - w - t / 2, y - h + t / 2, t, h - t / 2],
    b: [x + w - t / 2, y - h + t / 2, t, h - t / 2],
    e: [x - w - t / 2, y, t, h - t / 2],
    c: [x + w - t / 2, y, t, h - t / 2],
  }
  const alpha = ctx.globalAlpha
  for (const [name, [left, top, width, tall]] of Object.entries(bars)) {
    const on = lit.has(name)
    ctx.globalAlpha = alpha * (on ? (dim ? 0.5 : 1) : 0.12)
    ctx.beginPath()
    ctx.roundRect(left, top, width, tall, t / 2)
    ctx.fillStyle = on ? theme.signalHigh : theme.ink
    ctx.fill()
  }
  if (!point) {
    ctx.globalAlpha = alpha
    return
  }
  ctx.globalAlpha = alpha * (lit.has('dp') ? 1 : 0.12)
  ctx.beginPath()
  ctx.arc(x + w + t * 1.6, y + h - t / 2, t * 0.65, 0, Math.PI * 2)
  ctx.fillStyle = lit.has('dp') ? theme.signalHigh : theme.ink
  ctx.fill()
  ctx.globalAlpha = alpha
}

/** Writes the number a display shows: its digits, and under them the decimal value. */
function drawReadout(
  ctx: CanvasRenderingContext2D,
  readout: SymbolReadout,
  digits: readonly Digit[] | undefined,
  radix: number,
  theme: CanvasTheme,
  extra?: ReadoutExtra,
): void {
  if (readout.kind === 'screen') {
    const lines = extra?.lines ?? []
    lines.forEach((line, index) => {
      if (line === '') return
      const at = { x: readout.digits.x + line.length * readout.size * 0.24, y: readout.digits.y + index * readout.size }
      drawValue(ctx, line, at, readout.size * 0.8, theme.ink)
    })
    return
  }
  if (readout.kind === 'matrix') {
    const rows = extra?.signals ?? readout.pins.map(() => [])
    const alpha = ctx.globalAlpha
    rows.forEach((row, y) => {
      const cols = Math.max(row.length, 1)
      for (let x = 0; x < cols; x++) {
        const on = row[x] === radix - 1
        ctx.globalAlpha = alpha * (on ? 1 : 0.15)
        ctx.beginPath()
        ctx.arc(readout.digits.x + x + 0.5 - 0.5, readout.digits.y + y, 0.36, 0, Math.PI * 2)
        ctx.fillStyle = on ? theme.signalHigh : theme.ink
        ctx.fill()
      }
    })
    ctx.globalAlpha = alpha
    return
  }
  if (readout.kind === 'segments') {
    const lit = new Set(readout.pins.filter((_pin, index) => digits?.[index] === radix - 1))
    drawSegments(ctx, lit, readout.digits, readout.size, theme, false)
    return
  }
  if (readout.kind === 'character') {
    const value = digits ? numberValue(digits, radix) : 0
    const index = value === undefined || value > 15 ? 16 : value
    drawSegments(ctx, new Set(CHARACTER_SEGMENTS[index]), readout.digits, readout.size, theme, !digits, false)
    return
  }
  const shown = digits ?? readout.pins.map(() => 0)
  const text = [...shown].reverse().map(digitChar).join('')
  const size = readout.size * Math.min(1, 5.2 / text.length)
  ctx.globalAlpha *= digits ? 1 : 0.4
  drawValue(ctx, text, readout.digits, size, theme.ink)
  const value = digits ? numberValue(digits, radix) : 0
  const decimal = value === undefined ? 'no number' : `= ${value}`
  drawValue(ctx, decimal, readout.decimal, 0.62, theme.ink)
  ctx.globalAlpha /= digits ? 1 : 0.4
}

interface PartLook {
  readonly stroke: string
  readonly fill: string
  readonly lineWidth: number
}

/**
 * Draws one part where it stands: the leads of its pins, its outline, the
 * writing on it, and its face showing `faceSignal` (left blank when
 * undefined). A lead whose pin has a wire takes the look of that wire,
 * from `wireOn`, so the wire's color runs on up to the body; the others
 * are drawn like the outline.
 */
function drawPart(
  ctx: CanvasRenderingContext2D,
  symbol: ComponentSymbol,
  placement: Pick<DocComponent, 'pos' | 'rotation' | 'flip'>,
  look: PartLook,
  theme: CanvasTheme,
  style: ValueStyle | null,
  faceSignal: Signal | undefined,
  name?: string,
  number?: { readonly digits: readonly Digit[]; readonly radix: number } & ReadoutExtra,
  keyCap?: string,
  wireOn?: (pin: PinGeometry) => WireLook | undefined,
  tint?: { readonly color: string; readonly top: number },
): void {
  ctx.save()
  ctx.translate(placement.pos.x, placement.pos.y)
  ctx.rotate((placement.rotation * Math.PI) / 2)
  // A flipped part is drawn in a mirror; `drawText` keeps its writing the right way round.
  if (placement.flip) ctx.scale(-1, 1)
  // The leads go under the body, which covers where they end.
  for (const pin of symbol.pins) {
    const wire = wireOn?.(pin)
    if (wire) strokeWire(ctx, [pin.pos, leadEnd(pin)], wire)
    else {
      ctx.beginPath()
      ctx.moveTo(pin.pos.x, pin.pos.y)
      const end = leadEnd(pin)
      ctx.lineTo(end.x, end.y)
      ctx.strokeStyle = look.stroke
      ctx.lineWidth = look.lineWidth * (pin.weight ?? 1)
      ctx.stroke()
    }
  }
  ctx.strokeStyle = look.stroke
  ctx.fillStyle = look.fill
  ctx.lineWidth = look.lineWidth
  symbol.draw(ctx, theme.lamps)
  if (symbol.face) drawFace(ctx, symbol.face, faceSignal, style, theme, look.stroke, tint)
  if (symbol.label) {
    const { label } = symbol
    let text = label.text
    if (label.digit !== undefined) text += style ? style.text(label.digit) : digitChar(label.digit)
    drawText(ctx, text, label.pos, text.length > 2 ? label.size * 0.82 : label.size, look.stroke)
  }
  for (const note of symbol.notes ?? []) {
    const at = note.inward ? insideEdge(ctx, note, note.inward) : note.pos
    const color = note.color ? (theme.lamps[note.color - 1] ?? look.stroke) : look.stroke
    drawText(ctx, note.text, at, note.size, color, undefined, FONT, note.align ?? 'center', note.heavy)
  }
  if (symbol.readout) {
    drawReadout(ctx, symbol.readout, number?.digits, number?.radix ?? 2, theme, number)
  }
  if (name) {
    // The name of the part, just above it.
    const { x0, x1, y0 } = symbol.bounds
    drawText(ctx, name, { x: (x0 + x1) / 2, y: y0 - 0.55 }, 0.68, theme.ink, theme.background)
  }
  if (keyCap) {
    // The keyboard key that works the part, as a small keycap under it.
    const { x0, x1, y1 } = symbol.bounds
    const at = { x: (x0 + x1) / 2, y: y1 + 0.8 }
    ctx.beginPath()
    ctx.roundRect(at.x - 0.46, at.y - 0.46, 0.92, 0.92, 0.2)
    ctx.fillStyle = theme.background
    ctx.fill()
    ctx.strokeStyle = theme.ink
    ctx.lineWidth = 0.07
    ctx.stroke()
    drawText(ctx, keyCap, at, 0.6, theme.ink)
  }
  ctx.restore()
}

/**
 * A frame: a quiet box, tinted only a little, with its title in the band
 * along the top. Its colors are the ink of the parts, never a value color
 * or the accent, unless it is selected. A selected frame shows the handle
 * that resizes it.
 */
function drawFrame(
  ctx: CanvasRenderingContext2D,
  frame: DocComponent,
  selected: boolean,
  theme: CanvasTheme,
  scale: number,
): void {
  const { x, y } = frame.pos
  const { x: w, y: h } = frame.size ?? FRAME_SIZE
  const alpha = ctx.globalAlpha
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 0.5)
  ctx.globalAlpha = alpha * 0.045
  ctx.fillStyle = theme.ink
  ctx.fill()
  ctx.globalAlpha = alpha * (selected ? 1 : 0.38)
  ctx.strokeStyle = selected ? theme.accent : theme.ink
  ctx.lineWidth = selected ? 0.1 : 0.07
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x, y + FRAME_TITLE)
  ctx.lineTo(x + w, y + FRAME_TITLE)
  ctx.globalAlpha = alpha * 0.18
  ctx.strokeStyle = theme.ink
  ctx.lineWidth = 0.06
  ctx.stroke()
  ctx.globalAlpha = alpha * 0.75
  drawText(ctx, frame.text ?? DEFAULT_FRAME, { x: x + 0.6, y: y + FRAME_TITLE / 2 }, 0.8, theme.ink, undefined, FONT, 'left')
  ctx.globalAlpha = alpha
  if (selected && frame.locked) drawLock(ctx, { x: x + w - 0.6, y: y + FRAME_TITLE / 2 }, theme, scale)
  if (selected && !frame.locked) {
    const side = 0.6
    ctx.beginPath()
    ctx.rect(x + w - side / 2, y + h - side / 2, side, side)
    ctx.fillStyle = theme.background
    ctx.fill()
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 0.08
    ctx.stroke()
  }
}

/**
 * A small padlock at `at`, its middle: a selected part that is locked in
 * place shows it, so a drag that moves nothing explains itself.
 */
function drawLock(ctx: CanvasRenderingContext2D, at: Point, theme: CanvasTheme, scale: number): void {
  ctx.save()
  // Never smaller on the screen than LOCK_MIN_PX, so a zoomed-out drawing still shows it.
  const k = Math.max(1, LOCK_MIN_PX / (0.52 * scale))
  ctx.translate(at.x, at.y)
  ctx.scale(k, k)
  ctx.translate(-at.x, -at.y)
  ctx.beginPath()
  ctx.arc(at.x, at.y - 0.12, 0.16, Math.PI, 2 * Math.PI)
  ctx.strokeStyle = theme.accent
  ctx.lineWidth = 0.08
  ctx.stroke()
  ctx.beginPath()
  ctx.roundRect(at.x - 0.26, at.y - 0.12, 0.52, 0.4, 0.06)
  ctx.fillStyle = theme.accent
  ctx.fill()
  ctx.restore()
}

/** What a part's face shows before any simulation: only a constant has a value. */
function restingFace(type: string, params: Readonly<Record<string, number>>): Signal | undefined {
  return type === 'const' ? filled(params.width ?? 1, params.value) : undefined
}

/** Paints one frame. `width` and `height` are in CSS pixels. */
export function renderScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pixelRatio: number,
  theme: CanvasTheme,
  scene: Scene,
): void {
  const { doc, selection, view, live, style } = scene
  textFloors.set(ctx, MIN_TEXT_PX * pixelRatio)
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  ctx.fillStyle = theme.background
  ctx.fillRect(0, 0, width, height)
  if (!scene.paper) drawGrid(ctx, width, height, theme, view)

  // From here on, one unit is one grid square.
  const scale = UNIT * view.zoom
  ctx.setTransform(
    pixelRatio * scale,
    0,
    0,
    pixelRatio * scale,
    pixelRatio * view.panX,
    pixelRatio * view.panY,
  )
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // Frames lie under everything else.
  for (const component of Object.values(doc.components)) {
    if (component.type === FRAME_TYPE) drawFrame(ctx, component, selection.has(component.id), theme, scale)
  }

  const wiredPins = new Set<string>()
  const colors = wireColors(doc)
  const hops = wireHops(doc)
  // Where each bus gets its value written: beside its longest straight run.
  // With `wireValues`, every wire of one digit too.
  const busLabels = new Map<
    WireValue,
    { at: Point; length: number; level: boolean; format: BusFormat }
  >()
  for (const wire of Object.values(doc.wires)) {
    wiredPins.add(terminalKey(wire.from))
    wiredPins.add(terminalKey(wire.to))
    const path = wirePath(doc, wire)
    if (!path) continue
    const hop = hops.get(wire.id)
    ctx.globalAlpha = scene.cone && !scene.cone.wires.has(wire.id) ? FADED : 1
    const value = live.at(wire.from)
    const look = wireLook(style, value)
    if (selection.has(wire.id) || scene.critical?.wires.has(wire.id) || scene.cone?.ahead.has(wire.id)) {
      tracePath(ctx, path, hop)
      ctx.strokeStyle = theme.accentSoft
      ctx.lineWidth = selection.has(wire.id) ? 0.6 : 0.8
      ctx.stroke()
    } else if (scene.hoverWires?.has(wire.id)) {
      // The node under the pointer: a soft band wider than the wire, a bus's
      // too, and fainter than a selection, so the two never read alike.
      tracePath(ctx, path, hop)
      ctx.save()
      ctx.globalAlpha *= 0.7
      ctx.strokeStyle = theme.accentSoft
      ctx.lineWidth = WIRE_STROKE * look.weight + 0.4
      ctx.stroke()
      ctx.restore()
    }
    if (scene.ghost?.onto === wire.id) {
      // The part carried in would go into this wire.
      tracePath(ctx, path, hop)
      ctx.strokeStyle = theme.accentSoft
      ctx.lineWidth = 0.8
      ctx.stroke()
    }
    const color = colors.get(wire.id)
    if (color) {
      // A color the user gave the net: a soft band under it, so the wire keeps the color of its value.
      tracePath(ctx, path, hop)
      ctx.save()
      ctx.globalAlpha *= 0.35
      ctx.strokeStyle = theme.lamps[color - 1] ?? theme.accentSoft
      ctx.lineWidth = 0.7
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.stroke()
      ctx.restore()
    }
    strokeWire(ctx, path, look, hop)
    const pulse = scene.pulse?.(wire.id)
    if (pulse) strokePulse(ctx, path, look, pulse, theme, hop)
    // A value object stands for one net; the shared floating one for none.
    const labelled = value.signal.length > 1 || (scene.wireValues === true && value !== FLOATING)
    if (labelled && !value.mixed) {
      for (let i = 1; i < path.length; i++) {
        const from = path[i - 1]
        const to = path[i]
        const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y)
        const best = busLabels.get(value)
        if (best && best.length >= length) continue
        busLabels.set(value, {
          at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
          length,
          level: from.y === to.y,
          format: formatAt(doc, wire.from),
        })
      }
    }
  }

  ctx.globalAlpha = 1

  for (const branch of wireBranches(doc)) {
    const value = live.net(branch.net)
    const faded = scene.cone && !(branch.net !== undefined && scene.cone.nets.has(branch.net))
    ctx.globalAlpha = faded ? FADED : 1
    fillDot(ctx, branch.pos, JUNCTION_DOT, wireLook(style, value))
  }
  ctx.globalAlpha = 1

  const degrees = junctionDegrees(doc)
  for (const junction of Object.values(doc.junctions)) {
    // Three or more wires make a real junction dot. With fewer it is only a
    // bend point, drawn smaller so it does not read as a connection.
    const radius = (degrees.get(junction.id) ?? 0) >= 3 ? JUNCTION_DOT : 0.15
    if (selection.has(junction.id)) {
      ctx.beginPath()
      ctx.arc(junction.pos.x, junction.pos.y, 0.5, 0, Math.PI * 2)
      ctx.fillStyle = theme.accentSoft
      ctx.fill()
    }
    const value = live.at({ kind: 'junction', junction: junction.id })
    ctx.globalAlpha = scene.cone && !scene.cone.junctions.has(junction.id) ? FADED : 1
    fillDot(ctx, junction.pos, radius, wireLook(style, value))
    ctx.globalAlpha = 1
  }

  for (const component of Object.values(doc.components)) {
    if (component.type === FRAME_TYPE) continue
    const symbol = inStyle(symbolOf(component), scene.gates)
    const selected = selection.has(component.id)
    const outline = selected ? theme.accent : theme.ink
    // A rounded box `pad` units clear of the part, turned with it.
    const ring = (pad: number, radius: number, paint: () => void): void => {
      const { x0, y0, x1, y1 } = symbol.bounds
      ctx.save()
      ctx.translate(component.pos.x, component.pos.y)
      ctx.rotate((component.rotation * Math.PI) / 2)
      if (component.flip) ctx.scale(-1, 1)
      ctx.beginPath()
      ctx.roundRect(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad, radius)
      paint()
      ctx.restore()
    }
    const heat = scene.heat?.get(component.id)
    if (heat !== undefined) {
      ctx.globalAlpha = 0.12 + 0.6 * heat
      ring(0.6, 0.6, () => {
        ctx.fillStyle = theme.accent
        ctx.fill()
      })
    }
    ctx.globalAlpha = scene.cone && !scene.cone.parts.has(component.id) ? FADED : 1
    if (selected || scene.cone?.ahead.has(component.id)) {
      ring(0.35, 0.4, () => {
        ctx.fillStyle = theme.accentSoft
        ctx.fill()
      })
    }
    if (scene.critical?.parts.has(component.id)) {
      // On the longest path: a dashed ring, so it reads apart from the
      // solid ring of a part a change is passing through.
      ring(0.5, 0.5, () => {
        ctx.setLineDash([0.35, 0.25])
        ctx.strokeStyle = theme.accent
        ctx.lineWidth = 0.12
        ctx.stroke()
      })
    }
    if (scene.found?.has(component.id) && !selected) {
      // Found by the search: a thin ring, wider than the selection's.
      ring(0.6, 0.6, () => {
        ctx.strokeStyle = theme.accent
        ctx.lineWidth = 0.08
        ctx.stroke()
      })
    }
    if (scene.hoverPart === component.id && !selected) {
      // Under the mouse: a faint ring where the selection's would be.
      ring(0.35, 0.4, () => {
        ctx.globalAlpha *= 0.3
        ctx.strokeStyle = theme.ink
        ctx.lineWidth = 0.07
        ctx.stroke()
      })
    }
    if (scene.active.has(component.id)) {
      // A change is passing through this part right now.
      ring(0.35, 0.4, () => {
        ctx.strokeStyle = theme.accent
        ctx.lineWidth = 0.16
        ctx.stroke()
      })
    }
    drawPart(
      ctx,
      symbol,
      component,
      { stroke: outline, fill: theme.partFill, lineWidth: STROKE },
      theme,
      style,
      live.faceSignal(component.id) ?? restingFace(component.type, component.params),
      // A net label carries its name inside.
      component.type === NET_TYPE ? undefined : component.label,
      symbol.readout && {
        lines: symbol.readout.kind === 'screen' ? live.screen(component.id) : undefined,
        signals:
          symbol.readout.kind === 'matrix'
            ? symbol.readout.pins.map((port) => live.at({ kind: 'pin', component: component.id, port }).signal)
            : undefined,
        digits:
          symbol.readout.kind === 'character'
            ? live.at({ kind: 'pin', component: component.id, port: symbol.readout.pins[0] }).signal
            : symbol.readout.pins.map((port) => live.at({ kind: 'pin', component: component.id, port }).digit),
        radix: live.radix,
      },
      component.key === undefined ? undefined : keyName(component.key),
      (pin) => {
        const terminal = { kind: 'pin', component: component.id, port: pin.name } as const
        return wiredPins.has(terminalKey(terminal)) ? wireLook(style, live.at(terminal)) : undefined
      },
      // A lamp given a color of its own lights in it at the top value.
      component.type === 'output' && (component.params.color ?? 0) > 0
        ? { color: theme.lamps[component.params.color - 1] ?? theme.signalHigh, top: live.radix - 1 }
        : undefined,
    )
    if (selected && component.locked) {
      const box = placeRect(symbol.bounds, component.pos, component.rotation, component.flip)
      drawLock(ctx, { x: box.x1 + 0.2, y: box.y0 - 0.2 }, theme, scale)
    }

    ctx.save()
    ctx.translate(component.pos.x, component.pos.y)
    ctx.rotate((component.rotation * Math.PI) / 2)
    if (component.flip) ctx.scale(-1, 1)
    for (const pin of symbol.pins) {
      // A dot on every pin that has no wire yet, to show where one can start.
      const key = terminalKey({ kind: 'pin', component: component.id, port: pin.name })
      if (!wiredPins.has(key)) {
        ctx.fillStyle = outline
        ctx.beginPath()
        ctx.arc(pin.pos.x, pin.pos.y, PIN_DOT, 0, Math.PI * 2)
        ctx.fill()
      }
      // The value a gate puts out, written beside its output pin.
      if (style.showDigits && pin.direction === 'out' && !symbol.face) {
        const at = {
          x: pin.pos.x - 0.45 * pin.dir.x + 0.6 * pin.dir.y,
          y: pin.pos.y - 0.45 * pin.dir.y - 0.6 * pin.dir.x,
        }
        // A bus has its value written along the wire instead.
        const driven = live.outputSignal(component.id, pin.name)
        if (driven.length === 1) {
          const text = style.text(driven[0])
          drawValue(ctx, text, at, text.length > 1 ? 0.6 : 0.72, theme.ink, theme.background)
        }
      }
    }
    ctx.restore()
    ctx.globalAlpha = 1
  }

  for (const [value, label] of busLabels) {
    const text = style.label(value.signal, label.format)
    // A wire of one digit is written smaller than a bus, closer to its line.
    const one = value.signal.length === 1
    const at = label.level
      ? { x: label.at.x, y: label.at.y - (one ? 0.55 : 0.62) }
      : { x: label.at.x + (one ? 0.45 : 0.5) + text.length * (one ? 0.17 : 0.19), y: label.at.y }
    drawValue(ctx, text, at, one ? 0.56 : 0.64, theme.ink, theme.background)
  }

  if (scene.openPins && scene.openPins.length > 0) {
    // An input with no wire: a small hole in the color of a floating value,
    // so what is still to be joined shows without opening the problems.
    ctx.save()
    ctx.lineWidth = 0.07
    ctx.strokeStyle = theme.signalHiz
    ctx.fillStyle = theme.background
    for (const pin of scene.openPins) {
      ctx.beginPath()
      ctx.arc(pin.x, pin.y, 0.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

  for (const mark of scene.marks) {
    // A breakpoint: a diamond around the point of the wire it sits on.
    const reach = 0.48
    ctx.beginPath()
    ctx.moveTo(mark.x, mark.y - reach)
    ctx.lineTo(mark.x + reach, mark.y)
    ctx.lineTo(mark.x, mark.y + reach)
    ctx.lineTo(mark.x - reach, mark.y)
    ctx.closePath()
    ctx.strokeStyle = theme.background
    ctx.lineWidth = 0.26
    ctx.stroke()
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 0.13
    ctx.stroke()
  }

  if (scene.wirePreview && scene.wirePreview.length > 1) {
    tracePath(ctx, scene.wirePreview)
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = WIRE_STROKE
    ctx.stroke()
  }

  for (const end of scene.ends ?? []) {
    ctx.beginPath()
    ctx.arc(end.x, end.y, 0.3, 0, Math.PI * 2)
    ctx.fillStyle = theme.background
    ctx.fill()
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 0.1
    ctx.stroke()
  }

  for (const handle of scene.handles ?? []) {
    ctx.beginPath()
    ctx.arc(handle.x, handle.y, 0.3, 0, Math.PI * 2)
    ctx.fillStyle = theme.accent
    ctx.fill()
    ctx.strokeStyle = theme.background
    ctx.lineWidth = 0.1
    ctx.stroke()
  }

  if (scene.pins) {
    // Pins of the wire's width are ringed in amber; those of another get a
    // faint broken ring in the ink, the way a control that is off is drawn.
    ctx.save()
    ctx.lineWidth = 0.07
    ctx.strokeStyle = theme.ink
    ctx.globalAlpha = 0.45
    ctx.setLineDash([0.12, 0.12])
    for (const pin of scene.pins.misfit) {
      ctx.beginPath()
      ctx.arc(pin.x, pin.y, 0.3, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 0.07
    for (const pin of scene.pins.fit) {
      ctx.beginPath()
      ctx.arc(pin.x, pin.y, 0.3, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  for (const join of scene.joins ?? []) {
    // Two pins that will join: a soft amber dot with a ring, as a pin a wire is about to reach.
    ctx.beginPath()
    ctx.arc(join.x, join.y, 0.42, 0, Math.PI * 2)
    ctx.fillStyle = theme.accentSoft
    ctx.fill()
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 0.09
    ctx.stroke()
  }

  if (scene.highlight) {
    ctx.beginPath()
    ctx.arc(scene.highlight.x, scene.highlight.y, 0.42, 0, Math.PI * 2)
    ctx.fillStyle = theme.accentSoft
    ctx.fill()
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 0.09
    ctx.stroke()
  }

  if (scene.ghost?.type === FRAME_TYPE) {
    const { x, y } = scene.ghost.pos
    ctx.globalAlpha = 0.55
    ctx.beginPath()
    ctx.roundRect(x, y, FRAME_SIZE.x, FRAME_SIZE.y, 0.5)
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = STROKE
    ctx.stroke()
    ctx.globalAlpha = 1
  } else if (scene.ghost) {
    const { ghost } = scene
    const params = defaultParamsOf(ghost.type)
    ctx.globalAlpha = 0.55
    drawPart(
      ctx,
      inStyle(symbolOf({ type: ghost.type, params, sub: ghost.sub }), scene.gates),
      { pos: scene.ghost.pos, rotation: scene.ghost.rotation ?? 0 },
      { stroke: theme.accent, fill: theme.partFill, lineWidth: STROKE },
      theme,
      style,
      restingFace(scene.ghost.type, params),
    )
    ctx.globalAlpha = 1
  }

  if (scene.marquee) {
    const { x0, y0, x1, y1 } = scene.marquee
    ctx.fillStyle = theme.accentSoft
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 1 / scale
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)
  }

  if (scene.guides && scene.guides.length > 0) {
    // Hairlines that reach a little past what lines up, as in a drawing program.
    const reach = 1
    ctx.beginPath()
    for (const guide of scene.guides) {
      if (guide.axis === 'x') {
        ctx.moveTo(guide.at, guide.from - reach)
        ctx.lineTo(guide.at, guide.to + reach)
      } else {
        ctx.moveTo(guide.from - reach, guide.at)
        ctx.lineTo(guide.to + reach, guide.at)
      }
    }
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 1 / scale
    ctx.stroke()
  }
}

/** The parameters a freshly placed part of this type starts with. */
export function defaultParamsOf(type: string): Readonly<Record<string, number>> {
  // A named circuit and a text label have no parameters.
  return builtinComponents.has(type) ? resolveParams(builtinComponents.get(type)) : {}
}

/** Paints a single symbol centred in a small canvas, for the palette. */
export function renderSymbolIcon(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pixelRatio: number,
  theme: CanvasTheme,
  type: string,
  gates?: GateStyle,
): void {
  const params = defaultParamsOf(type)
  const symbol = inStyle(symbolOf({ type, params }), gates)
  const { x0, y0, x1, y1 } = symbol.bounds
  const scale = Math.min((width - 8) / (x1 - x0), (height - 8) / (y1 - y0), 9)
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.setTransform(
    pixelRatio * scale,
    0,
    0,
    pixelRatio * scale,
    pixelRatio * (width / 2 - ((x0 + x1) / 2) * scale),
    pixelRatio * (height / 2 - ((y0 + y1) / 2) * scale),
  )
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (type === FRAME_TYPE) {
    // A box with the band of its title: the writing would be too small to read.
    ctx.strokeStyle = theme.ink
    ctx.lineWidth = 1.5 / scale
    ctx.beginPath()
    ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 0.8)
    ctx.moveTo(x0, y0 + FRAME_TITLE * 1.4)
    ctx.lineTo(x1, y0 + FRAME_TITLE * 1.4)
    ctx.stroke()
    return
  }
  drawPart(
    ctx,
    symbol,
    { pos: { x: 0, y: 0 }, rotation: 0 },
    { stroke: theme.ink, fill: theme.partFill, lineWidth: 1.5 / scale },
    theme,
    null,
    restingFace(type, params),
  )
}
