import { create } from 'zustand'
import type { DocComponent } from './document.ts'
import type { Circuit } from './subcircuit.ts'

/*
 * Finding parts in a project: by the name the user gave them, the text of a
 * label or a frame, the name of a net label or of the circuit a part
 * stands for, and what the part is called. The open circuit comes first,
 * then the others in the order of their tabs; within a circuit the parts
 * are read like a page, top to bottom, then along the line.
 */

/** One part found: the circuit it is in and its id there. */
export interface FindMatch {
  readonly circuit: string
  readonly part: string
}

/**
 * What a part is called, in every way it can be looked for: its type's name
 * in the open language and in English. The editor does not know the names
 * of the parts, so the interface gives them.
 */
export type TypeWords = (part: DocComponent) => readonly string[]

/** The words a part is found by. */
export function partFindWords(part: DocComponent, typeWords: TypeWords): string[] {
  const words = [...typeWords(part)]
  if (part.label) words.push(part.label)
  if (part.text) words.push(part.text)
  if (part.sub) words.push(part.sub.name)
  return words
}

/** The words of a query, each to be found somewhere in a part's words. */
function queryWords(query: string): string[] {
  return query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
}

/** Every part whose words hold every word of the query, the open circuit's first. */
export function findParts(
  project: {
    readonly circuits: Readonly<Record<string, Circuit>>
    readonly order: readonly string[]
    readonly active: string
  },
  query: string,
  typeWords: TypeWords,
): FindMatch[] {
  const words = queryWords(query)
  if (words.length === 0) return []
  const order = [project.active, ...project.order.filter((id) => id !== project.active)]
  const found: FindMatch[] = []
  for (const circuit of order) {
    if (!Object.hasOwn(project.circuits, circuit)) continue
    const parts = Object.values(project.circuits[circuit].doc.components)
      .filter((part) => {
        const text = partFindWords(part, typeWords).join(' ').toLocaleLowerCase()
        return words.every((word) => text.includes(word))
      })
      .sort((a, b) => a.pos.y - b.pos.y || a.pos.x - b.pos.x || a.id.localeCompare(b.id))
    for (const part of parts) found.push({ circuit, part: part.id })
  }
  return found
}

/**
 * The parts found in the open circuit while the search is open, ringed on
 * the canvas. Set by the search bar, cleared when it closes.
 */
export const useFindMarks = create<{ readonly circuit: string | null; readonly parts: ReadonlySet<string> }>()(
  () => ({ circuit: null, parts: new Set() }),
)
