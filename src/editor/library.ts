import { SUB_TYPE } from './document.ts'
import type { CircuitDoc, DocComponent } from './document.ts'
import type { Circuit, Circuits, LibraryMark } from './subcircuit.ts'

/*
 * The circuit library is kept by the browser for all projects. An entry is
 * a named circuit with every circuit it uses, written as a small project.
 * A project takes its own copy, and each copied circuit keeps a mark of
 * the entry, its version and its id there, so a newer version can be
 * offered and put in its place.
 */

/** The circuits `id` uses, however deep, each before the circuits that use it, and `id` last. */
export function circuitsUsedBy(circuits: Circuits, id: string): string[] {
  const order: string[] = []
  const seen = new Set<string>()
  const visit = (at: string): void => {
    if (seen.has(at) || !Object.hasOwn(circuits, at)) return
    seen.add(at)
    for (const part of Object.values(circuits[at].doc.components)) {
      if (part.type === SUB_TYPE && part.sub) visit(part.sub.circuit)
    }
    order.push(at)
  }
  visit(id)
  return order
}

/** A drawing whose named-circuit parts name circuits by their new ids. */
function remapDoc(doc: CircuitDoc, idFor: ReadonlyMap<string, string>): CircuitDoc {
  let components: Record<string, DocComponent> | undefined
  for (const part of Object.values(doc.components)) {
    const target = part.type === SUB_TYPE ? part.sub?.circuit : undefined
    const next = target === undefined ? undefined : idFor.get(target)
    if (part.sub && next !== undefined && next !== target) {
      components ??= { ...doc.components }
      components[part.id] = { ...part, sub: { ...part.sub, circuit: next } }
    }
  }
  return components ? { ...doc, components } : doc
}

/** The circuits with new ids, and the parts inside that stand for one of them following. */
export function remapCircuits(list: readonly Circuit[], idFor: ReadonlyMap<string, string>): Circuit[] {
  return list.map((circuit) => ({ ...circuit, id: idFor.get(circuit.id) ?? circuit.id, doc: remapDoc(circuit.doc, idFor) }))
}

/** What putting a circuit in the library writes, and the marks its circuits in the project then get. */
export interface LibraryCut {
  /** The entry: the circuit and those it uses, by their ids in the entry, the circuit last. */
  readonly circuits: readonly Circuit[]
  /** The id of the circuit in the entry. */
  readonly top: string
  /** The new mark of each circuit of the project that went in, by its id in the project. */
  readonly marks: Readonly<Record<string, LibraryMark>>
}

/**
 * Cuts circuit `id` with what it uses out of a project, for library entry
 * `entry` at `version`. A circuit that was already part of that entry
 * keeps its id there, so a project that has the entry knows it again; the
 * others take ids not used yet. Marks of other entries are dropped.
 */
export function cutForLibrary(circuits: Circuits, id: string, entry: string, version: number): LibraryCut {
  const ids = circuitsUsedBy(circuits, id)
  const idFor = new Map<string, string>()
  const taken = new Set<string>()
  for (const at of ids) {
    const mark = circuits[at].library
    if (mark?.entry === entry && !taken.has(mark.origin)) {
      idFor.set(at, mark.origin)
      taken.add(mark.origin)
    }
  }
  let next = 1
  for (const at of ids) {
    if (idFor.has(at)) continue
    while (taken.has(`k${next}`)) next++
    idFor.set(at, `k${next}`)
    taken.add(`k${next}`)
  }
  const marks: Record<string, LibraryMark> = {}
  const list = ids.map((at): Circuit => {
    marks[at] = { entry, version, origin: idFor.get(at)! }
    const { library: _mark, steps: _steps, tests: _tests, challenge: _challenge, ...circuit } = circuits[at]
    return circuit
  })
  return { circuits: remapCircuits(list, idFor), top: idFor.get(id)!, marks }
}

/** The circuits of a project that came from library entry `entry`, with an older version than `version`. */
export function behindLibrary(circuits: Circuits, entry: string, version: number): Circuit[] {
  return Object.values(circuits).filter((circuit) => circuit.library?.entry === entry && circuit.library.version < version)
}

/** Whether a project has circuits from library entry `entry`. */
export function hasFromLibrary(circuits: Circuits, entry: string): boolean {
  return Object.values(circuits).some((circuit) => circuit.library?.entry === entry)
}
