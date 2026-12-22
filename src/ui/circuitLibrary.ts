import { create } from 'zustand'
import { behindLibrary, cutForLibrary, fromProjectData, hasFromLibrary, interfaceOf, toProjectData, useEditor } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import {
  MAX_LIBRARY_ENTRIES,
  deleteLibraryEntry,
  parseProject,
  readCircuitLibrary,
  saveLibraryEntry,
  serializeProject,
  watchCircuitLibrary,
} from '../io/index.ts'
import type { LibraryEntry } from '../io/index.ts'
import { toast } from './toasts.ts'

/*
 * The circuit library in the app: putting the open circuit in, taking an
 * entry into the project, and offering a newer version of an entry the
 * project already has.
 */

interface CircuitLibraryState {
  readonly entries: readonly LibraryEntry[]
}

export const useCircuitLibrary = create<CircuitLibraryState>()(() => ({ entries: readCircuitLibrary() }))

function refresh(): void {
  useCircuitLibrary.setState({ entries: readCircuitLibrary() })
}

/** A new id for an entry: a letter, then the time and a little chance. */
function newEntryId(): string {
  return `l${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 4).toString(36)}`
}

/**
 * Puts the open circuit, with every circuit it uses, in the library. A
 * circuit that came from the library goes back in as the next version of
 * its entry; any other starts an entry of its own.
 */
export function putOpenCircuitInLibrary(): void {
  const { circuits, active, settings } = useEditor.getState()
  const circuit = circuits[active]
  const known = readCircuitLibrary().find((entry) => entry.id === circuit.library?.entry)
  const id = known?.id ?? newEntryId()
  const version = (known?.version ?? 0) + 1
  const cut = cutForLibrary(circuits, active, id, version)
  const text = serializeProject(
    toProjectData({
      circuits: Object.fromEntries(cut.circuits.map((each) => [each.id, each])),
      order: cut.circuits.map((each) => each.id),
      active: cut.top,
      settings,
    }),
  )
  const pins = interfaceOf(circuit.doc)
  const saved = saveLibraryEntry({
    id,
    name: circuit.name,
    version,
    saved: Date.now(),
    inputs: pins.inputs.length,
    outputs: pins.outputs.length,
    text,
  })
  refresh()
  if (!saved) {
    toast(
      readCircuitLibrary().length >= MAX_LIBRARY_ENTRIES && !known
        ? t('The library holds at most {most} circuits. Delete one to make room.', { most: MAX_LIBRARY_ENTRIES })
        : t('The browser would not keep the library. Its storage may be full or switched off.'),
    )
    return
  }
  useEditor.getState().markLibrary(cut.marks)
  toast(
    known
      ? t('Put version {version} of “{name}” in the library', { version, name: circuit.name })
      : t('Put “{name}” in the library', { name: circuit.name }),
  )
}

/**
 * Takes an entry into the open project: as new circuits, or in place of
 * the older version the project has. Says what happened.
 */
export function takeFromLibrary(entry: LibraryEntry): void {
  let list
  let top
  try {
    const project = fromProjectData(parseProject(entry.text))
    list = project.order.map((id) => project.circuits[id])
    top = project.active
  } catch {
    toast(t('“{name}” in the library could not be read.', { name: entry.name }))
    return
  }
  const result = useEditor.getState().takeFromLibrary(entry.id, entry.version, list, top)
  if ('problem' in result) toast(result.problem)
  else if (result.replaced) toast(t('Brought “{name}” up to version {version}', { name: entry.name, version: entry.version }))
  else toast(t('Added “{name}” from the library', { name: entry.name }))
}

/** Takes an entry out of the library. The projects that took it keep their copies. */
export function removeFromLibrary(entry: LibraryEntry): void {
  deleteLibraryEntry(entry.id)
  refresh()
}

/** Where an entry stands for the open project: not in it, in it, or in it at an older version. */
export function entryState(entry: LibraryEntry): 'absent' | 'current' | 'behind' {
  const { circuits } = useEditor.getState()
  if (behindLibrary(circuits, entry.id, entry.version).length > 0) return 'behind'
  return hasFromLibrary(circuits, entry.id) ? 'current' : 'absent'
}

/**
 * Keeps the library up to date with other tabs, and offers once a session
 * each newer version of an entry the open project has an older copy of.
 */
export function watchLibraryUpdates(): void {
  watchCircuitLibrary(refresh)
  const offered = new Set<string>()
  const check = (): void => {
    for (const entry of useCircuitLibrary.getState().entries) {
      const key = `${entry.id}@${entry.version}`
      if (offered.has(key) || entryState(entry) !== 'behind') continue
      offered.add(key)
      toast(t('A newer “{name}” is in the library', { name: entry.name }), {
        action: t('Update'),
        run: () => takeFromLibrary(entry),
      })
    }
  }
  useEditor.subscribe((state, previous) => {
    if (state.epoch !== previous.epoch) check()
  })
  useCircuitLibrary.subscribe(check)
  check()
}
