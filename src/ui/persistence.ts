import { defaultPresetId } from '../core/index.ts'
import { create } from 'zustand'
import {
  DEFAULT_SETTINGS,
  canvasRuntime,
  challengeDoc,
  radixOf,
  isBlankProject,
  projectSnapshot,
  showStep,
  toProjectData,
  useEditor,
  useSim,
} from '../editor/index.ts'
import type { Challenge, Example, ProjectData } from '../editor/index.ts'
import {
  LONG_LINK,
  MAX_FILE_LENGTH,
  MAX_BACKUP_LENGTH,
  ProjectFileError,
  addLocal,
  addVersion,
  chooseLocal,
  createLocal,
  deleteLocal,
  downloadBlob,
  downloadText,
  duplicateLocal,
  emptyTrashLocal,
  freshName,
  listLocal,
  listVersions,
  loadLocal,
  makeBackup,
  parseBackup,
  parseProject,
  pickTextFile,
  readLocal,
  readShareFragment,
  pinLocal,
  renameLocal,
  restoreLocal,
  safeFileName,
  saveLocal,
  serializeProject,
  setAsideLocal,
  shareFragment,
  trashLocal,
  unpackShared,
  watchLocal,
  watchTrashDrops,
} from '../io/index.ts'
import type { BackupEntry, Library, PickedFile } from '../io/index.ts'
import { msg, t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { ask } from './dialogs.ts'
import { keepFile, releaseKeptFile, useKeptFile, writeKeptFile } from './keptFile.ts'
import { latestFirst } from './projectList.ts'
import { toast } from './toasts.ts'

/*
 * Where the editor and the file format meet. The browser keeps a list of
 * projects, and the open one is written to it as the user works. A project
 * goes to and from a file when they ask.
 */

interface StorageState {
  /** Whether the last attempt to keep the project in the browser worked. */
  readonly ok: boolean
  /** When the project was last kept in the browser in this tab, or null before the first time. */
  readonly savedAt: number | null
  /** The projects the browser keeps, as they were last read. */
  readonly library: Library
}

export const useStorage = create<StorageState>()(() => ({
  ok: true,
  savedAt: null,
  library: { open: null, projects: [], trash: [] },
}))

/** How long the project is left to settle before it is written. */
const SAVE_DELAY = 400

let timer: ReturnType<typeof setTimeout> | undefined

/** The project as it is now, as the text of a project file. */
export function projectText(pretty = false): string {
  return serializeProject(projectSnapshot(), pretty)
}

/** Opens the project a file's text describes. Throws if it cannot be read. */
export function openProjectText(text: string): void {
  useEditor.getState().loadProject(parseProject(text))
}

function saveNow(): void {
  forgetPendingSave()
  const ok = saveLocal(projectText())
  useStorage.setState((state) => ({ ok, savedAt: ok ? Date.now() : state.savedAt }))
  if (useKeptFile.getState().name !== null) void writeKeptFile(projectText(true))
}

function saveSoon(): void {
  if (timer !== undefined) clearTimeout(timer)
  timer = setTimeout(saveNow, SAVE_DELAY)
}

function flush(): void {
  if (timer !== undefined) saveNow()
}

/** Drops a save that is waiting, for a project that is going away. */
function forgetPendingSave(): void {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
}

function reasonOf(error: unknown): string {
  return error instanceof ProjectFileError ? t(error.message) : t('It is not a project file this app can read.')
}

/**
 * Brings back the project that was open on the last visit, and from then
 * on keeps the browser's copy current. Call once, before the first render.
 */
export function startPersistence(): void {
  // Every change to the list reaches the projects window from here on.
  watchLocal((library) => useStorage.setState({ library }))
  // Nothing leaves the trash by itself, unless a save needs the room.
  watchTrashDrops((names) =>
    toast(
      names.length === 1
        ? t('The browser’s storage was full, so “{name}” was deleted from the trash for good.', { name: names[0] })
        : t('The browser’s storage was full, so {count} projects were deleted from the trash for good.', { count: names.length }),
    ),
  )
  const stored = loadLocal()
  // The store's first project was made before the language was known, so
  // the empty one is made again: its circuit is named in the open language.
  if (stored === null) useEditor.getState().newProject()
  if (stored !== null) {
    try {
      openProjectText(stored)
      noteOpened(stored)
    } catch (error) {
      useEditor.getState().newProject()
      // Kept under another name, so the next save does not wipe it out.
      setAsideLocal()
      void ask({
        title: t('Your saved project could not be read'),
        body: t(
          '{reason}\nYou have a new, empty project now. The copy that could not be read is still kept in this browser.',
          { reason: reasonOf(error) },
        ),
        confirm: t('Start with the empty project'),
      })
    }
  }
  useStorage.setState({ library: listLocal() })

  useEditor.subscribe((state, previous) => {
    if (
      state.circuits !== previous.circuits ||
      state.order !== previous.order ||
      state.active !== previous.active ||
      state.settings !== previous.settings ||
      state.view !== previous.view
    ) {
      saveSoon()
    }
  })
  // A switch is not part of the drawing, but what it is on is saved too.
  useSim.subscribe((state, previous) => {
    if (state.pokes !== previous.pokes) saveSoon()
  })

  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush()
  })
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    if (event.code === 'KeyS') {
      event.preventDefault()
      saveProjectFile()
    } else if (event.code === 'KeyO') {
      event.preventDefault()
      void openProjectFile()
    } else if (event.code === 'KeyP') {
      // The page with its chrome is no use on paper: print the circuit alone.
      event.preventDefault()
      printCircuit()
    }
  })
}

/** The name the open project goes by: its name in the list, or its first circuit's. */
function openName(): string {
  const { circuits, order } = useEditor.getState()
  return nameIn(useStorage.getState().library, circuits[order[0]]?.name ?? '')
}

function nameIn(library: Library, firstCircuit: string): string {
  return library.projects.find((project) => project.id === library.open)?.name ?? firstCircuit
}

/** The name the open project goes by, kept current for a component. */
export function useOpenName(): string {
  const library = useStorage((state) => state.library)
  const firstCircuit = useEditor((state) => state.circuits[state.order[0]]?.name ?? '')
  return nameIn(library, firstCircuit)
}

/** Asks before something replaces a project that has work in it. */
function mayReplace(withWhat: string): Promise<boolean> {
  if (isBlankProject(useEditor.getState())) return Promise.resolve(true)
  const name = openName()
  return ask({
    title: t('Replace “{name}”?', { name }),
    body: t('{what} takes the place of “{name}”. To keep it, save it to a file first.', { what: withWhat, name }),
    confirm: t('Replace project'),
    cancel: t('Keep this project'),
    danger: true,
  })
}

/**
 * Opens a project as a new entry in the browser's list, so the one that was
 * open stays in the list untouched. An open project that is still blank is
 * reused rather than left behind. Only when the browser keeps nothing does it ask first.
 */
async function openAsNew(base: string, what: string, apply: () => void): Promise<boolean> {
  flush()
  const { open, projects } = listLocal()
  const reuse = open !== null && isBlankProject(useEditor.getState())
  const name = freshName(
    base,
    projects.filter((project) => !(reuse && project.id === open)),
  )
  if (reuse) renameLocal(open, name)
  else if (createLocal(name) === null && !(await mayReplace(what))) return false
  // The file being kept belongs to the project that was open.
  releaseKeptFile()
  apply()
  saveNow()
  return true
}

/** The name of an automatic version kept when a project is opened. */
const OPENED = msg('As it was opened')

/** Keeps a project as it was when it was opened, so the session can be undone as a whole. */
function noteOpened(text: string): void {
  const { open } = listLocal()
  if (open !== null) addVersion(open, text, t(OPENED), true)
}

/**
 * Keeps the open project, as it is now, as a version with `name`. False if
 * the browser is not keeping projects.
 */
export function saveVersion(name: string): boolean {
  saveNow()
  const { open } = listLocal()
  const version = open === null ? null : addVersion(open, projectText(), name, false)
  if (version) toast(t('Saved the version “{name}”', { name: version.name }))
  return version !== null
}

/**
 * Puts the open project back as it was in one of its versions. What it is
 * now is kept as a version first, so going back can itself be undone.
 */
export function goBackTo(versionId: string): boolean {
  saveNow()
  const { open } = listLocal()
  if (open === null) return false
  const version = listVersions(open).find((item) => item.id === versionId)
  if (!version) return false
  addVersion(open, projectText(), t('Before going back to {name}', { name: version.name }), true)
  try {
    openProjectText(version.text)
  } catch {
    toast(t('The version “{name}” could not be read. Your project is unchanged.', { name: version.name }))
    return false
  }
  saveNow()
  toast(t('Went back to “{name}”', { name: version.name }))
  return true
}

/**
 * Asks for a file on this computer and writes the open project to it after
 * every change, until the tab closes or another project opens.
 */
export function keepProjectInFile(): Promise<void> {
  flush()
  return keepFile(`${safeFileName(openName(), 'project')}.bitwise.json`, () => projectText(true))
}

/** Saves the project as a file on the user's computer. */
export function saveProjectFile(): void {
  const name = safeFileName(openName(), 'project')
  const file = `${name}.bitwise.json`
  downloadText(file, projectText(true))
  toast(t('Saved the project as {name}', { name: file }))
}

/**
 * Saves the open circuit, and every circuit it uses, as a Verilog file. The
 * writer is loaded when first asked for, like the large windows.
 */
export async function exportCircuitVerilog(): Promise<void> {
  const { circuitVerilog } = await import('../editor/verilogExport.ts')
  const { circuits, active, settings } = useEditor.getState()
  const file = circuitVerilog(circuits, active, settings.radix)
  if ('problem' in file) {
    toast(t(file.problem))
    return
  }
  const name = `${safeFileName(circuits[active].name, 'circuit')}.v`
  downloadText(name, file.text, 'text/plain')
  toast(t('Exported the circuit as {name}', { name }))
}

/**
 * Lets the user pick a Logisim file (.circ) and opens its circuits as a new
 * project. What cannot be read is named, and nothing changes.
 */
export async function openLogisimFile(): Promise<void> {
  const file = await pickTextFile('.circ', MAX_FILE_LENGTH)
  if (!file) return
  const { logisimCircuits } = await import('../editor/logisimImport.ts')
  const result =
    file.text === undefined
      ? { problem: t('The file is larger than {size} MB, more than a project can be.', { size: MAX_FILE_LENGTH / 1_000_000 }) }
      : logisimCircuits(file.text)
  if ('problem' in result) {
    await ask({
      title: t('The Logisim file could not be opened'),
      body: t('{reason}\nYour project is unchanged.', { reason: result.problem }),
      confirm: t('Close'),
    })
    return
  }
  const circuits = Object.fromEntries(result.circuits.map((circuit) => [circuit.id, circuit]))
  const data = toProjectData({
    circuits,
    order: result.circuits.map((circuit) => circuit.id),
    active: result.top,
    settings: DEFAULT_SETTINGS,
  })
  const name = file.name.replace(/\.circ$/i, '') || t('Logisim project')
  if (await openAsNew(name, t('The Logisim file “{name}”', { name }), () => useEditor.getState().loadProject(data))) {
    toast(t('Opened “{name}” from Logisim', { name }))
  }
}

/** Saves a picture of the open circuit, as it looks now, as an SVG file. */
export function exportCircuitSvg(): void {
  const svg = canvasRuntime.current?.svg()
  if (svg === undefined) return
  const { circuits, active } = useEditor.getState()
  const name = `${safeFileName(circuits[active].name, 'circuit')}.svg`
  downloadText(name, svg, 'image/svg+xml')
  toast(t('Exported the circuit as {name}', { name }))
}

/** Saves a picture of the open circuit, as it looks now, as a PNG file. */
export async function exportCircuitPng(): Promise<void> {
  const png = await canvasRuntime.current?.png()
  if (!png) {
    if (canvasRuntime.current) toast(t('This browser could not draw the picture. Try the SVG picture instead.'))
    return
  }
  const { circuits, active } = useEditor.getState()
  const name = `${safeFileName(circuits[active].name, 'circuit')}.png`
  downloadBlob(name, png)
  toast(t('Exported the circuit as {name}', { name }))
}

/**
 * Puts a PNG picture on the clipboard: of the selection when something is
 * selected, else of the whole open circuit. Says so when the browser keeps
 * pictures off the clipboard.
 */
export async function copyCircuitPicture(): Promise<void> {
  const runtime = canvasRuntime.current
  if (!runtime) return
  const selected = useEditor.getState().selection.size > 0
  const refused = t('This browser does not let the page put a picture on the clipboard. Export it as a PNG picture instead.')
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    toast(refused)
    return
  }
  // The picture is handed over as a promise, so the clipboard is asked
  // within the click, as Safari requires.
  const png = runtime.png(true).then((blob) => {
    if (!blob) throw new Error('No picture')
    return blob
  })
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    toast(selected ? t('Copied a picture of the selection.') : t('Copied a picture of the circuit.'))
  } catch {
    toast(refused)
  }
}

/**
 * Prints the open circuit: a picture of it alone on the page, the chrome
 * left out (`.print-sheet` in `styles/embed.css`).
 */
export function printCircuit(): void {
  const svg = canvasRuntime.current?.svg()
  if (svg === undefined) return
  const { circuits, active } = useEditor.getState()
  const sheet = document.createElement('figure')
  sheet.className = 'print-sheet'
  const picture = document.createElement('img')
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  picture.src = url
  picture.alt = circuits[active].name
  const caption = document.createElement('figcaption')
  caption.textContent = circuits[active].name
  sheet.append(caption, picture)
  document.body.append(sheet)
  document.body.classList.add('printing')
  const done = (): void => {
    window.removeEventListener('afterprint', done)
    document.body.classList.remove('printing')
    sheet.remove()
    URL.revokeObjectURL(url)
  }
  window.addEventListener('afterprint', done)
  // The picture must be drawn before the page is laid out for print.
  picture.addEventListener('load', () => window.print(), { once: true })
  picture.addEventListener('error', done, { once: true })
}

/** Lets the user pick a project file and opens it as a new project. */
export async function openProjectFile(): Promise<void> {
  const file = await pickTextFile('.json,.bitwise,application/json', MAX_FILE_LENGTH)
  if (file) await openPickedProject(file)
}

/**
 * Opens a project file the user picked, or the desktop app was opened with,
 * as a new project of the list. A file that cannot be read is named, with
 * the reason, and changes nothing.
 */
export async function openPickedProject(file: PickedFile): Promise<void> {
  let data: ProjectData
  try {
    if (file.text === undefined) {
      const size = MAX_FILE_LENGTH / 1_000_000
      throw new ProjectFileError(t('The file is larger than {size} MB, more than a project can be.', { size }))
    }
    data = parseProject(file.text)
  } catch (error) {
    await ask({
      title: t('“{name}” could not be opened', { name: file.name }),
      body: t('{reason}\nYour project is unchanged.', { reason: reasonOf(error) }),
      confirm: t('Close'),
    })
    return
  }
  const base = file.name.replace(/(\.bitwise|\.cedar)?\.json$|\.bitwise$/i, '')
  if (await openAsNew(base, t('“{name}”', { name: file.name }), () => useEditor.getState().loadProject(data))) {
    toast(t('Opened “{name}”', { name: file.name }))
  }
}

/**
 * Copies a link that carries the whole project, so it can be sent without a
 * file. Nothing leaves the browser: the project is in the part of the
 * address after #, which is never sent to the server.
 */
export async function copyShareLink(): Promise<void> {
  const name = openName()
  const fragment = await shareFragment(projectText(), name)
  const link = `${location.origin}${location.pathname}${location.search}#${fragment}`
  try {
    await navigator.clipboard.writeText(link)
  } catch {
    toast(t('The browser did not let the app copy the link. Save the project as a file instead.'))
    return
  }
  toast(
    link.length > LONG_LINK
      ? t('Copied a link to “{name}”. It is long ({count} characters), and some apps cut long links; a file is safer.', {
          name,
          count: link.length.toLocaleString('en'),
        })
      : t('Copied a link to “{name}”.', { name }),
  )
}

/** Text that is safe inside a double-quoted HTML attribute. */
function attribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Copies the code that embeds the project in a web page: a frame showing
 * the read-only page of a share link (`embed.ts`).
 */
export async function copyEmbedCode(): Promise<void> {
  const name = openName()
  const fragment = await shareFragment(projectText(), name, true)
  const src = `${location.origin}${location.pathname}#${fragment}`
  const code =
    `<iframe src="${attribute(src)}" title="${attribute(name)}" ` +
    `width="800" height="500" style="border: 0" loading="lazy"></iframe>`
  try {
    await navigator.clipboard.writeText(code)
  } catch {
    toast(t('The browser did not let the app copy the code.'))
    return
  }
  toast(t('Copied the code to embed “{name}”. Paste it into a web page.', { name }))
}

/** Takes the project out of the address, so a reload does not open it again. */
function clearAddressFragment(): void {
  history.replaceState(history.state, '', `${location.pathname}${location.search}`)
}

/**
 * Opens the project a share link in the address carries, as a new project
 * of the list; the one that was open stays in the list. Called at start and
 * whenever the address changes.
 */
export async function openLinkInAddress(): Promise<void> {
  let shared
  let text: string
  try {
    shared = readShareFragment(location.hash)
    if (shared === null) return
    clearAddressFragment()
    text = await unpackShared(shared.data)
  } catch (error) {
    clearAddressFragment()
    await ask({
      title: t('The shared link could not be opened'),
      body: t('{reason}\nYour project is unchanged.', { reason: reasonOf(error) }),
      confirm: t('Close'),
    })
    return
  }
  let data: ProjectData
  try {
    data = parseProject(text)
  } catch (error) {
    await ask({
      title: t('The shared link could not be opened'),
      body: t('{reason}\nYour project is unchanged.', { reason: reasonOf(error) }),
      confirm: t('Close'),
    })
    return
  }
  const name = shared.name === '' ? t('Shared project') : shared.name
  if (await openAsNew(name, t('The shared project “{name}”', { name }), () => useEditor.getState().loadProject(data))) {
    noteOpened(projectText())
    // The project is what the visitor came for, not the list of others.
    if (useChrome.getState().overlay === 'home') useChrome.getState().closeOverlay()
    toast(t('Opened the shared project “{name}”', { name }))
  }
}

/** Starts a new project with one empty circuit. */
export async function startNewProject(): Promise<void> {
  if (await openAsNew(t('Untitled project'), t('A new, empty project'), useEditor.getState().newProject)) {
    toast(t('Started a new project'))
  }
}

/** Opens an example as a project of its own. */
export async function openExample(example: Example): Promise<void> {
  const name = t(example.name)
  const what = t('The example “{name}”', { name })
  if (await openAsNew(name, what, () => useEditor.getState().loadProject(example.build()))) {
    toast(t('Opened the example “{name}”', { name }))
  }
}

/** Opens a lesson as a project of its own, with its steps on screen at the first one. */
export async function openLesson(lesson: Example): Promise<void> {
  const name = t(lesson.name)
  if (await openAsNew(name, t('The lesson “{name}”', { name }), () => useEditor.getState().loadProject(lesson.build()))) {
    useEditor.getState().setStepsOpen(true)
    showStep(0)
    toast(t('Opened the lesson “{name}”', { name }))
  }
}

/** Starts a challenge level as a project of its own: its switches, outputs and test table in place. */
export async function openChallenge(challenge: Challenge): Promise<void> {
  const name = t(challenge.title)
  const circuit = { id: 'k1', name, doc: challengeDoc(challenge), tests: challenge.tests, challenge: challenge.id }
  const radix = radixOf(challenge)
  // Above radix 2 every gate is on the palette: the level says which it allows.
  const settings = radix === 2 ? DEFAULT_SETTINGS : { ...DEFAULT_SETTINGS, radix, preset: defaultPresetId(radix), sandbox: true }
  const data = toProjectData({ circuits: { k1: circuit }, order: ['k1'], active: 'k1', settings })
  if (await openAsNew(name, t('The level “{name}”', { name }), () => useEditor.getState().loadProject(data))) {
    if (useChrome.getState().overlay !== null) useChrome.getState().closeOverlay()
    toast(t('Started the level “{name}”', { name }))
  }
}

function nameOf(id: string, library = listLocal()): string {
  return library.projects.find((project) => project.id === id)?.name ?? t('the project')
}

/** Opens another project of the browser's list. False if it could not be read. */
export async function switchProject(id: string): Promise<boolean> {
  const library = listLocal()
  const { open } = library
  if (id === open) return true
  flush()
  const name = nameOf(id, library)
  const text = readLocal(id)
  // Chosen first, so the save that loading sets off goes to the right place.
  chooseLocal(id)
  try {
    if (text === null) throw new Error('missing')
    const data = parseProject(text)
    releaseKeptFile()
    useEditor.getState().loadProject(data)
  } catch (error) {
    if (open !== null) chooseLocal(open)
    await ask({
      title: t('“{name}” could not be opened', { name }),
      body: t('{reason}\nThe project you had open is unchanged.', { reason: reasonOf(error) }),
      confirm: t('Close'),
    })
    return false
  }
  noteOpened(text)
  toast(t('Opened “{name}”', { name }))
  return true
}

export function renameProject(id: string, name: string): void {
  renameLocal(id, name)
}

/** Pins a project to the top of the home screen, or takes the pin away. */
export function pinProject(id: string, pinned: boolean): void {
  pinLocal(id, pinned)
}

/** Copies a project of the list under a new name. The open one stays open. */
export function duplicateProject(id: string): void {
  // The open project's copy should have the latest changes.
  flush()
  const library = listLocal()
  const copy = freshName(t('{name} copy', { name: nameOf(id, library) }), library.projects)
  if (duplicateLocal(id, copy) !== null) toast(t('Made a copy, “{name}”', { name: copy }))
}

/**
 * Moves a project to the trash, at once: a message offers to undo it. When
 * it is the open one, the latest of the others opens, or a new empty project.
 */
export async function trashProject(id: string): Promise<void> {
  const name = nameOf(id)
  const wasOpen = id === listLocal().open
  if (wasOpen) {
    // Its latest changes go with it.
    flush()
    releaseKeptFile()
  }
  if (!trashLocal(id)) {
    toast(t('Could not move “{name}” to the trash.', { name }))
    return
  }
  const stopgap = wasOpen ? await openAnother() : null
  toast(t('Moved “{name}” to the trash', { name }), {
    action: t('Undo'),
    brief: true,
    run: () => void restoreProject(id, wasOpen, stopgap),
  })
}

/** An empty project made to stand in for one that went away, and its text then. */
interface Stopgap {
  readonly id: string
  readonly text: string | null
}

/**
 * Opens the project saved last, or a new empty one when there is none, and
 * returns that empty one.
 */
async function openAnother(): Promise<Stopgap | null> {
  const { projects } = listLocal()
  const next = latestFirst(projects)[0]
  if (next && (await switchProject(next.id))) return null
  const id = createLocal(freshName(t('Untitled project'), projects))
  useEditor.getState().newProject()
  saveNow()
  return id === null ? null : { id, text: readLocal(id) }
}

/**
 * Brings a project back from the trash, and opens it again when `reopen`.
 * An empty project that stood in for it goes, unless it was changed since.
 */
export async function restoreProject(id: string, reopen = false, stopgap: Stopgap | null = null): Promise<void> {
  const unchanged = stopgap !== null && readLocal(stopgap.id) === stopgap.text ? stopgap.id : undefined
  // It keeps its own name when the empty one that took it is about to go.
  const name = restoreLocal(id, unchanged)
  if (name === null) return
  if (reopen) await switchProject(id)
  if (unchanged !== undefined && listLocal().open !== unchanged) deleteLocal(unchanged)
  toast(t('Brought back “{name}”', { name }))
}

/** Deletes a project in the trash for good. The caller has asked the user first, by name. */
export function deleteForGood(id: string): void {
  const name = listLocal().trash.find((project) => project.id === id)?.name
  if (name !== undefined && deleteLocal(id)) toast(t('Deleted “{name}” for good', { name }))
}

/** Deletes every project in the trash for good. The caller has asked the user first. */
export function emptyTrash(): void {
  const count = listLocal().trash.length
  if (count > 0 && emptyTrashLocal()) {
    toast(count === 1 ? t('Emptied the trash: one project deleted for good') : t('Emptied the trash: {count} projects deleted for good', { count }))
  }
}

/**
 * Saves every project the browser keeps in one backup file: only the
 * projects, not the circuit library, the challenges or the versions.
 */
export function backUpProjects(): void {
  // The open project's copy should have the latest changes.
  flush()
  const entries: BackupEntry[] = []
  for (const project of listLocal().projects) {
    const text = readLocal(project.id)
    if (text !== null) entries.push({ name: project.name, saved: project.saved, text })
  }
  if (entries.length === 0) {
    toast(t('This browser keeps no project to back up yet.'))
    return
  }
  const name = `bitwise-backup-${new Date().toISOString().slice(0, 10)}.json`
  downloadText(name, makeBackup(entries))
  toast(
    entries.length === 1
      ? t('Backed up one project as {name}', { name })
      : t('Backed up {count} projects as {name}', { count: entries.length, name }),
  )
}

/**
 * Lets the user pick a backup file and adds its projects beside the ones
 * the browser keeps. A project with the very same text as one kept already
 * is not added twice, and nothing is deleted or replaced.
 */
export async function restoreBackup(): Promise<void> {
  const file = await pickTextFile('.json', MAX_BACKUP_LENGTH)
  if (!file) return
  if (file.text === undefined) {
    toast(t('The file is larger than {size} MB, more than a backup can be.', { size: MAX_BACKUP_LENGTH / 1_000_000 }))
    return
  }
  const read = parseBackup(file.text)
  if ('problem' in read) {
    toast(read.problem)
    return
  }
  flush()
  const kept = new Set<string>()
  for (const project of listLocal().projects) {
    const text = readLocal(project.id)
    if (text !== null) kept.add(text)
  }
  let added = 0
  let same = 0
  let full = false
  for (const entry of read.projects) {
    if (kept.has(entry.text)) {
      same++
      continue
    }
    if (addLocal(freshName(entry.name, listLocal().projects), entry.text, entry.saved) === null) {
      full = true
      break
    }
    kept.add(entry.text)
    added++
  }
  toast(restoreSummary(added, same, read.unreadable, full))
}

/** What a restore did, in one sentence or two. */
export function restoreSummary(added: number, same: number, unreadable: number, full: boolean): string {
  const parts = [
    added === 0
      ? t('No project was added.')
      : added === 1
        ? t('Added one project.')
        : t('Added {count} projects.', { count: added }),
  ]
  if (same > 0) {
    parts.push(same === 1 ? t('One was here already.') : t('{count} were here already.', { count: same }))
  }
  if (unreadable > 0) {
    parts.push(
      unreadable === 1
        ? t('One could not be read and was left out.')
        : t('{count} could not be read and were left out.', { count: unreadable }),
    )
  }
  if (full) parts.push(t('The browser’s storage is full; delete a project and restore again for the rest.'))
  return parts.join(' ')
}
