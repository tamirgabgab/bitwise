/*
 * The circuit library the browser keeps for all projects, under one key.
 * Each entry is a named circuit and those it uses, written as the text of
 * a small project file. Storage can be missing, full or switched off, so
 * nothing here throws: a write that fails says so by returning false.
 */

import { MAX_FILE_LENGTH } from './projectFile.ts'

const LIBRARY_KEY = 'cedar-logic.library'

/** The most entries the library keeps. */
export const MAX_LIBRARY_ENTRIES = 50

export interface LibraryEntry {
  /** Stays the same from one version to the next. */
  readonly id: string
  readonly name: string
  /** Goes up by one each time the entry is put in again. */
  readonly version: number
  /** When it was put in, in milliseconds since 1970. */
  readonly saved: number
  readonly inputs: number
  readonly outputs: number
  /** The circuit and those it uses, as the text of a project file. */
  readonly text: string
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 10_000 ? value : 0

/** The entries, newest first; whatever is not an entry is left out. */
export function readCircuitLibrary(): LibraryEntry[] {
  let data: unknown
  try {
    data = JSON.parse(storage()?.getItem(LIBRARY_KEY) ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(data)) return []
  const entries: LibraryEntry[] = []
  const seen = new Set<string>()
  for (const item of data.slice(0, MAX_LIBRARY_ENTRIES) as Record<string, unknown>[]) {
    if (
      typeof item?.id === 'string' &&
      /^[A-Za-z][\w-]{0,31}$/.test(item.id) &&
      !seen.has(item.id) &&
      typeof item.name === 'string' &&
      typeof item.version === 'number' &&
      Number.isInteger(item.version) &&
      item.version >= 1 &&
      typeof item.saved === 'number' &&
      typeof item.text === 'string' &&
      item.text.length <= MAX_FILE_LENGTH
    ) {
      seen.add(item.id)
      entries.push({
        id: item.id,
        name: item.name.slice(0, 60),
        version: item.version,
        saved: item.saved,
        inputs: count(item.inputs),
        outputs: count(item.outputs),
        text: item.text,
      })
    }
  }
  return entries.sort((a, b) => b.saved - a.saved)
}

function write(entries: readonly LibraryEntry[]): boolean {
  const store = storage()
  if (!store) return false
  try {
    store.setItem(LIBRARY_KEY, JSON.stringify(entries))
    return true
  } catch {
    return false
  }
}

/**
 * Puts an entry in the library, in place of one with the same id. False
 * when it could not be kept: storage is off or full, or the library holds
 * as many entries as it can.
 */
export function saveLibraryEntry(entry: LibraryEntry): boolean {
  if (entry.text.length > MAX_FILE_LENGTH) return false
  const others = readCircuitLibrary().filter((item) => item.id !== entry.id)
  if (others.length >= MAX_LIBRARY_ENTRIES) return false
  return write([entry, ...others])
}

/** Takes an entry out of the library. */
export function deleteLibraryEntry(id: string): boolean {
  return write(readCircuitLibrary().filter((item) => item.id !== id))
}

/** Calls `onChange` when another tab changes the library. */
export function watchCircuitLibrary(onChange: () => void): () => void {
  const listener = (event: StorageEvent): void => {
    if (event.key === LIBRARY_KEY) onChange()
  }
  globalThis.addEventListener?.('storage', listener)
  return () => globalThis.removeEventListener?.('storage', listener)
}
