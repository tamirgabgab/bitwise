import { terminalNets } from './connectivity.ts'
import { terminalEnd, terminalKey } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import type { Point } from './geometry.ts'
import { symbolOf } from './symbols.ts'
import { pinWidth } from './widths.ts'

const NO_WIRES: ReadonlySet<string> = new Set()

const nodes = new WeakMap<CircuitDoc, Map<string, string>>()

/** The electrical node of every wired terminal, labels of one name joined; worked out once a drawing. */
function nodesOf(doc: CircuitDoc): Map<string, string> {
  let found = nodes.get(doc)
  if (!found) {
    found = terminalNets(doc)
    nodes.set(doc, found)
  }
  return found
}

/**
 * The wires of the electrical node a terminal is on: every wire joined to
 * it, through junctions and through net labels of the same name, as the
 * circuit joins them. Empty for a terminal nothing is wired to.
 */
export function nodeWires(doc: CircuitDoc, terminal: Terminal): ReadonlySet<string> {
  const all = nodesOf(doc)
  const node = all.get(terminalKey(terminal))
  if (node === undefined) return NO_WIRES
  const wires = new Set<string>()
  for (const wire of Object.values(doc.wires)) {
    if (all.get(terminalKey(wire.from)) === node) wires.add(wire.id)
  }
  return wires
}

/**
 * How many digits the node a terminal is on carries: the width of the
 * terminal itself when it is a pin of a built-in part, else of the first
 * such pin wired to it. Undefined when no pin there tells, as for a pin of
 * a named circuit, whose width is set inside it.
 */
export function nodeWidth(doc: CircuitDoc, terminal: Terminal): number | undefined {
  const own = pinWidth(doc, terminal)
  if (own !== undefined) return own
  const all = nodesOf(doc)
  const node = all.get(terminalKey(terminal))
  if (node === undefined) return undefined
  for (const wire of Object.values(doc.wires)) {
    if (all.get(terminalKey(wire.from)) !== node) continue
    const width = pinWidth(doc, wire.from) ?? pinWidth(doc, wire.to)
    if (width !== undefined) return width
  }
  return undefined
}

/** The pins a new wire can go to, and those it cannot, being of another width. */
export interface PinMarks {
  readonly fit: readonly Point[]
  readonly misfit: readonly Point[]
}

/**
 * While a wire of `width` digits is drawn: where the pins of that width
 * are, and where those of another are. A pin whose width is not known here
 * (a named circuit's) is in neither, and so is the pin the wire starts
 * from (`except`, a `terminalKey`). Undefined when every pin fits, as in a
 * circuit of plain wires: then there is nothing to tell apart.
 */
export function pinMarks(doc: CircuitDoc, width: number, except?: string): PinMarks | undefined {
  const fit: Point[] = []
  const misfit: Point[] = []
  for (const component of Object.values(doc.components)) {
    for (const pin of symbolOf(component).pins) {
      const terminal: Terminal = { kind: 'pin', component: component.id, port: pin.name }
      if (terminalKey(terminal) === except) continue
      const size = pinWidth(doc, terminal)
      const end = size === undefined ? undefined : terminalEnd(doc, terminal)
      if (!end) continue
      ;(size === width ? fit : misfit).push(end.pos)
    }
  }
  return misfit.length > 0 ? { fit, misfit } : undefined
}
