import { create } from 'zustand'
import { MAX_RUN_TICKS, canvasRuntime } from '../editor/index.ts'
import type { Point, Terminal } from '../editor/index.ts'
import { withRecent } from './paletteModel.ts'
import type { ProjectOrder } from './projectList.ts'
import { isUiSize } from './uiSize.ts'
import type { UiSize } from './uiSize.ts'
import { LATEST_RELEASE } from './whatsNew.ts'

/*
 * The state of the app's own chrome: which window is open over the app,
 * and what the palette remembers. None of it belongs to the project, so it
 * is kept apart from the editor and saved under its own key.
 */

/** A window over the app. Only one is open at a time. */
export type Overlay =
  | 'commands'
  | 'shortcuts'
  | 'tour'
  | 'home'
  | 'versions'
  | 'calculator'
  | 'history'
  | 'describe'
  | 'machine'
  | 'assembler'
  | 'expression'
  | 'table'
  | 'verilog'
  | 'parts'
  | 'tests'
  | 'challenges'
  | 'inside'
  | 'library'
  | 'news'

interface ChromeState {
  readonly overlay: Overlay | null
  /** What the command search starts with when it opens. */
  readonly commandQuery: string
  /**
   * Set when the search was opened to add a part: it lists only parts, and
   * puts the one picked at `at`, or mid-canvas when that is null. With
   * `from`, a wire was drawn from that pin to `at`, and the part is wired to it.
   */
  readonly quickAdd: QuickAdd | null
  /** The logic settings panel beside the canvas. */
  readonly settingsOpen: boolean
  /** The strip of problems under the canvas. Not kept from one visit to the next. */
  readonly problemsOpen: boolean
  /** Ids of the palette sections that are folded away. */
  readonly collapsed: readonly string[]
  /** Types of the parts placed last, the latest first. */
  readonly recent: readonly string[]
  /** Types of the parts marked as favorites, in the order they were marked. */
  readonly favorites: readonly string[]
  /** The height the timing diagram was dragged to, or null for its own. */
  readonly timingHeight: number | null
  /** How many ticks the Run ticks button of the transport moves a paused circuit on. */
  readonly runCount: number
  /** True once the tour of a first visit has been shown. */
  readonly tourDone: boolean
  /** The release whose notes were shown last, or null when none were. */
  readonly seenRelease: string | null
  /** How the home screen orders the projects. */
  readonly projectOrder: ProjectOrder
  /** How large the bars, panels and windows are drawn. */
  readonly uiSize: UiSize
  /** Soft sounds when a switch or button is worked and a lamp lights (`sounds.ts`). Off until turned on. */
  readonly sounds: boolean
  /**
   * Presentation mode: the chrome is hidden, the canvas fills the screen and
   * the pointer is a laser. Not kept from one visit to the next.
   */
  readonly presenting: boolean
  /** The state machine part the machine editor works on. */
  readonly machinePart: string | null
  /** The text the table window opens with, such as a table pasted on the canvas. Not kept. */
  readonly tableText: string
  /** The ROM or RAM the assembler works on. */
  readonly assemblerPart: string | null
  /** The use of a named circuit being looked into: part ids from the open circuit inwards. */
  readonly insidePath: readonly string[]
  /** The search bar over the canvas (`FindBar.tsx`): open, what it looks for, and each ask to focus it. Not kept. */
  readonly finding: boolean
  readonly findQuery: string
  readonly findAsked: number

  openCommands(query?: string): void
  openQuickAdd(at: Point | null, from?: PinTerminal): void
  openShortcuts(): void
  openHome(): void
  openVersions(): void
  openCalculator(): void
  openHistory(): void
  openDescribe(): void
  /** Opens the window that builds a circuit from an expression. */
  openExpression(): void
  /** Opens the window that builds a circuit from a table, with `text` in it. */
  openTable(text?: string): void
  /** Opens the search bar over the canvas, or takes it to its field again. */
  openFind(): void
  closeFind(): void
  setFindQuery(query: string): void
  /** Opens the window that builds circuits from Verilog text. */
  openVerilog(): void
  /** The window with every part, to search and add one. */
  openParts(): void
  /** The test table of the open circuit. */
  openTests(): void
  /** The challenge levels. */
  openChallenges(): void
  /** Opens the machine editor on a state machine part of the open circuit. */
  openMachine(part: string): void
  /** Opens the assembler on a ROM or RAM of the open circuit. */
  openAssembler(part: string): void
  openInside(path: readonly string[]): void
  openLibrary(): void
  /** What the latest release brought; noted as seen. */
  openNews(): void
  startTour(): void
  endTour(): void
  closeOverlay(): void
  setSettingsOpen(open: boolean): void
  setProblemsOpen(open: boolean): void
  setPresenting(presenting: boolean): void
  toggleSection(id: string): void
  noteUsed(type: string): void
  /** Marks a part as a favorite, or takes the mark away. */
  toggleFavorite(type: string): void
  setTimingHeight(height: number | null): void
  setRunCount(count: number): void
  setProjectOrder(order: ProjectOrder): void
  setUiSize(size: UiSize): void
  setSounds(on: boolean): void
}

const KEY = 'cedar-logic.chrome'

/** Ticks the Run ticks button moves on until the user picks another number. */
export const DEFAULT_RUN_COUNT = 100

/** How many parts can be favorites at once. */
export const MAX_FAVORITES = 24

type Kept = Pick<
  ChromeState,
  | 'collapsed'
  | 'recent'
  | 'favorites'
  | 'timingHeight'
  | 'runCount'
  | 'tourDone'
  | 'seenRelease'
  | 'projectOrder'
  | 'uiSize'
  | 'sounds'
>

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string').slice(0, 32) : []
}

function load(): Kept {
  try {
    const stored = globalThis.localStorage?.getItem(KEY)
    if (stored) {
      const data = JSON.parse(stored) as Record<string, unknown>
      const height = data.timingHeight
      const count = data.runCount
      return {
        collapsed: strings(data.collapsed),
        recent: strings(data.recent),
        favorites: strings(data.favorites).slice(0, MAX_FAVORITES),
        timingHeight: typeof height === 'number' && height > 0 ? height : null,
        runCount: Number.isInteger(count) && (count as number) >= 1 && (count as number) <= MAX_RUN_TICKS ? (count as number) : DEFAULT_RUN_COUNT,
        tourDone: data.tourDone === true,
        seenRelease: typeof data.seenRelease === 'string' ? data.seenRelease.slice(0, 32) : null,
        projectOrder: data.projectOrder === 'name' ? 'name' : 'saved',
        uiSize: isUiSize(data.uiSize) ? data.uiSize : 'normal',
        sounds: data.sounds === true,
      }
    }
  } catch {
    // Storage can be unavailable or hold something else; start fresh.
  }
  return {
    collapsed: [],
    recent: [],
    favorites: [],
    timingHeight: null,
    runCount: DEFAULT_RUN_COUNT,
    tourDone: false,
    seenRelease: null,
    projectOrder: 'saved',
    uiSize: 'normal',
    sounds: false,
  }
}

function save({ collapsed, recent, favorites, timingHeight, runCount, tourDone, seenRelease, projectOrder, uiSize, sounds }: Kept): void {
  try {
    globalThis.localStorage?.setItem(
      KEY,
      JSON.stringify({ collapsed, recent, favorites, timingHeight, runCount, tourDone, seenRelease, projectOrder, uiSize, sounds }),
    )
  } catch {
    // Not being able to remember the palette is harmless.
  }
}

/** A pin of a part, where a wire can start. */
export type PinTerminal = Extract<Terminal, { kind: 'pin' }>

/** Why the command search lists only parts: where the part goes, and the pin a wire came from. */
export interface QuickAdd {
  readonly at: Point | null
  readonly from?: PinTerminal
}

export const useChrome = create<ChromeState>()((set, get) => ({
  overlay: null,
  commandQuery: '',
  quickAdd: null,
  settingsOpen: false,
  problemsOpen: false,
  presenting: false,
  machinePart: null,
  tableText: '',
  assemblerPart: null,
  insidePath: [],
  finding: false,
  findQuery: '',
  findAsked: 0,
  ...load(),

  openCommands(query = '') {
    set({ overlay: 'commands', commandQuery: query, quickAdd: null })
  },
  openQuickAdd(at, from) {
    set({ overlay: 'commands', commandQuery: '', quickAdd: from ? { at, from } : { at } })
  },
  openShortcuts() {
    set({ overlay: 'shortcuts' })
  },
  openHome() {
    set({ overlay: 'home' })
  },
  openVersions() {
    set({ overlay: 'versions' })
  },
  openCalculator() {
    set({ overlay: 'calculator' })
  },
  openHistory() {
    set({ overlay: 'history' })
  },
  openDescribe() {
    set({ overlay: 'describe' })
  },
  openExpression() {
    set({ overlay: 'expression' })
  },
  openTable(text = '') {
    set({ overlay: 'table', tableText: text })
  },
  openFind() {
    set((state) => ({ finding: true, findAsked: state.findAsked + 1 }))
  },
  closeFind() {
    set({ finding: false })
  },
  setFindQuery(query) {
    set({ findQuery: query })
  },
  openVerilog() {
    set({ overlay: 'verilog' })
  },
  openParts() {
    set({ overlay: 'parts' })
  },
  openTests() {
    set({ overlay: 'tests' })
  },
  openChallenges() {
    set({ overlay: 'challenges' })
  },
  openMachine(part) {
    set({ overlay: 'machine', machinePart: part })
  },
  openAssembler(part) {
    set({ overlay: 'assembler', assemblerPart: part })
  },
  openInside(path) {
    set({ overlay: 'inside', insidePath: path })
  },
  openLibrary() {
    set({ overlay: 'library' })
  },
  openNews() {
    set({ overlay: 'news', seenRelease: LATEST_RELEASE })
    save(get())
  },
  startTour() {
    // Seen once is enough: it does not come back by itself after this. A
    // first visit is all new, so the notes of this release are not shown.
    set({ overlay: 'tour', tourDone: true, seenRelease: LATEST_RELEASE })
    save(get())
  },
  endTour() {
    if (get().overlay === 'tour') set({ overlay: null })
  },
  closeOverlay() {
    set({ overlay: null })
  },
  setSettingsOpen(settingsOpen) {
    set({ settingsOpen })
  },
  setProblemsOpen(problemsOpen) {
    set({ problemsOpen })
  },
  setPresenting(presenting) {
    set(presenting ? { presenting, overlay: null, settingsOpen: false } : { presenting })
  },
  toggleSection(id) {
    const { collapsed } = get()
    set({
      collapsed: collapsed.includes(id) ? collapsed.filter((item) => item !== id) : [...collapsed, id],
    })
    save(get())
  },
  noteUsed(type) {
    set({ recent: withRecent(get().recent, type) })
    save(get())
  },
  toggleFavorite(type) {
    const { favorites } = get()
    set({
      favorites: favorites.includes(type)
        ? favorites.filter((item) => item !== type)
        : [...favorites, type].slice(-MAX_FAVORITES),
    })
    save(get())
  },
  setTimingHeight(timingHeight) {
    set({ timingHeight })
    save(get())
  },
  setRunCount(runCount) {
    set({ runCount })
    save(get())
  },
  setProjectOrder(projectOrder) {
    set({ projectOrder })
    save(get())
  },
  setUiSize(uiSize) {
    set({ uiSize })
    save(get())
  },
  setSounds(sounds) {
    set({ sounds })
    save(get())
  },
}))

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/**
 * Listens for the keys that open the command search and the list of
 * shortcuts. Returns a function that stops listening.
 */
export function listenForChromeKeys(): () => void {
  const onKey = (event: KeyboardEvent): void => {
    const { overlay, openCommands, openQuickAdd, openShortcuts, closeOverlay, openFind } =
      useChrome.getState()
    const command = event.ctrlKey || event.metaKey
    if (command && !event.altKey && !event.shiftKey && event.code === 'KeyK') {
      event.preventDefault()
      if (overlay === 'commands') closeOverlay()
      else openCommands()
      return
    }
    // The browser's own search is left to the windows, which the canvas is under.
    if (command && !event.altKey && !event.shiftKey && event.code === 'KeyF') {
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      openFind()
      return
    }
    // Shift and the slash key: the question mark, on any layout. The slash
    // key alone adds a part where the pointer is.
    if (event.code === 'Slash' && !command && !event.altKey) {
      if (isTyping(event.target) || document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (event.shiftKey) openShortcuts()
      else openQuickAdd(canvasRuntime.current?.pointerGrid() ?? null)
    }
  }
  window.addEventListener('keydown', onKey)
  return () => window.removeEventListener('keydown', onKey)
}
