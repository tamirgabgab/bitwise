import { create } from 'zustand'
import { challengeById } from '../editor/index.ts'

/**
 * The challenge levels solved in this browser, each with the fewest gates
 * it was solved in. Kept by the browser, never in a project, so a level
 * shared in a file does not count as solved by whoever opens it.
 */

const KEY = 'cedar-logic.challenges'

interface ProgressState {
  /** The fewest gates each solved level took, by level id. */
  readonly best: Readonly<Record<string, number>>
  /** Notes a level solved in some number of gates; keeps the fewer. */
  record(id: string, gates: number): void
}

function load(): Record<string, number> {
  try {
    const data = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') as unknown
    if (typeof data !== 'object' || data === null) return {}
    const best: Record<string, number> = {}
    for (const [id, gates] of Object.entries(data)) {
      if (challengeById(id) && Number.isInteger(gates) && (gates as number) >= 0) best[id] = gates as number
    }
    return best
  } catch {
    // Storage can be unavailable or hold something else; start with nothing solved.
    return {}
  }
}

export const useProgress = create<ProgressState>()((set, get) => ({
  best: load(),
  record(id, gates) {
    const now = get().best
    if (Object.hasOwn(now, id) && now[id] <= gates) return
    const best = { ...now, [id]: gates }
    set({ best })
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(best))
    } catch {
      // Not being able to remember a level is harmless.
    }
  },
}))
