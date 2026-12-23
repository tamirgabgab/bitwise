import { selectionDoc } from './document.ts'
import { cutForLibrary } from './library.ts'
import type { Circuit, Circuits } from './subcircuit.ts'

/** A name no circuit of a project can have (`isSafeId` wants a letter first), for the copy while it is cut. */
const COPY = '-copy-'

/** What goes on the system's clipboard: the copy and the named circuits it uses. */
export interface ClipboardCut {
  /** The circuits, each before those that use it, the copy last. */
  readonly circuits: readonly Circuit[]
  /** The id of the copy among them. */
  readonly top: string
}

/**
 * The selection of circuit `active` as a circuit of its own, with every
 * named circuit it uses, so it can be pasted into another tab or project
 * (`pasteCircuits` in the store). Undefined when nothing is selected.
 */
export function cutForClipboard(
  circuits: Circuits,
  active: string,
  selection: Iterable<string>,
): ClipboardCut | undefined {
  const circuit = circuits[active]
  if (!circuit) return undefined
  const doc = selectionDoc(circuit.doc, selection)
  if (Object.keys(doc.components).length === 0 && Object.keys(doc.junctions).length === 0) return undefined
  const cut = cutForLibrary({ ...circuits, [COPY]: { id: COPY, name: circuit.name, doc } }, COPY, COPY, 1)
  return { circuits: cut.circuits, top: cut.top }
}
