import { canvasHooks, cutForClipboard, fromProjectData, looksLikeTable, toProjectData, useEditor } from '../editor/index.ts'
import { parseProject, serializeProject } from '../io/index.ts'
import { useChrome } from './chrome.ts'
import { toast } from './toasts.ts'

/*
 * Copying between tabs and projects. A copy also goes on the system's
 * clipboard as the text of a small project file: the copied parts as a
 * circuit of their own, with every named circuit they use. A paste of such
 * text that this tab did not write is read like any file from anyone
 * (`parseProject`) and goes in through `pasteCircuits`. Text this tab wrote
 * or took already pastes the tab's own clipboard, so the copies stagger.
 * A table, such as rows copied from a spreadsheet, opens the window that
 * builds it as a new circuit (`TableDialog.tsx`).
 */

let written: string | undefined
let taken: string | undefined

/** The text of the selection of the open circuit, as the system's clipboard gets it. */
export function selectionText(): string | undefined {
  const { circuits, active, selection, settings } = useEditor.getState()
  const cut = cutForClipboard(circuits, active, selection)
  if (!cut) return undefined
  return serializeProject(
    toProjectData({
      circuits: Object.fromEntries(cut.circuits.map((circuit) => [circuit.id, circuit])),
      order: cut.circuits.map((circuit) => circuit.id),
      active: cut.top,
      settings,
    }),
  )
}

/** Puts the selection on the system's clipboard too. A browser that refuses leaves the tab's own copy. */
export function copyToSystem(): void {
  const text = selectionText()
  if (text === undefined) return
  written = text
  navigator.clipboard?.writeText(text).catch(() => undefined)
}

/**
 * Pastes text from the system's clipboard when it holds parts copied in
 * another tab or project. True when it took the text, false when the tab's
 * own clipboard should be pasted instead.
 */
export function pasteFromSystem(text: string): boolean {
  if (text === written || text === taken) return false
  // A table from a spreadsheet opens the window that builds it as a circuit.
  if (looksLikeTable(text)) {
    useChrome.getState().openTable(text)
    return true
  }
  if (!text.trimStart().startsWith('{')) return false
  let project
  try {
    project = fromProjectData(parseProject(text))
  } catch {
    // Not a project, or one this app would not open: not parts to paste.
    return false
  }
  const problem = useEditor.getState().pasteCircuits(
    project.order.map((id) => project.circuits[id]),
    project.active,
  )
  if (problem) toast(problem.problem)
  else taken = text
  return true
}

/** Pastes from the command search: the system's clipboard when the browser hands it over, else the tab's own. */
export async function pasteAnywhere(): Promise<void> {
  const text = await navigator.clipboard?.readText().catch(() => '')
  if (!text || !pasteFromSystem(text)) useEditor.getState().paste()
}

/** Lets the canvas copy to and paste from the system's clipboard. */
export function connectSystemClipboard(): void {
  canvasHooks.copied = copyToSystem
  canvasHooks.pasteText = pasteFromSystem
}
