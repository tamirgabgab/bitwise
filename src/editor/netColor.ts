import { terminalNets } from './connectivity.ts'
import { terminalKey } from './document.ts'
import type { CircuitDoc, DocWire, Terminal } from './document.ts'

/*
 * A color the user gives a net, to find it again in a large drawing. It is
 * kept on the wires of the net, like the format of a bus, so it is saved
 * with the drawing, and any wire of a net that has one gives it to all of
 * them. It is drawn as a soft band under the wires: the wire itself keeps
 * the color of its value.
 */

/** How many colors a net can be given: the CSS `--lamp-1` to `--lamp-5`. */
export const NET_COLORS = 5

const colorsOf = new WeakMap<CircuitDoc, ReadonlyMap<string, number>>()

/** The color of every wire whose net has one, by wire id. Kept per drawing. */
export function wireColors(doc: CircuitDoc): ReadonlyMap<string, number> {
  let found = colorsOf.get(doc)
  if (!found) {
    const byWire = new Map<string, number>()
    const colored = Object.values(doc.wires).filter((wire) => wire.color)
    if (colored.length > 0) {
      const nets = terminalNets(doc)
      const byNet = new Map<string, number>()
      for (const wire of colored) {
        const net = nets.get(terminalKey(wire.from))
        if (net !== undefined && !byNet.has(net)) byNet.set(net, wire.color!)
      }
      for (const wire of Object.values(doc.wires)) {
        const net = nets.get(terminalKey(wire.from))
        const color = net === undefined ? undefined : byNet.get(net)
        if (color) byWire.set(wire.id, color)
      }
    }
    found = byWire
    colorsOf.set(doc, found)
  }
  return found
}

/** The color of the net at `terminal`, 0 when it has none. */
export function colorAt(doc: CircuitDoc, terminal: Terminal): number {
  const nets = terminalNets(doc)
  const net = nets.get(terminalKey(terminal))
  if (net === undefined) return 0
  const wire = Object.values(doc.wires).find((each) => nets.get(terminalKey(each.from)) === net)
  return wire ? (wireColors(doc).get(wire.id) ?? 0) : 0
}

/**
 * Gives the net at `terminal` a color, 1 to `NET_COLORS`, or takes it away
 * with 0. The same document when nothing changes.
 */
export function setNetColor(doc: CircuitDoc, terminal: Terminal, color: number): CircuitDoc {
  const nets = terminalNets(doc)
  const net = nets.get(terminalKey(terminal))
  if (net === undefined || !Number.isInteger(color) || color < 0 || color > NET_COLORS) return doc
  let wires: Record<string, DocWire> | undefined
  for (const wire of Object.values(doc.wires)) {
    if (nets.get(terminalKey(wire.from)) !== net) continue
    if ((wire.color ?? 0) === color) continue
    wires ??= { ...doc.wires }
    const { color: _old, ...rest } = wire
    wires[wire.id] = color === 0 ? rest : { ...rest, color }
  }
  return wires ? { ...doc, wires } : doc
}
