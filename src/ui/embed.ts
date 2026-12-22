import { create } from 'zustand'
import { canvasMode, useEditor } from '../editor/index.ts'
import { ProjectFileError, parseProject, readShareFragment, unpackShared, withoutEmbed } from '../io/index.ts'
import { t } from '../i18n/index.ts'

/*
 * The read-only page to embed in another site: a share link with `embed=1`
 * opens the project it carries on a canvas alone, with a run button and a
 * link to the whole app. Nothing is kept in the browser's list of projects.
 */

interface EmbedState {
  /** The name the link gives the project. */
  readonly name: string
  /** Why the link could not be opened, or null. */
  readonly error: string | null
  /** Whether the project is on the canvas. */
  readonly ready: boolean
}

export const useEmbed = create<EmbedState>()(() => ({ name: '', error: null, ready: false }))

/** Whether the address asks for the embedded page. */
export function isEmbedAddress(hash: string): boolean {
  try {
    return readShareFragment(hash)?.embed === true
  } catch {
    return false
  }
}

/** The same project in the whole app, to open in a tab of its own. */
export function wholeAppLink(): string {
  return `${location.origin}${location.pathname}${location.search}#${withoutEmbed(location.hash)}`
}

/** Opens the project of the address on a canvas that edits nothing. */
export async function startEmbed(): Promise<void> {
  canvasMode.readOnly = true
  try {
    const shared = readShareFragment(location.hash)
    if (shared === null) throw new ProjectFileError(t('The link carries no project.'))
    const data = parseProject(await unpackShared(shared.data))
    useEditor.getState().loadProject(data)
    useEmbed.setState({ name: shared.name, ready: true })
  } catch (error) {
    useEmbed.setState({
      error: error instanceof ProjectFileError ? t(error.message) : t('It is not a project file this app can read.'),
    })
  }
}
