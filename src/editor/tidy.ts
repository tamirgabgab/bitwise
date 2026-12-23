import { deleteItems, terminalKey } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { unbendWire } from './wireShape.ts'

/*
 * Cleaning up a drawing in one edit: what is left over from editing and
 * changes nothing in the circuit goes. A wire drawn twice between the same
 * two ends, or from an end to itself; a junction with one wire or none,
 * with the wire that only reaches it; and a junction that only bends a
 * wire, which then takes the automatic route between its ends, as the
 * wire's own Automatic route would give it.
 */

/** What cleaning up took away. */
export interface Tidied {
  readonly doc: CircuitDoc
  /** Junctions taken away. */
  readonly junctions: number
  /** Wires taken away, counting each run of a bent wire made one as the pieces it lost. */
  readonly wires: number
}

/** How many wires end on each junction. */
function degrees(doc: CircuitDoc): Map<string, number> {
  const count = new Map<string, number>()
  for (const wire of Object.values(doc.wires)) {
    for (const end of [wire.from, wire.to]) {
      if (end.kind === 'junction') count.set(end.junction, (count.get(end.junction) ?? 0) + 1)
    }
  }
  return count
}

/** Cleans up a drawing. Returns the same document when there is nothing to take away. */
export function tidyCircuit(doc: CircuitDoc): Tidied {
  let next = doc

  // A wire that doubles another, or goes from an end back to it.
  const seen = new Set<string>()
  const doubled: string[] = []
  for (const wire of Object.values(next.wires)) {
    const a = terminalKey(wire.from)
    const b = terminalKey(wire.to)
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`
    if (a === b || seen.has(pair)) doubled.push(wire.id)
    else seen.add(pair)
  }
  // A junction no wire ends on; taking wires away takes such junctions away too.
  const count = degrees(next)
  const bare = Object.keys(next.junctions).filter((id) => !count.has(id))
  if (doubled.length + bare.length > 0) next = deleteItems(next, [...doubled, ...bare])

  // A junction with one wire is the end of a stub that joins nothing; taking it may leave another.
  for (;;) {
    const count = degrees(next)
    const stubs = Object.values(next.wires).filter(
      (wire) =>
        (wire.from.kind === 'junction' && count.get(wire.from.junction) === 1) ||
        (wire.to.kind === 'junction' && count.get(wire.to.junction) === 1),
    )
    if (stubs.length === 0) break
    next = deleteItems(
      next,
      stubs.map((wire) => wire.id),
    )
  }

  // A junction with two wires only bends the run it is on.
  for (let changed = true; changed; ) {
    changed = false
    const count = degrees(next)
    for (const wire of Object.values(next.wires)) {
      const bends = [wire.from, wire.to].some((end) => end.kind === 'junction' && count.get(end.junction) === 2)
      if (!bends) continue
      const straight = unbendWire(next, wire.id)
      if (!straight) continue
      next = straight.doc
      changed = true
      break
    }
  }

  if (next === doc) return { doc, junctions: 0, wires: 0 }
  return {
    doc: next,
    junctions: Object.keys(doc.junctions).length - Object.keys(next.junctions).length,
    wires: Object.keys(doc.wires).length - Object.keys(next.wires).length,
  }
}
