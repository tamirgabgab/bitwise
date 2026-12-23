import { remapCircuits } from './library.ts'
import { cleanChipLook, sameChipLook } from './chipLook.ts'
import type { ChipLook } from './chipLook.ts'
import { create } from 'zustand'
import {
  MAX_RADIX,
  MIN_RADIX,
  defaultPresetId,
  findPreset,
  presetAvailable,
} from '../core/index.ts'
import { msg, t } from '../i18n/index.ts'
import { alignItems, distributeItems } from './arrange.ts'
import type { AlignEdge, Axis } from './arrange.ts'
import {
  FRAME_TYPE,
  MAX_LABEL,
  NET_TYPE,
  SUB_TYPE,
  TEXT_TYPE,
  addComponent,
  addFrame,
  addNetLabel,
  addSubcircuit,
  addText,
  bendWire,
  connectEnds,
  copyItems,
  deleteItems,
  flipComponents,
  duplicateItems,
  frameAround,
  freeNetName,
  freePinName,
  isAnnotation,
  terminalEnd,
  moveItems,
  pasteFragment,
  resizeFrame,
  rotateComponents,
  setLocked,
  setComponentDelay,
  setComponentKey,
  setComponentLabel,
  setComponentMachine,
  setComponentProgram,
  setComponentParams,
  setPartsDelay,
  setPartsParams,
  setComponentText,
  setTextStyle,
  moveWireEnd,
  turnComponents,
  withFrameContents,
  withinBounds,
} from './document.ts'
import type { BusFormat, CircuitDoc, Fragment, Terminal, WireEnd } from './document.ts'
import { setBusFormat } from './busFormat.ts'
import { setNetColor } from './netColor.ts'
import { autoLayout } from './layout.ts'
import { tidyCircuit } from './tidy.ts'
import type { MemoryProgram } from './assembler.ts'
import type { Machine } from './machine.ts'
import { machineCircuit } from './machineCircuit.ts'
import { expressionCircuit, isExpressionError, parseExpression } from './expression.ts'
import { isTableProblem, parseTable, tableCircuit } from './pastedTable.ts'
import { extractCircuit } from './extract.ts'
import { changeStep, cleanNote, insertStep, removeStep } from './steps.ts'
import { placementParams } from './placement.ts'
import { applySplice, moveAndSplice, spliceTarget } from './splice.ts'
import { joinTouching } from './pinTouch.ts'
import { pinToMeet } from './tapConnect.ts'
import { replacePart as replaceInDoc } from './replace.ts'
import type { InputValue, Step } from './steps.ts'
import { samePoint } from './geometry.ts'
import { docBounds } from './hitTest.ts'
import type { Point, Rotation } from './geometry.ts'
import type { GateStyle, TextStyle } from './symbols.ts'
import { DEFAULT_SETTINGS, MAX_CIRCUITS, emptyProject, fromProjectData } from './project.ts'
import type { LoadedProject, ProjectData, ProjectSettings } from './project.ts'
import {
  MAX_FLAT_PARTS,
  canPlace,
  cleanCircuitName,
  interfaceOf,
  largestFlat,
  reconcileAll,
  subRefOf,
  MAX_CIRCUIT_NAME,
} from './subcircuit.ts'
import type { Circuit, Circuits, LibraryMark } from './subcircuit.ts'
import { DEFAULT_PALETTE } from './valueStyle.ts'
import type { ValueColors } from './valueStyle.ts'
import { DEFAULT_VIEW, fitView, zoomAt } from './view.ts'
import type { View } from './view.ts'
import { unbendWire } from './wireShape.ts'
import { MAX_TESTS_LENGTH } from './testTable.ts'

export { DEFAULT_SETTINGS }
export type { ProjectSettings }

export type ThemeChoice = 'system' | 'light' | 'dark'

/**
 * How the canvas is painted: the plain look that follows the light or dark
 * theme, or one of the fixed looks. Only the drawing changes, never the
 * chrome around it.
 */
export type CanvasLook = 'classic' | 'blueprint' | 'chalk' | 'scope'

export const CANVAS_LOOKS: readonly { readonly id: CanvasLook; readonly name: string }[] = [
  { id: 'classic', name: msg('Classic') },
  { id: 'blueprint', name: msg('Blueprint') },
  { id: 'chalk', name: msg('Chalkboard') },
  { id: 'scope', name: msg('Green scope') },
]

/** A part picked from the palette that has not been dropped yet. */
export interface Placing {
  readonly type: string
  /** For a named circuit (`SUB_TYPE`): the id of the circuit. */
  readonly circuit?: string
  /** Quarter turns the part will land with: R turns it while it is carried. */
  readonly rotation?: Rotation
  /** Grid position under the pointer, or null while it is off the canvas. */
  readonly pos: Point | null
}

/** What a circuit keeps of its editing session while another one is open. */
interface Parked {
  readonly past: readonly CircuitDoc[]
  readonly future: readonly CircuitDoc[]
  readonly view: View
  readonly selection: ReadonlySet<string>
}

const HISTORY_LIMIT = 200
const THEME_KEY = 'cedar-logic.theme'

function loadTheme(): ThemeChoice {
  try {
    const stored = globalThis.localStorage?.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // Storage can be unavailable; the system theme is a fine fallback.
  }
  return 'system'
}

function saveTheme(theme: ThemeChoice): void {
  try {
    if (theme === 'system') globalThis.localStorage?.removeItem(THEME_KEY)
    else globalThis.localStorage?.setItem(THEME_KEY, theme)
  } catch {
    // Not being able to remember the theme is harmless.
  }
}

const LOOK_KEY = 'cedar-logic.canvas-look'
const GATES_KEY = 'cedar-logic.gates'
const VALUE_COLORS_KEY = 'cedar-logic.value-colors'
const WIRE_VALUES_KEY = 'cedar-logic.wire-values'

/** A preference of the app kept in the browser, or `fallback` when there is none. */
function loadChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const stored = globalThis.localStorage?.getItem(key)
    if (stored && (allowed as readonly string[]).includes(stored)) return stored as T
  } catch {
    // Storage can be unavailable; the default is a fine fallback.
  }
  return fallback
}

/** Remembers a preference, forgetting it when it is the default. */
function saveChoice(key: string, value: string, fallback: string): void {
  try {
    if (value === fallback) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, value)
  } catch {
    // Not being able to remember a preference is harmless.
  }
}

/** Puts the canvas look on the page, where the CSS gives the canvases its colors. */
function applyLook(look: CanvasLook): void {
  const root = globalThis.document?.documentElement
  if (!root) return
  if (look === 'classic') delete root.dataset.canvas
  else root.dataset.canvas = look
}

/**
 * Puts the choice on the page, where the CSS picks it up. Done here and not
 * in a React effect so the colors are already in place when subscribers run.
 */
function applyTheme(theme: ThemeChoice): void {
  const root = globalThis.document?.documentElement
  if (!root) return
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
}

function existingIds(doc: CircuitDoc, ids: Iterable<string>): Set<string> {
  const kept = new Set<string>()
  for (const id of ids) {
    if (id in doc.components || id in doc.junctions || id in doc.wires) kept.add(id)
  }
  return kept
}

/** A step back or forward through the history, as it was taken: the drawing before and after it. */
export interface StepTaken {
  readonly kind: 'undo' | 'redo'
  readonly from: CircuitDoc
  readonly to: CircuitDoc
}

/** A named circuit opened from one of its uses: where it was opened from, by which part. */
export interface Entered {
  readonly from: string
  readonly part: string
  readonly to: string
}

export interface EditorState {
  /** The drawing of the circuit that is open. */
  readonly doc: CircuitDoc
  readonly past: readonly CircuitDoc[]
  readonly future: readonly CircuitDoc[]
  /** The last undo or redo, a new object for each, so the chrome can say what it took back. */
  readonly lastStep?: StepTaken
  /**
   * Counts the times a move, turn or flip met a locked part among the
   * selection, so the chrome can say why it stayed put.
   */
  readonly lockedTried: number
  /**
   * The named circuits opened from a use, one inside the other, so the open
   * one can go back to where it was opened from (`goBack`). Not saved.
   */
  readonly trail: readonly Entered[]
  readonly selection: ReadonlySet<string>
  readonly view: View
  readonly clipboard: Fragment | null
  /** How many times the current clipboard was pasted, to stagger the copies. */
  readonly pasteCount: number
  readonly placing: Placing | null
  readonly theme: ThemeChoice
  /** How the canvases are painted. An app preference, like the theme. */
  readonly canvasLook: CanvasLook
  /** How values are colored on screen: the project's colors, or ones safe for color blindness. */
  readonly valueColors: ValueColors
  /** How gates are drawn. An app preference: pins stay where they are. */
  readonly gateStyle: GateStyle
  /** Whether every wire of one digit has its value written beside it, as a bus does. An app preference. */
  readonly wireValues: boolean
  readonly settings: ProjectSettings

  /** Every circuit of the project. The open one is always current here too. */
  readonly circuits: Circuits
  /** The circuit ids, in the order of their tabs. */
  readonly order: readonly string[]
  /** Id of the circuit that is open. */
  readonly active: string
  readonly nextCircuit: number
  readonly parked: Readonly<Record<string, Parked>>
  /** Goes up whenever a whole project is loaded or started. */
  readonly epoch: number
  /** The switch values a loaded project came with, by circuit and part id. */
  readonly restoredInputs: Readonly<Record<string, Readonly<Record<string, InputValue>>>>
  /** Circuits that came without a view and were not on screen yet. */
  readonly unframed: ReadonlySet<string>
  /** Whether the presentation steps of the open circuit are on screen. */
  readonly stepsOpen: boolean
  /** Which step of the open circuit is being shown. */
  readonly stepIndex: number

  /**
   * Adds a part at `pos`, nudging it along if that exact spot is taken. For
   * a named circuit, `type` is `SUB_TYPE` and `circuit` says which one.
   * With `splice`, a part dropped onto a wire goes into it.
   */
  addComponent(type: string, pos: Point, circuit?: string, splice?: boolean, turns?: number): void
  /**
   * Adds a part for a wire drawn from `from` into empty canvas: the part's
   * pin that fits the wire (`pinToMeet`) lands on `at`, and the wire joins
   * them, as one step of undo. With no pin that fits, the part is added
   * there without a wire.
   */
  addWired(type: string, at: Point, from: Extract<Terminal, { kind: 'pin' }>, circuit?: string): void
  /** Draws a wire between two ends. Returns false if it could not be made. */
  connect(a: WireEnd, b: WireEnd): boolean
  /** Moves one end of a wire to `to` (`moveWireEnd`), as one edit; the wire stays selected. */
  moveWireEnd(wireId: string, end: 'from' | 'to', to: WireEnd): boolean
  /**
   * Moves the selection. With `splice`, one part dropped onto a wire goes
   * into it. `turns` turns the parts first, as R does during a drag: one edit.
   */
  moveSelection(dx: number, dy: number, splice?: boolean, turns?: number): void
  /** Drags a stretch of a wire by the junctions put in at `at`; selects them. */
  bendWire(wireId: string, at: readonly Point[], dx: number, dy: number): void
  /** Makes a second copy of the selection, that far away, and selects it. */
  duplicateSelection(dx: number, dy: number): void
  /** Lines the selected parts up on one edge or one middle line. */
  alignSelection(edge: AlignEdge): void
  /** Spaces the selected parts evenly along an axis. */
  distributeSelection(axis: Axis): void
  /**
   * Moves the selected parts into a new circuit and puts one part that
   * stands for it in their place. Returns the id of the new circuit, or
   * null when nothing selected can move.
   */
  selectionToCircuit(): string | null
  rotateSelection(): void
  /** Turns the selected parts over left to right, or back. */
  flipSelection(): void
  /** Locks the selected parts in place, or unlocks them, as one edit. */
  lockSelection(locked: boolean): void
  /** Selects every part of the same type as part `id`: for a named circuit, every use of that circuit. */
  selectSameAs(id: string): void
  deleteSelection(): void
  /** Takes one wire away, whatever is selected. */
  disconnect(wireId: string): void
  /** Puts a new test table on the open circuit. Not a step of undo, like the presentation steps. */
  setTests(text: string): void
  /** Takes the bends out of a wire, so it is routed again by itself; selects it. */
  unbendWire(wireId: string): void
  /** Changes parameters of one part, such as its number of inputs. */
  setParams(id: string, changes: Readonly<Record<string, number>>): void
  /**
   * Makes part `id` another type in place (`replacePart`), as one edit.
   * Gives how many wires had no pin to stay on, or undefined when nothing
   * changed.
   */
  replacePart(id: string, type: string): number | undefined
  /** Changes the same parameters of several parts as one edit (`setPartsParams`). */
  setParamsOf(ids: Iterable<string>, changes: Readonly<Record<string, number>>): void
  /** Gives several parts the same delay as one edit. */
  setDelayOf(ids: Iterable<string>, delay: number): void
  /** Names a part. A blank label takes the name away. */
  setLabel(id: string, label: string): void
  /** Changes what a text label says, or the title of a frame. */
  setText(id: string, text: string): void
  /** Sets how a text label is written: its size (`TEXT_SIZES` index), boldness, alignment and color. */
  setTextStyle(id: string, style: Partial<TextStyle>): void
  /** Gives a state machine part a new machine: one step of undo. */
  setMachine(id: string, machine: Machine): void
  /** Gives a ROM or a RAM a program and the words assembled from it, as one edit. */
  setProgram(id: string, program: MemoryProgram, words: Readonly<Record<string, number>>): void
  /**
   * Builds the machine of a state machine part from flip-flops and gates, as
   * a new circuit of the project, and opens it. Its id, or why it cannot.
   */
  machineToCircuit(id: string): { readonly circuit: string } | { readonly problem: string }
  /**
   * Builds an expression at the project's radix from gates, as a new
   * circuit whose output part is called `output`, and opens it. Its id, or
   * why it cannot, with the column of a mistake in the text.
   */
  expressionToCircuit(
    text: string,
    output: string,
  ): { readonly circuit: string } | { readonly problem: string; readonly column?: number }
  /**
   * Builds a table (`pastedTable.ts`) as a new circuit named `name` and
   * opens it: its first `inputs` columns are inputs, and its first line names
   * the columns when `header` says so. Gives the reason when it cannot.
   */
  tableToCircuit(
    text: string,
    inputs: number,
    header: boolean,
    name: string,
  ): { readonly circuit: string } | { readonly problem: string }
  /**
   * Adds circuits built for the user, such as the modules of a Verilog text,
   * and opens `open`. Their ids go on from `nextCircuit`. Nothing is added,
   * and the reason is given, when the project has no room for them.
   */
  addBuiltCircuits(built: readonly Circuit[], open: string): { readonly problem: string } | undefined
  /** Writes the bus at `terminal` in `format`, on every wire of its net. */
  setBusFormat(terminal: Terminal, format: BusFormat): void
  /** Gives the net at `terminal` a color of its own, 1 to `NET_COLORS`, or none with 0. */
  setNetColor(terminal: Terminal, color: number): void
  /** Puts a frame around the selection and selects it. */
  frameSelection(): void
  /** Arranges the whole open circuit left to right by depth (`layout.ts`), as one edit. */
  arrangeAll(): void
  /** Cleans up the open circuit (`tidy.ts`) as one edit, and says what it took away. */
  tidyCircuit(): { wires: number; junctions: number }
  /** Changes the size of a frame. */
  resizeFrame(id: string, size: Point): void
  /** Gives a switch or a push button a keyboard key, or none for null. */
  setKey(id: string, code: string | null): void
  /** Sets how many ticks a part takes to answer. */
  setDelay(id: string, delay: number): void
  setSelection(ids: Iterable<string>): void
  toggleSelected(id: string): void
  selectAll(): void
  undo(): void
  redo(): void
  /**
   * Goes straight to a step of the history: 0 is the oldest drawing kept,
   * `past.length` the one on screen now, and beyond it the steps of redo.
   */
  jumpHistory(index: number): void
  copy(): void
  cut(): void
  /**
   * Pastes the clipboard, a little further along each time; with `at`, its
   * top left corner goes there (the menu of the empty canvas).
   */
  paste(at?: Point): void
  setView(view: View): void
  zoomAt(factor: number, x: number, y: number): void
  /**
   * Shows the whole open circuit, if this is the first time it is on screen
   * and nothing says where to look. The canvas calls this with its size.
   */
  frame(width: number, height: number): void
  /** Shows the whole open circuit on a canvas of the given size. */
  fitToScreen(width: number, height: number): void
  setPlacing(placing: Placing | null): void
  setTheme(theme: ThemeChoice): void
  setCanvasLook(look: CanvasLook): void
  setValueColors(colors: ValueColors): void
  /** Writes the value beside every wire, or only beside buses. Kept by the browser. */
  setWireValues(shown: boolean): void
  setGateStyle(style: GateStyle): void
  /**
   * Changes the radix. The kit changes with it if it does not fit the new
   * radix, and digits on wires turn on when there are more than two values.
   */
  setRadix(radix: number): void
  /** Picks a gate kit. Ignored if the kit does not fit the radix. */
  setPreset(id: string): void
  updateSettings(
    changes: Partial<Pick<ProjectSettings, 'sandbox' | 'classicColors' | 'showDigits' | 'balanced'>>,
  ): void
  setPaletteColor(value: number, color: string): void
  resetPalette(): void

  setStepsOpen(open: boolean): void
  /** Says which step is on show. The switches are set by the session. */
  setStepIndex(index: number): void
  /** Adds a step after the one on show and shows it. */
  addStep(inputs: Readonly<Record<string, InputValue>>): void
  setStepNote(index: number, note: string): void
  setStepInputs(index: number, inputs: Readonly<Record<string, InputValue>>): void
  deleteStep(index: number): void

  /** Adds an empty circuit and opens it. Returns its id. */
  addCircuit(name?: string): string
  /** Opens another circuit of the project. */
  selectCircuit(id: string): void
  /** Opens the named circuit that part `id` stands for, noting where it was opened from. */
  enterCircuit(id: string): void
  /** Goes back to the circuit the open one was opened from, with that use selected. */
  goBack(): void
  /** Renames a circuit. A blank name is ignored. */
  renameCircuit(id: string, name: string): void
  /**
   * Copies a circuit, with its steps, tests and look, as a new circuit right
   * after it, and opens the copy. Why it cannot, or the new circuit's id.
   */
  duplicateCircuit(id: string): { readonly circuit: string } | { readonly problem: string }
  /** Moves a circuit's tab to place `to` in the order. Not a step of undo. */
  moveCircuit(id: string, to: number): void
  /**
   * Gives a circuit a look where it is used (`chipLook.ts`); every use of it
   * changes. Like its name, it is not part of undo.
   */
  setChipLook(id: string, look: ChipLook | undefined): void
  /**
   * Takes the circuits of library entry `entry` at `version` into the
   * project, by their ids in the entry, `top` the one that was put there. A
   * circuit the project already has from that entry is replaced in place,
   * so its uses stay, and its history of edits is let go; the others are
   * added. Opens `top` when it is new. Its id, or why it cannot.
   */
  takeFromLibrary(
    entry: string,
    version: number,
    list: readonly Circuit[],
    top: string,
  ): { readonly circuit: string; readonly replaced: boolean } | { readonly problem: string }
  /**
   * Pastes parts copied in another tab or project (`cutForClipboard`): the
   * circuits in `list` that `top` uses are matched to circuits of this
   * project with the same name and pins, the others added; then the drawing
   * of `top` is pasted like the clipboard. Why it cannot, or undefined.
   */
  pasteCircuits(list: readonly Circuit[], top: string): { readonly problem: string } | undefined
  /** Notes where circuits stand in the circuit library, by their ids; not part of undo. */
  markLibrary(marks: Readonly<Record<string, LibraryMark>>): void
  /**
   * Deletes a circuit, and with it every part that stands for it in the
   * other circuits. The last circuit of a project cannot be deleted.
   */
  removeCircuit(id: string): void
  /** Replaces everything with the given project. */
  loadProject(data: ProjectData): void
  /** Replaces everything with an empty project. */
  newProject(): void
}

type Data = Pick<
  EditorState,
  | 'doc'
  | 'past'
  | 'future'
  | 'selection'
  | 'view'
  | 'clipboard'
  | 'pasteCount'
  | 'lockedTried'
  | 'placing'
  | 'settings'
  | 'circuits'
  | 'order'
  | 'active'
  | 'nextCircuit'
  | 'parked'
  | 'restoredInputs'
  | 'unframed'
  | 'stepsOpen'
  | 'stepIndex'
  | 'trail'
>

/** The state for a freshly opened project, looking at it through `view`. */
function projectData(project: LoadedProject, view: View): Data {
  const parked: Record<string, Parked> = {}
  for (const id of project.order) {
    const stored = project.views[id]
    if (id !== project.active && stored) {
      parked[id] = { past: [], future: [], view: stored, selection: new Set() }
    }
  }
  return {
    doc: project.circuits[project.active].doc,
    past: [],
    future: [],
    selection: new Set(),
    view: project.views[project.active] ?? view,
    clipboard: null,
    pasteCount: 0,
    lockedTried: 0,
    placing: null,
    settings: project.settings,
    circuits: project.circuits,
    order: project.order,
    active: project.active,
    nextCircuit: project.nextCircuit,
    parked,
    restoredInputs: project.inputs,
    stepsOpen: false,
    stepIndex: 0,
    trail: [],
    unframed: new Set(
      project.order.filter(
        (id) => !project.views[id] && Object.keys(project.circuits[id].doc.components).length > 0,
      ),
    ),
  }
}

/** How many circuits deep the way back reaches. */
const MAX_TRAIL = 16

export const useEditor = create<EditorState>()((set, get) => {
  /**
   * Puts `doc` in place as the open circuit's drawing. Parts that stand for
   * a named circuit are brought up to date everywhere, since the edit may
   * have changed the pins of this circuit.
   */
  const place = (doc: CircuitDoc): Pick<EditorState, 'doc' | 'circuits'> => {
    const state = get()
    const circuits = reconcileAll({
      ...state.circuits,
      [state.active]: { ...state.circuits[state.active], doc },
    })
    return { doc: circuits[state.active].doc, circuits }
  }

  /** Notes that the selection, about to move or turn, holds a locked part. */
  const noteLocked = (): void => {
    const { doc, selection, lockedTried } = get()
    if ([...selection].some((id) => doc.components[id]?.locked)) set({ lockedTried: lockedTried + 1 })
  }

  /** Makes `doc` current and records the previous one for undo. */
  const commit = (doc: CircuitDoc, selection?: Iterable<string>): void => {
    const state = get()
    if (doc === state.doc) return
    // A drawing past the limits of a file could not be read back whole.
    if (!withinBounds(doc)) return
    const placed = place(doc)
    const grew = Object.keys(doc.components).length > Object.keys(state.doc.components).length
    if (grew && largestFlat(placed.circuits) > MAX_FLAT_PARTS) return
    set({
      ...placed,
      past: [...state.past, state.doc].slice(-HISTORY_LIMIT),
      future: [],
      selection: existingIds(placed.doc, selection ?? state.selection),
    })
  }

  /** Adds a drawing built for the user as a new circuit named after `base`, and opens it. */
  const addBuiltCircuit = (doc: CircuitDoc, base: string): { readonly circuit: string } => {
    const state = get()
    const id = `k${state.nextCircuit}`
    const names = new Set(Object.values(state.circuits).map((circuit) => circuit.name))
    let name = base
    for (let number = 2; names.has(name); number++) name = `${base} ${number}`
    set({
      circuits: { ...state.circuits, [id]: { id, name, doc } },
      order: [...state.order, id],
      nextCircuit: state.nextCircuit + 1,
      unframed: new Set([...state.unframed, id]),
    })
    get().selectCircuit(id)
    return { circuit: id }
  }

  /** Puts a new list of steps on the open circuit. Not a step of undo. */
  const putSteps = (steps: readonly Step[], stepIndex: number): void => {
    const state = get()
    const circuit = state.circuits[state.active]
    if (steps === (circuit.steps ?? [])) return
    set({
      circuits: { ...state.circuits, [state.active]: { ...circuit, steps } },
      stepIndex: Math.max(0, Math.min(steps.length - 1, stepIndex)),
    })
  }
  const stepsNow = (): readonly Step[] => get().circuits[get().active].steps ?? []

  return {
    ...projectData(emptyProject(), DEFAULT_VIEW),
    epoch: 0,
    theme: loadTheme(),
    canvasLook: loadChoice(LOOK_KEY, ['classic', 'blueprint', 'chalk', 'scope'], 'classic'),
    gateStyle: loadChoice(GATES_KEY, ['ansi', 'iec'], 'ansi'),
    valueColors: loadChoice(VALUE_COLORS_KEY, ['standard', 'safe'], 'standard'),
    wireValues: loadChoice(WIRE_VALUES_KEY, ['off', 'on'], 'off') === 'on',

    setStepsOpen(stepsOpen) {
      set({ stepsOpen })
    },

    setStepIndex(index) {
      const last = stepsNow().length - 1
      set({ stepIndex: Math.max(0, Math.min(last, index)) })
    },

    addStep(inputs) {
      const steps = stepsNow()
      const at = steps.length === 0 ? -1 : get().stepIndex
      const next = insertStep(steps, at, { note: '', inputs })
      if (next.length > steps.length) putSteps(next, at + 1)
    },

    setStepNote(index, note) {
      putSteps(changeStep(stepsNow(), index, { note: cleanNote(note) }), get().stepIndex)
    },

    setStepInputs(index, inputs) {
      putSteps(changeStep(stepsNow(), index, { inputs }), get().stepIndex)
    },

    deleteStep(index) {
      const { stepIndex } = get()
      putSteps(removeStep(stepsNow(), index), index < stepIndex ? stepIndex - 1 : stepIndex)
    },

    addComponent(type, pos, circuit, splice, turns = 0) {
      const { doc, circuits, active } = get()
      const put = (fresh: { doc: CircuitDoc; id: string }): void => {
        // Turned as it was carried, before it looks for a wire to go into.
        const added = { doc: turnComponents(fresh.doc, [fresh.id], turns), id: fresh.id }
        const target = splice ? spliceTarget(doc, added.doc.components[added.id]) : undefined
        const placed = (target && applySplice(added.doc, added.id, target)) ?? added.doc
        commit(splice ? joinTouching(placed, new Set([added.id])) : placed, [added.id])
      }
      let spot = pos
      const taken = (p: Point) =>
        Object.values(doc.components).some((component) => samePoint(component.pos, p))
      while (taken(spot)) spot = { x: spot.x + 1, y: spot.y + 1 }
      if (type === SUB_TYPE) {
        if (circuit === undefined || !canPlace(circuits, active, circuit)) return
        put(addSubcircuit(doc, subRefOf(circuits[circuit]), spot))
        return
      }
      const added =
        type === TEXT_TYPE
          ? addText(doc, spot, t('Text'))
          : type === FRAME_TYPE
            ? addFrame(doc, spot, undefined, t('Frame'))
            : type === NET_TYPE
              ? addNetLabel(doc, spot, freeNetName(doc))
              : addComponent(doc, type, spot, {
              params: placementParams(type, get().settings.radix),
              label: freePinName(doc, type),
            })
      put(added)
    },

    addWired(type, at, from, circuit) {
      const { doc, circuits, active, settings } = get()
      if (!doc.components[from.component]) return
      let added: { doc: CircuitDoc; id: string }
      if (type === SUB_TYPE) {
        if (circuit === undefined || !canPlace(circuits, active, circuit)) return
        added = addSubcircuit(doc, subRefOf(circuits[circuit]), at)
      } else if (type === NET_TYPE) {
        added = addNetLabel(doc, at, freeNetName(doc))
      } else if (isAnnotation(type)) {
        get().addComponent(type, at)
        return
      } else {
        added = addComponent(doc, type, at, {
          params: placementParams(type, settings.radix),
          label: freePinName(doc, type),
        })
      }
      const pin = pinToMeet(added.doc, from, added.id)
      const end = pin && terminalEnd(added.doc, pin)
      if (!pin || !end) {
        commit(added.doc, [added.id])
        return
      }
      // The part moves so that its pin is where the wire was let go.
      const moved = moveItems(added.doc, [added.id], at.x - end.pos.x, at.y - end.pos.y)
      const wired = connectEnds(moved, { kind: 'terminal', terminal: from }, { kind: 'terminal', terminal: pin })
      commit(wired ?? moved, [added.id])
    },

    connect(a, b) {
      const next = connectEnds(get().doc, a, b)
      if (!next) return false
      commit(next)
      return true
    },

    moveWireEnd(wireId, end, to) {
      const next = moveWireEnd(get().doc, wireId, end, to)
      if (!next) return false
      commit(next, [wireId])
      return true
    },

    moveSelection(dx, dy, splice, turns = 0) {
      const { doc: before, selection } = get()
      noteLocked()
      const doc = turnComponents(before, selection, turns)
      if (!splice) {
        commit(moveItems(doc, selection, dx, dy))
        return
      }
      // A drag: a part goes into a wire it lands on, and pins that land on pins join.
      commit(joinTouching(moveAndSplice(doc, selection, dx, dy), withFrameContents(doc, selection)))
    },

    bendWire(wireId, at, dx, dy) {
      if (dx === 0 && dy === 0) return
      const bent = bendWire(get().doc, wireId, at, dx, dy)
      if (!bent) return
      // The stretch that moved stays selected, with its handles, to drag on or set back.
      const moved = new Set(bent.junctions)
      const onBend = (end: Terminal): boolean => end.kind === 'junction' && moved.has(end.junction)
      const pieces = Object.values(bent.doc.wires).filter((wire) => onBend(wire.from) || onBend(wire.to))
      const stretch = pieces.find((wire) => onBend(wire.from) && onBend(wire.to)) ?? pieces[0]
      commit(bent.doc, stretch ? [stretch.id] : bent.junctions)
    },

    duplicateSelection(dx, dy) {
      const { doc, selection } = get()
      if (dx === 0 && dy === 0) return
      const copied = duplicateItems(doc, selection, { x: dx, y: dy })
      if (copied.ids.length > 0) commit(copied.doc, copied.ids)
    },

    frameSelection() {
      const { doc, selection } = get()
      const framed = frameAround(doc, selection)
      if (framed) commit(framed.doc, [framed.id])
    },

    arrangeAll() {
      commit(autoLayout(get().doc))
    },

    tidyCircuit() {
      const { doc, selection } = get()
      const tidied = tidyCircuit(doc)
      if (tidied.doc === doc) return { wires: 0, junctions: 0 }
      // What stays selected is what is still there.
      const kept = [...selection].filter(
        (id) => Object.hasOwn(tidied.doc.components, id) || Object.hasOwn(tidied.doc.wires, id) || Object.hasOwn(tidied.doc.junctions, id),
      )
      commit(tidied.doc, kept)
      return { wires: tidied.wires, junctions: tidied.junctions }
    },

    resizeFrame(id, size) {
      commit(resizeFrame(get().doc, id, size))
    },

    alignSelection(edge) {
      const { doc, selection } = get()
      noteLocked()
      commit(alignItems(doc, selection, edge))
    },

    distributeSelection(axis) {
      const { doc, selection } = get()
      noteLocked()
      commit(distributeItems(doc, selection, axis))
    },

    selectionToCircuit() {
      const state = get()
      const id = `k${state.nextCircuit}`
      const names = new Set(Object.values(state.circuits).map((circuit) => circuit.name))
      let number = state.order.length + 1
      while (names.has(t('Circuit {number}', { number }))) number++
      const name = t('Circuit {number}', { number })
      const result = extractCircuit(state.doc, state.selection, id, name)
      if (!result) return null
      set({
        circuits: { ...state.circuits, [id]: { id, name, doc: result.inner } },
        order: [...state.order, id],
        nextCircuit: state.nextCircuit + 1,
        unframed: new Set([...state.unframed, id]),
      })
      commit(result.doc, [result.part])
      return id
    },

    rotateSelection() {
      const { doc, selection } = get()
      noteLocked()
      commit(rotateComponents(doc, selection))
    },

    flipSelection() {
      const { doc, selection } = get()
      noteLocked()
      commit(flipComponents(doc, selection))
    },

    lockSelection(locked) {
      const { doc, selection } = get()
      commit(setLocked(doc, selection, locked))
    },

    selectSameAs(id) {
      const { doc } = get()
      const model = doc.components[id]
      if (!model) return
      const same = Object.values(doc.components).filter(
        (part) => part.type === model.type && part.sub?.circuit === model.sub?.circuit,
      )
      set({ selection: new Set(same.map((part) => part.id)) })
    },

    deleteSelection() {
      const { doc, selection } = get()
      commit(deleteItems(doc, selection))
    },

    disconnect(wireId) {
      const { doc } = get()
      if (doc.wires[wireId]) commit(deleteItems(doc, [wireId]))
    },

    setTests(text) {
      const state = get()
      const circuit = state.circuits[state.active]
      const tests = text.slice(0, MAX_TESTS_LENGTH)
      if ((circuit.tests ?? '') === tests) return
      const { tests: _old, ...rest } = circuit
      set({ circuits: { ...state.circuits, [state.active]: tests === '' ? rest : { ...rest, tests } } })
    },

    unbendWire(wireId) {
      const straight = unbendWire(get().doc, wireId)
      if (straight) commit(straight.doc, [straight.wire])
    },

    setParams(id, changes) {
      commit(setComponentParams(get().doc, id, changes))
    },

    setParamsOf(ids, changes) {
      commit(setPartsParams(get().doc, ids, changes))
    },

    setDelayOf(ids, delay) {
      commit(setPartsDelay(get().doc, ids, delay))
    },

    replacePart(id, type) {
      const done = replaceInDoc(get().doc, id, type, get().settings.radix)
      if (!done) return undefined
      commit(done.doc, [id])
      return get().doc.components[id]?.type === type ? done.dropped : undefined
    },

    setLabel(id, label) {
      commit(setComponentLabel(get().doc, id, label))
    },

    setText(id, text) {
      commit(setComponentText(get().doc, id, text))
    },

    setTextStyle(id, style) {
      commit(setTextStyle(get().doc, id, style))
    },

    setMachine(id, machine) {
      commit(setComponentMachine(get().doc, id, machine))
    },

    setProgram(id, program, words) {
      commit(setComponentProgram(get().doc, id, program, words))
    },

    machineToCircuit(partId) {
      const state = get()
      const machine = state.doc.components[partId]?.machine
      if (!machine) return { problem: t('This part is not a state machine.') }
      if (state.order.length >= MAX_CIRCUITS) {
        return { problem: t('A project holds at most {most} circuits.', { most: MAX_CIRCUITS }) }
      }
      const doc = machineCircuit(machine, state.settings.radix)
      if (typeof doc === 'string') return { problem: doc }
      return addBuiltCircuit(doc, `${state.doc.components[partId].label ?? 'Machine'} gates`)
    },

    expressionToCircuit(text, output) {
      const { settings, order } = get()
      if (order.length >= MAX_CIRCUITS) return { problem: t('A project holds at most {most} circuits.', { most: MAX_CIRCUITS }) }
      const parsed = parseExpression(text, settings.radix)
      if (isExpressionError(parsed)) return { problem: parsed.message, column: parsed.column }
      const name = output.trim().slice(0, MAX_LABEL) || 'F'
      if (parsed.variables.includes(name)) {
        return { problem: t('The output cannot be called “{name}”, like an input.', { name }) }
      }
      return addBuiltCircuit(expressionCircuit(parsed, settings.radix, name), name)
    },

    tableToCircuit(text, inputs, header, name) {
      const { settings, order } = get()
      if (order.length >= MAX_CIRCUITS) return { problem: t('A project holds at most {most} circuits.', { most: MAX_CIRCUITS }) }
      const table = parseTable(text, settings.radix, header)
      if (isTableProblem(table)) return table
      const doc = tableCircuit(table, inputs, settings.radix)
      if (isTableProblem(doc)) return doc
      if (!withinBounds(doc)) return { problem: t('The circuit of this table is larger than a project can hold.') }
      return addBuiltCircuit(doc, cleanCircuitName(name) ?? t('Circuit from a table'))
    },

    addBuiltCircuits(built, open) {
      const state = get()
      if (built.length === 0) return { problem: t('There is no circuit to add.') }
      if (state.order.length + built.length > MAX_CIRCUITS) {
        return { problem: t('A project holds at most {most} circuits.', { most: MAX_CIRCUITS }) }
      }
      // They were built against the project as it was, each part naming a circuit by its id.
      if (built.some((circuit, index) => circuit.id !== `k${state.nextCircuit + index}`)) {
        return { problem: t('The project changed while the circuits were built. Build them again.') }
      }
      const circuits = { ...state.circuits }
      for (const circuit of built) circuits[circuit.id] = circuit
      if (built.some((circuit) => !withinBounds(circuit.doc)) || largestFlat(circuits) > MAX_FLAT_PARTS) {
        return { problem: t('These circuits are larger than a project can hold.') }
      }
      const ids = built.map((circuit) => circuit.id)
      set({
        circuits,
        order: [...state.order, ...ids],
        nextCircuit: state.nextCircuit + built.length,
        unframed: new Set([...state.unframed, ...ids]),
      })
      get().selectCircuit(ids.includes(open) ? open : ids[ids.length - 1])
      return undefined
    },

    setNetColor(terminal, color) {
      commit(setNetColor(get().doc, terminal, color))
    },

    setBusFormat(terminal, format) {
      commit(setBusFormat(get().doc, terminal, format))
    },

    setKey(id, code) {
      commit(setComponentKey(get().doc, id, code))
    },

    setDelay(id, delay) {
      commit(setComponentDelay(get().doc, id, delay))
    },

    setSelection(ids) {
      set({ selection: existingIds(get().doc, ids) })
    },

    toggleSelected(id) {
      const selection = new Set(get().selection)
      if (!selection.delete(id)) selection.add(id)
      set({ selection: existingIds(get().doc, selection) })
    },

    selectAll() {
      const { doc } = get()
      set({
        selection: new Set([
          ...Object.keys(doc.components),
          ...Object.keys(doc.junctions),
          ...Object.keys(doc.wires),
        ]),
      })
    },

    undo() {
      const { doc, past, future, selection } = get()
      const previous = past[past.length - 1]
      if (!previous) return
      // An old drawing can hold parts of circuits that changed since.
      const placed = place(previous)
      set({
        ...placed,
        past: past.slice(0, -1),
        future: [doc, ...future],
        selection: existingIds(placed.doc, selection),
        lastStep: { kind: 'undo', from: doc, to: placed.doc },
      })
    },

    redo() {
      const { doc, past, future, selection } = get()
      const next = future[0]
      if (!next) return
      const placed = place(next)
      set({
        ...placed,
        past: [...past, doc],
        future: future.slice(1),
        selection: existingIds(placed.doc, selection),
        lastStep: { kind: 'redo', from: doc, to: placed.doc },
      })
    },

    jumpHistory(index) {
      const { doc, past, future, selection } = get()
      const steps = [...past, doc, ...future]
      if (index === past.length || index < 0 || index >= steps.length) return
      const placed = place(steps[index])
      set({
        ...placed,
        past: steps.slice(0, index),
        future: steps.slice(index + 1),
        selection: existingIds(placed.doc, selection),
      })
    },

    copy() {
      const { doc, selection } = get()
      const fragment = copyItems(doc, selection)
      if (fragment.components.length === 0 && fragment.junctions.length === 0) return
      set({ clipboard: fragment, pasteCount: 0 })
    },

    cut() {
      get().copy()
      get().deleteSelection()
    },

    paste(at) {
      const { doc, clipboard, pasteCount, circuits, active } = get()
      if (!clipboard) return
      // Copied in another circuit, a part may not be allowed in this one.
      const fits = clipboard.components.filter(
        (component) => !component.sub || canPlace(circuits, active, component.sub.circuit),
      )
      const fragment =
        fits.length === clipboard.components.length ? clipboard : { ...clipboard, components: fits }
      if (at) {
        const corners = [...fragment.components, ...fragment.junctions].map((item) => item.pos)
        if (corners.length === 0) return
        const left = Math.min(...corners.map((p) => p.x))
        const top = Math.min(...corners.map((p) => p.y))
        const pasted = pasteFragment(doc, fragment, { x: at.x - left, y: at.y - top })
        commit(pasted.doc, pasted.ids)
        return
      }
      const shift = 2 * (pasteCount + 1)
      const pasted = pasteFragment(doc, fragment, { x: shift, y: shift })
      commit(pasted.doc, pasted.ids)
      set({ pasteCount: pasteCount + 1 })
    },

    setView(view) {
      set({ view })
    },

    zoomAt(factor, x, y) {
      set({ view: zoomAt(get().view, factor, x, y) })
    },

    frame(width, height) {
      const state = get()
      if (!state.unframed.has(state.active)) return
      const unframed = new Set(state.unframed)
      unframed.delete(state.active)
      const bounds = docBounds(state.doc)
      set({ unframed, view: bounds ? fitView(bounds, width, height) : state.view })
    },

    fitToScreen(width, height) {
      const bounds = docBounds(get().doc)
      if (bounds && width > 0 && height > 0) set({ view: fitView(bounds, width, height) })
    },

    setPlacing(placing) {
      set({ placing })
    },

    setTheme(theme) {
      saveTheme(theme)
      applyTheme(theme)
      set({ theme })
    },

    setCanvasLook(canvasLook) {
      saveChoice(LOOK_KEY, canvasLook, 'classic')
      applyLook(canvasLook)
      set({ canvasLook })
    },

    setWireValues(shown) {
      saveChoice(WIRE_VALUES_KEY, shown ? 'on' : 'off', 'off')
      set({ wireValues: shown })
    },

    setValueColors(valueColors) {
      saveChoice(VALUE_COLORS_KEY, valueColors, 'standard')
      set({ valueColors })
    },

    setGateStyle(gateStyle) {
      saveChoice(GATES_KEY, gateStyle, 'ansi')
      set({ gateStyle })
    },

    setRadix(radix) {
      const { settings } = get()
      if (!Number.isInteger(radix) || radix < MIN_RADIX || radix > MAX_RADIX) return
      if (radix === settings.radix) return
      const current = findPreset(settings.preset)
      const preset =
        current && presetAvailable(current, radix) ? current.id : defaultPresetId(radix)
      // Crossing between two values and more is when the look should follow.
      const crossed = radix > 2 !== settings.radix > 2
      const showDigits = crossed ? radix > 2 : settings.showDigits
      set({ settings: { ...settings, radix, preset, showDigits } })
    },

    setPreset(id) {
      const { settings } = get()
      const preset = findPreset(id)
      if (!preset || !presetAvailable(preset, settings.radix)) return
      set({ settings: { ...settings, preset: id } })
    },

    updateSettings(changes) {
      set({ settings: { ...get().settings, ...changes } })
    },

    setPaletteColor(value, color) {
      const { settings } = get()
      if (value < 0 || value >= settings.palette.length) return
      const palette = [...settings.palette]
      palette[value] = color
      set({ settings: { ...settings, palette } })
    },

    resetPalette() {
      set({ settings: { ...get().settings, palette: DEFAULT_PALETTE } })
    },

    addCircuit(name) {
      const state = get()
      const id = `k${state.nextCircuit}`
      const names = new Set(Object.values(state.circuits).map((circuit) => circuit.name))
      let chosen = cleanCircuitName(name ?? '')
      for (let number = state.order.length + 1; chosen === undefined; number++) {
        const free = t('Circuit {number}', { number })
        if (!names.has(free)) chosen = free
      }
      const doc: CircuitDoc = { components: {}, junctions: {}, wires: {}, nextId: 1 }
      set({
        circuits: { ...state.circuits, [id]: { id, name: chosen, doc } },
        order: [...state.order, id],
        nextCircuit: state.nextCircuit + 1,
      })
      get().selectCircuit(id)
      return id
    },

    duplicateCircuit(id) {
      const state = get()
      if (!Object.hasOwn(state.circuits, id)) return { problem: t('There is no such circuit.') }
      if (state.order.length >= MAX_CIRCUITS) {
        return { problem: t('A project holds at most {most} circuits.', { most: MAX_CIRCUITS }) }
      }
      const source = state.circuits[id]
      const copy = `k${state.nextCircuit}`
      const names = new Set(Object.values(state.circuits).map((circuit) => circuit.name))
      const base = t('{name} copy', { name: source.name }).slice(0, MAX_CIRCUIT_NAME)
      let name = base
      for (let number = 2; names.has(name); number++) name = `${base} ${number}`
      // Not the challenge or the library entry: the copy is the user's own.
      const { challenge: _challenge, library: _library, ...kept } = source
      const order = [...state.order]
      order.splice(order.indexOf(id) + 1, 0, copy)
      set({
        circuits: { ...state.circuits, [copy]: { ...kept, id: copy, name } },
        order,
        nextCircuit: state.nextCircuit + 1,
        unframed: new Set([...state.unframed, copy]),
      })
      get().selectCircuit(copy)
      return { circuit: copy }
    },

    moveCircuit(id, to) {
      const { order } = get()
      const from = order.indexOf(id)
      const place = Math.max(0, Math.min(order.length - 1, Math.round(to)))
      if (from < 0 || from === place) return
      const next = order.filter((other) => other !== id)
      next.splice(place, 0, id)
      set({ order: next })
    },

    selectCircuit(id) {
      const state = get()
      if (id === state.active || !(id in state.circuits)) return
      const parked: Record<string, Parked> = {
        ...state.parked,
        [state.active]: {
          past: state.past,
          future: state.future,
          view: state.view,
          selection: state.selection,
        },
      }
      const mine = parked[id]
      delete parked[id]
      const doc = state.circuits[id].doc
      set({
        active: id,
        doc,
        past: mine?.past ?? [],
        future: mine?.future ?? [],
        view: mine?.view ?? state.view,
        selection: existingIds(doc, mine?.selection ?? []),
        parked,
        placing: null,
        stepIndex: 0,
      })
    },

    enterCircuit(id) {
      const state = get()
      const circuit = state.doc.components[id]?.sub?.circuit
      if (!circuit || !(circuit in state.circuits) || circuit === state.active) return
      // A trail that does not end where we are is from another walk: start again.
      const kept = state.trail.at(-1)?.to === state.active ? state.trail : []
      const trail = [...kept, { from: state.active, part: id, to: circuit }].slice(-MAX_TRAIL)
      get().selectCircuit(circuit)
      set({ trail })
    },

    goBack() {
      const { trail, active, circuits } = get()
      const last = trail.at(-1)
      if (!last || last.to !== active || !(last.from in circuits)) return
      get().selectCircuit(last.from)
      set({
        trail: trail.slice(0, -1),
        selection: existingIds(get().doc, [last.part]),
      })
    },

    renameCircuit(id, name) {
      const state = get()
      const circuit = state.circuits[id]
      const chosen = cleanCircuitName(name)
      if (!circuit || chosen === undefined || chosen === circuit.name) return
      const circuits = reconcileAll({ ...state.circuits, [id]: { ...circuit, name: chosen } })
      set({ circuits, doc: circuits[state.active].doc })
    },

    setChipLook(id, look) {
      const state = get()
      if (!Object.hasOwn(state.circuits, id)) return
      const circuit = state.circuits[id]
      const clean = cleanChipLook(look)
      if (sameChipLook(circuit.look, clean)) return
      const { look: _old, ...rest } = circuit
      const circuits = reconcileAll({ ...state.circuits, [id]: clean ? { ...rest, look: clean } : rest })
      set({ circuits, doc: circuits[state.active].doc })
    },

    pasteCircuits(list, top) {
      const state = get()
      const copy = list.find((circuit) => circuit.id === top)
      if (!copy) return { problem: t('There is no circuit to add.') }
      const own = Object.values(state.circuits)
      const pinsOf = (circuit: Circuit): string => JSON.stringify(interfaceOf(circuit.doc))
      const names = new Set(own.map((circuit) => circuit.name))
      const idFor = new Map<string, string>()
      const added: Circuit[] = []
      let next = state.nextCircuit
      // Each circuit comes before those that use it, so what it uses is matched first.
      for (const circuit of list) {
        if (circuit.id === top) continue
        const same = own.find((mine) => mine.name === circuit.name && pinsOf(mine) === pinsOf(circuit))
        if (same) {
          idFor.set(circuit.id, same.id)
          continue
        }
        idFor.set(circuit.id, `k${next++}`)
        let name = circuit.name
        for (let number = 2; names.has(name); number++) name = `${circuit.name} ${number}`
        names.add(name)
        added.push({ id: circuit.id, name, doc: circuit.doc, ...(circuit.look ? { look: circuit.look } : {}) })
      }
      if (state.order.length + added.length > MAX_CIRCUITS) {
        return { problem: t('A project holds at most {most} circuits.', { most: MAX_CIRCUITS }) }
      }
      const remapped = remapCircuits([...added, copy], idFor)
      const fresh = remapped.slice(0, -1)
      const doc = remapped[remapped.length - 1].doc
      const merged: Record<string, Circuit> = { ...state.circuits }
      for (const circuit of fresh) merged[circuit.id] = circuit
      const circuits = reconcileAll(merged)
      if (!withinBounds(doc) || fresh.some((circuit) => !withinBounds(circuit.doc)) || largestFlat(circuits) > MAX_FLAT_PARTS) {
        return { problem: t('These circuits are larger than a project can hold.') }
      }
      const ids = fresh.map((circuit) => circuit.id)
      set({
        circuits,
        order: [...state.order, ...ids],
        nextCircuit: next,
        unframed: new Set([...state.unframed, ...ids]),
        clipboard: {
          components: Object.values(doc.components),
          junctions: Object.values(doc.junctions),
          wires: Object.values(doc.wires),
        },
        pasteCount: 0,
      })
      get().paste()
      return undefined
    },

    takeFromLibrary(entry, version, list, top) {
      const state = get()
      const idFor = new Map<string, string>()
      const added: string[] = []
      let next = state.nextCircuit
      for (const circuit of list) {
        const have = Object.values(state.circuits).find(
          (own) => own.library?.entry === entry && own.library.origin === circuit.id,
        )
        if (have) idFor.set(circuit.id, have.id)
        else {
          idFor.set(circuit.id, `k${next++}`)
          added.push(idFor.get(circuit.id)!)
        }
      }
      if (!idFor.has(top)) return { problem: t('There is no circuit to add.') }
      if (state.order.length + added.length > MAX_CIRCUITS) {
        return { problem: t('A project holds at most {most} circuits.', { most: MAX_CIRCUITS }) }
      }
      const merged: Record<string, Circuit> = { ...state.circuits }
      for (const circuit of remapCircuits(list, idFor)) {
        const origin = list.find((given) => idFor.get(given.id) === circuit.id)!.id
        // A circuit replaced keeps what is the project's own: its steps and tests.
        const { look: _look, library: _mark, ...own } = state.circuits[circuit.id] ?? ({} as Partial<Circuit>)
        merged[circuit.id] = {
          ...own,
          id: circuit.id,
          name: circuit.name,
          doc: circuit.doc,
          ...(circuit.look ? { look: circuit.look } : {}),
          library: { entry, version, origin },
        }
      }
      const circuits = reconcileAll(merged)
      if (list.some((circuit) => !withinBounds(circuit.doc)) || largestFlat(circuits) > MAX_FLAT_PARTS) {
        return { problem: t('These circuits are larger than a project can hold.') }
      }
      const replaced = new Set([...idFor.values()].filter((id) => !added.includes(id)))
      const parked = { ...state.parked }
      for (const id of replaced) delete parked[id]
      const fresh = replaced.has(state.active)
      set({
        circuits,
        order: [...state.order, ...added],
        nextCircuit: next,
        parked,
        doc: circuits[state.active].doc,
        ...(fresh ? { past: [], future: [], selection: new Set<string>() } : {}),
        unframed: new Set([...state.unframed, ...added]),
      })
      const circuit = idFor.get(top)!
      if (added.includes(circuit)) get().selectCircuit(circuit)
      return { circuit, replaced: !added.includes(circuit) }
    },

    markLibrary(marks) {
      const state = get()
      const circuits: Record<string, Circuit> = { ...state.circuits }
      let changed = false
      for (const [id, mark] of Object.entries(marks)) {
        if (!Object.hasOwn(circuits, id)) continue
        circuits[id] = { ...circuits[id], library: mark }
        changed = true
      }
      if (changed) set({ circuits, doc: circuits[state.active].doc })
    },

    removeCircuit(id) {
      if (!(id in get().circuits) || get().order.length <= 1) return
      if (id === get().active) {
        const { order } = get()
        const index = order.indexOf(id)
        get().selectCircuit(order[index + 1] ?? order[index - 1])
      }
      const state = get()
      const rest = { ...state.circuits }
      delete rest[id]
      const parked = { ...state.parked }
      delete parked[id]
      const circuits = reconcileAll(rest)
      const doc = circuits[state.active].doc
      set({
        circuits,
        doc,
        order: state.order.filter((other) => other !== id),
        parked,
        selection: existingIds(doc, state.selection),
      })
    },

    loadProject(data) {
      const state = get()
      set({ ...projectData(fromProjectData(data), state.view), epoch: state.epoch + 1 })
    },

    newProject() {
      const state = get()
      set({ ...projectData(emptyProject(), state.view), epoch: state.epoch + 1 })
    },
  }
})

applyTheme(useEditor.getState().theme)
applyLook(useEditor.getState().canvasLook)

/** Puts the editor back to an empty project. Meant for tests. */
export function resetEditor(): void {
  useEditor.setState({ ...projectData(emptyProject(), DEFAULT_VIEW), epoch: 0 })
}
