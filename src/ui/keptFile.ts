import { create } from 'zustand'
import { fileHooks } from '../io/index.ts'
import { t } from '../i18n/index.ts'
import { toast } from './toasts.ts'

/*
 * Keeping the open project in a file on this computer: the user picks the
 * file once (the File System Access API, in Chrome and Edge), and every
 * change is written to it from then on, until the tab closes or another
 * project opens. Nothing about the file is remembered after a reload; the
 * user picks it again. The desktop app saves real files its own way, and a
 * browser without the API does not offer it.
 */

/** What the browser hands back for a file it lets the page write. */
interface WritableFile {
  readonly name: string
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>
}

type SavePicker = (options: {
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<WritableFile>

/** The name of the file the project goes to, or null when it goes to none. */
export const useKeptFile = create<{ readonly name: string | null }>()(() => ({ name: null }))

let file: WritableFile | null = null
/** The text waiting to be written once the write under way is done. */
let pending: string | null = null
let writing: Promise<void> | null = null

function savePicker(): SavePicker | undefined {
  const picker = (globalThis as { showSaveFilePicker?: unknown }).showSaveFilePicker
  return typeof picker === 'function' ? (picker as SavePicker).bind(globalThis) : undefined
}

/** Whether this browser lets the page keep writing a file the user picked. */
export function canKeepFile(): boolean {
  return fileHooks.save === null && savePicker() !== undefined
}

/**
 * Asks for a file and writes the project to it now and after every change.
 * `text` gives the project as it is when each write starts.
 */
export async function keepFile(suggestedName: string, text: () => string): Promise<void> {
  const picker = savePicker()
  if (!picker) return
  let chosen: WritableFile
  try {
    chosen = await picker({
      suggestedName,
      types: [{ description: t('Bitwise project'), accept: { 'application/json': ['.json'] } }],
    })
  } catch (error) {
    // Closing the dialog is not a failure.
    if (error instanceof DOMException && error.name === 'AbortError') return
    toast(t('The file could not be chosen. Your work is still kept in this browser.'))
    return
  }
  file = chosen
  useKeptFile.setState({ name: chosen.name })
  await writeKeptFile(text())
  if (file === chosen) toast(t('Every change now goes to {name}, until this tab closes.', { name: chosen.name }))
}

/**
 * Writes the project to the kept file, if there is one. Writes never run
 * two at a time: a text that comes while one is under way waits, and only
 * the latest is written. Resolves when the file is up to date.
 */
export function writeKeptFile(text: string): Promise<void> {
  if (!file) return Promise.resolve()
  pending = text
  writing ??= (async () => {
    while (pending !== null && file) {
      const target: WritableFile = file
      const next = pending
      pending = null
      try {
        const stream = await target.createWritable()
        await stream.write(next)
        await stream.close()
      } catch {
        if (file === target) {
          stopKeepingFile()
          toast(
            t('Stopped saving to {name}: the file could not be written. Your work is still kept in this browser.', {
              name: target.name,
            }),
          )
        }
      }
    }
    writing = null
  })()
  return writing
}

/** Stops writing to the file; what it holds stays as it is. */
export function stopKeepingFile(): void {
  file = null
  pending = null
  useKeptFile.setState({ name: null })
}

/** Lets go of the file because another project is taking the open one's place, and says so. */
export function releaseKeptFile(): void {
  const name = useKeptFile.getState().name
  if (name === null) return
  stopKeepingFile()
  toast(t('Stopped saving to {name}: another project is open now.', { name }))
}
