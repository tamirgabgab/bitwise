import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { open, save } from '@tauri-apps/plugin-dialog'
import { readTextFile, stat, writeFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { relaunch } from '@tauri-apps/plugin-process'
import { check } from '@tauri-apps/plugin-updater'
import type { Update } from '@tauri-apps/plugin-updater'
import { t } from '../i18n/index.ts'
import { fileHooks } from '../io/index.ts'
import type { PickedFile } from '../io/index.ts'
import { openPickedProject } from './persistence.ts'
import { toast } from './toasts.ts'

/*
 * The window of the desktop app (`src-tauri`). Only the build for it loads
 * this module (`vite build --mode desktop`). Saving and opening go through
 * the system's own file dialogs to real files instead of downloads, a
 * project is saved as a `.bitwise` file, and the file the app was opened
 * with, by a double click, is opened as a project of the list. A newer
 * release, signed with the key whose public half the app carries, is
 * offered once a start and installed only when the user says so.
 */

/** The extension of a project file of the desktop app; the system opens it with the app. */
const PROJECT = 'bitwise'

/** A file of the web app's kind, as the desktop app saves it. */
function desktopName(fileName: string): string {
  return fileName.replace(/\.bitwise\.json$/i, `.${PROJECT}`)
}

/** What the dialog offers to pick, from an `accept` list such as `.json,application/json`. */
function extensionsOf(accept: string): string[] {
  const listed = accept
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.startsWith('.'))
    .map((item) => item.slice(1))
  // Where a project file can be opened, so can the desktop app's own.
  return listed.includes('json') ? [PROJECT, ...listed] : listed
}

function kindOf(extension: string): string {
  if (extension === PROJECT || extension === 'json') return t('Bitwise project')
  if (extension === 'svg') return t('SVG picture')
  if (extension === 'png') return t('PNG picture')
  if (extension === 'circ') return t('Logisim circuit')
  if (extension === 'v') return t('Verilog')
  if (extension === 'vcd') return t('VCD waves')
  if (extension === 'hex' || extension === 'ihex' || extension === 'ihx' || extension === 'raw') return t('Words of a memory')
  if (extension === 'asm' || extension === 's') return t('Assembler program')
  return t('File')
}

const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path

/** Asks where to save a file of this name; null when the user cancels. */
async function savePath(fileName: string): Promise<string | null> {
  const name = desktopName(fileName)
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  return save({
    defaultPath: name,
    filters: extension === '' ? [] : [{ name: kindOf(extension), extensions: [extension] }],
  })
}

async function saveFile(fileName: string, text: string): Promise<void> {
  const path = await savePath(fileName)
  if (path) await writeTextFile(path, text)
}

async function saveBytes(fileName: string, bytes: Blob): Promise<void> {
  const path = await savePath(fileName)
  if (path) await writeFile(path, new Uint8Array(await bytes.arrayBuffer()))
}

async function pickFile(accept: string, maxBytes: number): Promise<PickedFile | null> {
  const extensions = extensionsOf(accept)
  const path = await open({
    multiple: false,
    directory: false,
    filters: extensions.length === 0 ? [] : [{ name: kindOf(extensions[0]), extensions }],
  })
  if (typeof path !== 'string') return null
  const name = baseName(path)
  // A file can come from anyone; a huge one is not read at all.
  if ((await stat(path)).size > maxBytes) return { name }
  return { name, text: await readTextFile(path) }
}

/** The text opened last from the system, so a file handed over twice opens once. */
let lastOpened: string | undefined

function openHanded(file: PickedFile): void {
  if (file.text !== undefined && file.text === lastOpened) return
  lastOpened = file.text
  void openPickedProject(file)
}

/** How long after the start the app looks for a newer release, so the first screen comes first. */
const UPDATE_DELAY = 5000

/** Installs `update` and starts the app again on it. */
async function install(update: Update): Promise<void> {
  toast(t('Downloading Bitwise {version}…', { version: update.version }))
  try {
    await update.downloadAndInstall()
    await relaunch()
  } catch {
    toast(t('The update could not be installed. Bitwise will offer it again at the next start.'))
  }
}

/** Looks for a newer release and offers it. No network, or no release yet, says nothing. */
async function offerUpdate(): Promise<void> {
  try {
    const update = await check()
    if (!update) return
    toast(t('Bitwise {version} is ready to install.', { version: update.version }), {
      action: t('Install and restart'),
      run: () => void install(update),
    })
  } catch {
    // Offline, or the release has no update files: try again next time.
  }
}

export function startDesktop(): void {
  fileHooks.save = (fileName, text) => void saveFile(fileName, text)
  fileHooks.saveBytes = (fileName, bytes) => void saveBytes(fileName, bytes)
  fileHooks.pick = pickFile
  // macOS hands over a file the app is asked to open while it runs.
  void listen<PickedFile>('open-file', (event) => openHanded(event.payload))
  void invoke<PickedFile | null>('opened_file').then((file) => {
    if (file) openHanded(file)
  })
  setTimeout(() => void offerUpdate(), UPDATE_DELAY)
}
