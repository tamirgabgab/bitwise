import { terminalNets } from './connectivity.ts'
import { addWire, terminalKey } from './document.ts'
import type { CircuitDoc, DocComponent, Terminal } from './document.ts'
import { orientPoint } from './geometry.ts'
import type { Point } from './geometry.ts'
import { NET_TYPE, symbolOf } from './symbols.ts'
import { pinWidth } from './widths.ts'

/*
 * Pins that touch join: when parts are carried so that a pin of one lands
 * on a pin of another that fits it, a wire joins them in the same edit, as
 * if the user had drawn it. A wire with both ends on one point is drawn as
 * nothing, and it stretches when the parts move apart again.
 */

/** A pin of a part that was carried, on a pin of one that stayed. */
export interface PinTouch {
  readonly moved: Extract<Terminal, { kind: 'pin' }>
  readonly still: Extract<Terminal, { kind: 'pin' }>
  /** Where the two pins meet. */
  readonly at: Point
}

interface PlacedPin {
  readonly terminal: Extract<Terminal, { kind: 'pin' }>
  readonly direction: 'in' | 'out'
  readonly at: Point
  readonly label: boolean
}

function pinsOf(part: DocComponent): PlacedPin[] {
  return symbolOf(part).pins.map((pin) => {
    const turned = orientPoint(pin.pos, part.rotation, part.flip)
    return {
      terminal: { kind: 'pin', component: part.id, port: pin.name },
      direction: pin.direction,
      at: { x: Math.round(part.pos.x + turned.x), y: Math.round(part.pos.y + turned.y) },
      label: part.type === NET_TYPE,
    }
  })
}

const placeKey = (at: Point): string => `${at.x},${at.y}`

/**
 * The pins of the parts in `moved` that sit on a pin of another part they
 * fit, in `doc` as it is after the move: an input on an output or the other
 * way round, or either on a net label, of one width where both widths are
 * known. Two pins already on one node, and an input that already has a
 * wire, are left alone, so no output ends up fighting another.
 */
export function touchingPins(doc: CircuitDoc, moved: ReadonlySet<string>): PinTouch[] {
  const still = new Map<string, PlacedPin[]>()
  const carried: PlacedPin[] = []
  for (const part of Object.values(doc.components)) {
    const pins = pinsOf(part)
    if (pins.length === 0) continue
    if (moved.has(part.id)) carried.push(...pins)
    else for (const pin of pins) still.set(placeKey(pin.at), [...(still.get(placeKey(pin.at)) ?? []), pin])
  }
  if (carried.length === 0 || still.size === 0) return []

  const wired = new Set<string>()
  for (const wire of Object.values(doc.wires)) {
    wired.add(terminalKey(wire.from))
    wired.add(terminalKey(wire.to))
  }
  const nets = terminalNets(doc)
  const node = (terminal: Terminal): string => nets.get(terminalKey(terminal)) ?? terminalKey(terminal)
  const free = (pin: PlacedPin): boolean => pin.direction !== 'in' || !wired.has(terminalKey(pin.terminal))

  const found: PinTouch[] = []
  const used = new Set<string>()
  for (const pin of carried) {
    for (const other of still.get(placeKey(pin.at)) ?? []) {
      const fits = pin.label || other.label || pin.direction !== other.direction
      if (!fits || !free(pin) || !free(other)) continue
      if (used.has(terminalKey(pin.terminal)) || used.has(terminalKey(other.terminal))) continue
      const a = pinWidth(doc, pin.terminal)
      const b = pinWidth(doc, other.terminal)
      if (a !== undefined && b !== undefined && a !== b) continue
      if (node(pin.terminal) === node(other.terminal)) continue
      used.add(terminalKey(pin.terminal))
      used.add(terminalKey(other.terminal))
      found.push({ moved: pin.terminal, still: other.terminal, at: pin.at })
      break
    }
  }
  return found
}

/** `doc` with a wire for every pair of pins `touchingPins` finds. */
export function joinTouching(doc: CircuitDoc, moved: ReadonlySet<string>): CircuitDoc {
  let next = doc
  for (const touch of touchingPins(doc, moved)) {
    next = addWire(next, touch.moved, touch.still)?.doc ?? next
  }
  return next
}
