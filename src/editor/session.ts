import { Simulator, Z, formatSignal } from '../core/index.ts'
import type { CircuitCost, Digit, Signal } from '../core/index.ts'
import { t } from '../i18n/index.ts'
import { formatAt } from './busFormat.ts'
import { terminalNets } from './connectivity.ts'
import { terminalEnd, terminalKey } from './document.ts'
import type { BusFormat, CircuitDoc, Terminal } from './document.ts'
import type { Point } from './geometry.ts'
import { toProjectData } from './project.ts'
import type { ProjectData } from './project.ts'
import { digitKey, digitRows, scopeSignals } from './scope.ts'
import type { Recorder } from './scope.ts'
import { LiveWorker, localLink } from './hostLink.ts'
import type { HostLink, WorkerPort } from './hostLink.ts'
import { JournaledSimulator } from './journaledSim.ts'
import { SimHost } from './simHost.ts'
import type { HostBreak, HostReport, HostRow } from './simHost.ts'
import type { PartNamer } from './editNames.ts'
import { readLiveValues } from './liveValues.ts'
import type { ValueSource } from './liveValues.ts'
import { circuitProblems } from './problems.ts'
import type { Problem } from './problems.ts'
import type { ScopeSignal } from './scope.ts'
import { SimBridge } from './simBridge.ts'
import type { NodePin, PartReading } from './simBridge.ts'
import { useSim } from './simStore.ts'
import type { BreakWhen, WorkKind } from './simStore.ts'
import type { InputValue } from './steps.ts'
import { useEditor } from './store.ts'
import { WireTrail } from './trail.ts'
import type { TrailStep } from './trail.ts'
import { pinWidth } from './widths.ts'
import type { EditorState } from './store.ts'
import type { View } from './view.ts'

/*
 * The simulators behind the project. Each circuit that has been opened has
 * one of its own, so a circuit is found as it was left when the user comes
 * back to its tab. Only the open one runs. Each follows every edit, so the
 * circuit exists in the engine at all times, as it does in CedarLogic.
 */

/** A wire the run stops at. What it carried last is the host's to keep. */
interface Breakpoint {
  /** A terminal on the wire. It says which wire is meant after any edit. */
  readonly terminal: Terminal
  readonly when: BreakWhen
}

/** A wire the user added to the timing diagram. */
interface Watch {
  readonly terminal: Terminal
  readonly name: string
}

interface Engine {
  readonly bridge: SimBridge
  /**
   * What runs the circuit and keeps the record of its timing diagram: on
   * the page, or in the worker of the live simulation.
   */
  host: HostLink
  /** The breakpoints of this circuit, by `terminalKey`. */
  readonly breaks: Map<string, Breakpoint>
  /** The wires that have a row of their own in the timing diagram, by `terminalKey`. */
  readonly watches: Map<string, Watch>
  /** The wires pinned to the meter board, by `terminalKey`, in the order they were pinned. */
  readonly meters: Map<string, Watch>
  cost: CircuitCost
  /** The longest path as the canvas marks it, worked out when first shown after an edit. */
  critical: CriticalMarks | undefined
  /** The rows of the timing diagram, for the drawing they were made from. */
  rows: { readonly doc: CircuitDoc; readonly list: readonly ScopeSignal[] } | undefined
  /** The bus rows of the timing diagram opened to their digits, by row key. */
  readonly opened: Set<string>
  /** The last values of every net, for the probe. */
  readonly trail: WireTrail
}

/** What the canvas marks of the longest path: parts and wires, by id. */
export interface CriticalMarks {
  readonly parts: ReadonlySet<string>
  readonly wires: ReadonlySet<string>
}

/**
 * Every row of a circuit's timing diagram: the ones picked for it, then the
 * added wires. Kept until the drawing changes or `watchesChanged` is called,
 * since every tick asks for them.
 */
function scopeRows(engine: Pick<Engine, 'watches' | 'rows' | 'opened'>, doc: CircuitDoc): readonly ScopeSignal[] {
  if (engine.rows?.doc === doc) return engine.rows.list
  const added = [...engine.watches].map(
    ([key, watch]): ScopeSignal => ({
      key: `w:${key}`,
      name: watch.name,
      kind: 'wire',
      pin: watch.terminal,
      format: formatAt(doc, watch.terminal),
    }),
  )
  const list: ScopeSignal[] = []
  for (const row of [...scopeSignals(doc), ...added]) {
    const width = pinWidth(doc, row.pin) ?? 1
    list.push(width > 1 ? { ...row, width } : row)
    if (width > 1 && engine.opened.has(row.key)) list.push(...digitRows(row, width))
  }
  engine.rows = { doc, list }
  return list
}

/** Drops the timing rows kept for a circuit whose added wires changed. */
function watchesChanged(engine: Engine): void {
  engine.rows = undefined
}

/** The rows of the timing diagram as the host records them: by simulator pin. */
function hostRows(engine: Engine, doc: CircuitDoc): HostRow[] {
  const { bridge } = engine
  return scopeRows(engine, doc).map((row) => ({
    key: row.key,
    pin: bridge.pinAt(terminalKey(row.pin)) ?? null,
    ...(row.digit === undefined ? {} : { digit: row.digit }),
  }))
}

/** The breakpoints as the host checks them: by simulator pin. */
function hostBreaks(engine: Engine): HostBreak[] {
  return [...engine.breaks].map(([key, point]) => ({
    key,
    pin: engine.bridge.pinAt(key) ?? null,
    when: point.when,
  }))
}

/**
 * Tells the host which rows to record and which breakpoints to check. The
 * simulator pins behind them change with an edit, so this follows each one.
 */
function pushMarks(engine: Engine, doc: CircuitDoc): void {
  engine.host.setRows(hostRows(engine, doc))
  engine.host.setBreaks(hostBreaks(engine))
}

const engines = new Map<string, Engine>()
/** Gives each simulator of the page a number of its own, for the worker. */
let tokens = 0
/**
 * The worker that runs the live simulation, or null while the page runs it
 * itself: in tests, without workers, or once the worker failed.
 */
let live: LiveWorker | null = null
/** The circuit whose breakpoints the chrome was last told about. */
let shownCircuit = ''
/** The push buttons each held-down key is keeping pressed. */
const heldKeys = new Map<string, string[]>()
/** Switch values a loaded project came with, for circuits not opened yet. */
let waitingInputs: Record<string, Readonly<Record<string, InputValue>>> = {}

function engineOf(id: string, radix: number): Engine {
  let engine = engines.get(id)
  if (!engine) {
    const token = ++tokens
    const sim = live ? new JournaledSimulator(live.sinkFor(token)) : new Simulator()
    const bridge = new SimBridge(sim)
    sim.setRadix(radix)
    const made: Engine = {
      bridge,
      host: undefined as unknown as HostLink,
      breaks: new Map(),
      watches: new Map(),
      meters: new Map(),
      cost: { gates: 0, depth: 0 },
      critical: undefined,
      rows: undefined,
      opened: new Set(),
      trail: new WireTrail(),
    }
    const onReport = (report: HostReport): void => hostReported(made, report)
    made.host =
      live && sim instanceof JournaledSimulator
        ? live.link(token, sim, onReport)
        : localLink(new SimHost(sim), onReport)
    engine = made
    engines.set(id, engine)
  }
  return engine
}

/** What follows a command to the host of `engine`, once it is done. */
function hostReported(engine: Engine, report: HostReport): void {
  const open = engines.get(useEditor.getState().active) === engine
  if (report.hit && open) useSim.setState({ running: false, breakHit: report.hit })
  if (report.rewound) {
    engine.trail.rewind(report.time)
    if (open) useSim.setState({ breakHit: null, pokes: useSim.getState().pokes + 1 })
  }
  if (open && (report.moved || report.rewound)) publish()
}

/** Whether the heat map counts evaluations. */
function heatOn(): boolean {
  return useSim.getState().heatShown
}

/**
 * Runs every circuit on the page from now on, as when the worker fails. Each
 * simulator of the page already holds the circuit as it last was.
 */
function runOnPage(): void {
  live = null
  const { doc } = useEditor.getState()
  for (const engine of engines.values()) {
    const sim = engine.bridge.sim
    if (sim instanceof JournaledSimulator) sim.sink = null
    const recorder = engine.host.recorder
    engine.host = localLink(new SimHost(sim, { recorder }), (report) => hostReported(engine, report))
    pushMarks(engine, doc)
  }
}

/**
 * Starts the worker of the live simulation, for the circuits opened from
 * now on. `port` stands in for a real worker in tests. Exported for them.
 */
export function startLiveWorker(port: WorkerPort): LiveWorker {
  const worker = new LiveWorker(port)
  worker.onFail = (reason) => {
    console.warn(`The live simulation runs on the page: ${reason}`)
    if (live === worker) runOnPage()
  }
  live = worker
  // Circuits already opened start again on the worker.
  if (engines.size > 0) {
    engines.clear()
    syncActive(useEditor.getState())
    publish()
  }
  return worker
}

/** Stops using the worker and runs every circuit on the page. Exported for the tests. */
export function stopLiveWorker(): void {
  runOnPage()
}

function current(): Engine {
  const state = useEditor.getState()
  return engineOf(state.active, state.settings.radix)
}

/** Notes what every net of the open drawing carries now, for the probe's trail. */
function noteTrail(engine: Engine, doc: CircuitDoc): void {
  const { bridge, trail } = engine
  const values = new Map<number, string>()
  for (const wire of Object.values(doc.wires)) {
    const key = terminalKey(wire.from)
    const net = bridge.netAt(key)
    if (net === undefined || values.has(net)) continue
    const probe = bridge.probeTerminal(key)
    if (probe) values.set(net, probe.conflict ? 'X!' : formatSignal(probe.value))
  }
  trail.note(bridge.sim.time, values)
}

/**
 * What the wire at `terminal` carried lately, oldest first, as digits
 * written out ('X!' for a conflict), with the tick each began.
 */
export function wireTrail(terminal: Terminal): readonly TrailStep[] {
  const { bridge, trail } = current()
  const net = bridge.netAt(terminalKey(terminal))
  return net === undefined ? [] : trail.recent(net)
}

/**
 * The values inside one use of a named circuit in the open circuit, as the
 * running circuit has them: `path` names the part that stands for it, and
 * the parts inside that for deeper uses (`['c7', 'c3']`).
 */
export function valuesInside(path: readonly string[]): ValueSource {
  const bridge = current().bridge
  const prefix = path.map((id) => `${id}/`).join('')
  return {
    sim: bridge.sim,
    probeTerminal: (key) => bridge.probeTerminal(prefix + key),
    mixedAt: (key) => bridge.mixedAt(prefix + key),
    simComponent: (key) => bridge.simComponent(prefix + key),
    screenOf: (key) => bridge.screenOf(prefix + key),
  }
}

/** Whether the bus row `key` of the timing diagram is opened to its digits. */
export function isBusOpened(key: string): boolean {
  return current().opened.has(key)
}

/**
 * Opens a bus row of the timing diagram to a row per digit, or closes it.
 * The digit rows start with the past the bus row has.
 */
export function toggleBusDigits(key: string): void {
  const engine = current()
  const doc = useEditor.getState().doc
  if (engine.opened.delete(key)) {
    watchesChanged(engine)
  } else {
    engine.opened.add(key)
    watchesChanged(engine)
    for (const row of scopeRows(engine, doc)) {
      if (row.digit === undefined || row.key !== digitKey(key, row.digit)) continue
      engine.host.backfill(row.key, key, row.digit)
    }
  }
  pushMarks(engine, doc)
  engine.host.record()
  publishMarks()
}

/**
 * How busy each part of the open drawing was since the heat map was turned
 * on: from 0 to 1, the busiest at 1. Parts never evaluated are left out.
 */
export function heatOfParts(): ReadonlyMap<string, number> {
  const { bridge, host } = current()
  const counts = bridge.partCounts(host.heat)
  let most = 0
  for (const count of counts.values()) most = Math.max(most, count)
  const levels = new Map<string, number>()
  if (most > 0) for (const [part, count] of counts) levels.set(part, count / most)
  return levels
}

/** Starts the count of the heat map over. */
export function clearHeat(): void {
  current().host.clearHeat()
}

/** The simulator bridge of the circuit that is open. */
export function currentBridge(): SimBridge {
  return current().bridge
}

/** Tells the app shell and the canvas that the simulator moved. */
function publish(): void {
  const engine = current()
  const { bridge, host, cost } = engine
  const sim = bridge.sim
  const { doc } = useEditor.getState()
  host.record()
  noteTrail(engine, doc)
  const shown = useSim.getState()
  const costChanged = shown.gates !== cost.gates || shown.depth !== cost.depth
  // With no longest path left, the button that marks it is gone too: so is the mark.
  const pathGone = cost.gates === 0 || cost.depth === undefined
  useSim.setState({
    time: sim.time,
    stable: sim.pendingEvents === 0,
    conflicts: sim.conflicts,
    clocks: bridge.clockPins().length,
    oscillating: host.oscillating,
    canStepBack: host.canStepBack,
    scopeRows: scopeRows(engine, doc).length,
    ...(costChanged ? cost : {}),
    ...(costChanged && pathGone ? { criticalShown: false } : {}),
    revision: shown.revision + 1,
  })
}

/**
 * Tells the chrome and the canvas that the breakpoints or the added rows of
 * the open circuit changed.
 */
function publishMarks(): void {
  const engine = current()
  const breakpoints: Record<string, BreakWhen> = {}
  for (const [key, point] of engine.breaks) breakpoints[key] = point.when
  useSim.setState({
    breakpoints,
    meters: engine.meters.size,
    scopeRows: scopeRows(engine, useEditor.getState().doc).length,
    revision: useSim.getState().revision + 1,
  })
}

/** The rows of the open circuit's timing diagram and the record behind them. */
export function currentScope(): {
  readonly signals: readonly ScopeSignal[]
  readonly recorder: Recorder
  readonly time: number
  readonly radix: number
} {
  const engine = current()
  const { bridge, host } = engine
  return {
    signals: scopeRows(engine, useEditor.getState().doc),
    recorder: host.recorder,
    time: bridge.sim.time,
    radix: bridge.sim.radix,
  }
}

/** Brings the open circuit's simulator in step with its drawing. */
function syncActive(state: EditorState): void {
  const engine = engineOf(state.active, state.settings.radix)
  const { bridge, host, breaks, watches, meters } = engine
  bridge.sync(state.doc, state.circuits)
  engine.cost = bridge.cost()
  engine.critical = undefined
  host.nudge()
  // A breakpoint or a followed wire goes when the terminal that said where it was goes.
  let dropped = false
  for (const marks of [breaks, watches, meters]) {
    for (const [key, mark] of marks) {
      if (terminalEnd(state.doc, mark.terminal)) continue
      marks.delete(key)
      dropped = true
    }
  }
  if (dropped) watchesChanged(engine)
  if (dropped || state.active !== shownCircuit) {
    shownCircuit = state.active
    publishMarks()
  }
  const waiting = waitingInputs[state.active]
  if (waiting) {
    delete waitingInputs[state.active]
    for (const [id, value] of Object.entries(waiting)) bridge.setInput(id, value)
  }
  pushMarks(engine, state.doc)
}

function startProject(state: EditorState): void {
  engines.clear()
  live?.dropAll()
  heldKeys.clear()
  shownCircuit = ''
  waitingInputs = { ...state.restoredInputs }
  useSim.setState({ breakHit: null })
}

// The live simulation runs in a worker where the browser has them; the page
// then only restores what the worker sends. Tests run it in place.
if (typeof Worker === 'function') {
  try {
    const worker = new Worker(new URL('./liveSim.worker.ts', import.meta.url), { type: 'module' })
    startLiveWorker(worker as unknown as WorkerPort)
  } catch {
    // No worker: the page runs the circuit itself.
  }
}

startProject(useEditor.getState())
syncActive(useEditor.getState())
publish()

useEditor.subscribe((state, previous) => {
  let changed = false
  if (state.epoch !== previous.epoch) {
    startProject(state)
    changed = true
  }
  if (state.settings.radix !== previous.settings.radix) {
    // A new radix starts every circuit over, the ones not on screen too.
    for (const engine of engines.values()) engine.bridge.sim.setRadix(state.settings.radix)
    waitingInputs = {}
    changed = true
  }
  if (state.circuits !== previous.circuits || state.active !== previous.active) {
    for (const [id, engine] of engines) {
      if (Object.hasOwn(state.circuits, id)) continue
      engine.host.drop()
      engines.delete(id)
    }
    changed = true
  }
  if (changed || state.doc !== previous.doc) {
    syncActive(state)
    publish()
  }
})

/** Notes that the user worked a part by hand, for the soft sounds. */
function noteWork(kind: WorkKind): void {
  useSim.setState({ worked: { count: useSim.getState().worked.count + 1, kind } })
}

/** Clicks a switch on to its next value, or back to its previous one. */
export function pokeInput(docId: string, step: number): void {
  const { bridge, host } = current()
  if (!bridge.cycleInput(docId, step)) return
  host.nudge()
  useSim.setState({ pokes: useSim.getState().pokes + 1 })
  noteWork('switch')
  publish()
}

/**
 * Puts a switch of the open circuit on a value typed by the user. Returns
 * false when the switch cannot be on that value.
 */
export function setSwitch(docId: string, value: InputValue): boolean {
  const { bridge, host } = current()
  if (!bridge.setInput(docId, value)) return false
  host.nudge()
  useSim.setState({ pokes: useSim.getState().pokes + 1 })
  noteWork('switch')
  publish()
  return true
}

/**
 * The lamps of the open circuit that are lit: its output parts of one digit
 * whose input is at the top value.
 */
export function litLamps(): ReadonlySet<string> {
  const { bridge } = current()
  const top = bridge.sim.radix - 1
  const lit = new Set<string>()
  for (const part of Object.values(useEditor.getState().doc.components)) {
    if (part.type !== 'output' || (part.params.width ?? 1) !== 1) continue
    const found = bridge.probeTerminal(terminalKey({ kind: 'pin', component: part.id, port: 'in' }))
    if (found?.value[0] === top) lit.add(part.id)
  }
  return lit
}

/** What a switch of the open circuit is on right now. */
export function switchValue(docId: string): InputValue | undefined {
  return current().bridge.inputValues()[docId]
}

/** The lines a part of the open circuit with a screen shows. */
export function screenOf(docId: string): readonly string[] | undefined {
  return current().bridge.screenOf(docId)
}

/** Types a character, by its code, into a keyboard of the open circuit. */
export function typeOnKeyboard(docId: string, code: number): boolean {
  const { bridge, host } = current()
  if (!bridge.typeOn(docId, code)) return false
  host.nudge()
  useSim.setState({ pokes: useSim.getState().pokes + 1 })
  publish()
  return true
}

/** Presses a push button or lets go of it. */
export function holdButton(docId: string, pressed: boolean): void {
  const { bridge, host } = current()
  if (!bridge.setButton(docId, pressed)) return
  host.nudge()
  noteWork(pressed ? 'press' : 'release')
  publish()
}

/**
 * Works the switches and push buttons of the open circuit that were given
 * this key: a switch steps on by one, or back with `back`, and a button goes
 * down until the key is let go. Returns false when no part has the key.
 */
export function pressKey(code: string, back: boolean): boolean {
  const { bridge, host } = current()
  const held: string[] = []
  let found = false
  for (const part of Object.values(useEditor.getState().doc.components)) {
    if (part.key !== code) continue
    if (bridge.cycleInput(part.id, back ? -1 : 1)) found = true
    else if (bridge.setButton(part.id, true)) held.push(part.id)
  }
  if (held.length > 0) heldKeys.set(code, held)
  if (!found && held.length === 0) return false
  host.nudge()
  useSim.setState({ pokes: useSim.getState().pokes + 1 })
  noteWork(found ? 'switch' : 'press')
  publish()
  return true
}

/** Lets go of the push buttons a key was holding down. */
export function releaseKey(code: string): void {
  const held = heldKeys.get(code)
  if (!held) return
  heldKeys.delete(code)
  const { bridge, host } = current()
  for (const id of held) bridge.setButton(id, false)
  host.nudge()
  noteWork('release')
  publish()
}

/** Lets go of every push button a key is holding, as when the window loses focus. */
export function releaseKeys(): void {
  for (const code of [...heldKeys.keys()]) releaseKey(code)
}

/** The parts of the open circuit that were evaluated at the current tick. */
export function evaluatedParts(): Set<string> {
  const { bridge, host } = current()
  return bridge.evaluatedParts(host.evaluated)
}

/** The parts and wires on the longest path through the open circuit. */
export function criticalMarks(): CriticalMarks {
  const engine = current()
  if (!engine.critical) {
    const { parts, nets } = engine.bridge.criticalPath()
    const wires = new Set<string>()
    for (const wire of Object.values(useEditor.getState().doc.wires)) {
      const net = engine.bridge.netAt(terminalKey(wire.from))
      if (net !== undefined && nets.has(net)) wires.add(wire.id)
    }
    engine.critical = { parts, wires }
  }
  return engine.critical
}

/** One pin on a wire, as the probe shows it. */
export interface ProbedPin extends NodePin {
  /** The label of the part, when it is a part of the open circuit. */
  readonly label?: string
  /** The name of the named circuit the pin is inside of, if it is. */
  readonly inside?: string
}

/** What the probe reads on a wire of the open circuit. */
export interface NodeInfo {
  readonly value: Digit
  /** Every digit the wire carries. More than one on a bus. */
  readonly signal: Signal
  readonly conflict: boolean
  /** True when pins of different widths are wired together here. */
  readonly mixed: boolean
  /** The name of a switch or output on the wire, or one made up from its net. */
  readonly name: string
  readonly drivers: readonly ProbedPin[]
  /** How many inputs read the wire. */
  readonly readers: number
  /**
   * The pin the probe sits on, when it sits on one. For a pin of a named
   * circuit it is the pin inside that the circuit's pin leads to.
   */
  readonly here?: ProbedPin
}

/** Reads the wire at a terminal of the open circuit. */
export function describeNode(terminal: Terminal): NodeInfo {
  const doc = useEditor.getState().doc
  const reading = current().bridge.describeTerminal(terminalKey(terminal))
  if (!reading) {
    return {
      value: Z,
      signal: [Z],
      conflict: false,
      mixed: false,
      name: t('Not connected'),
      drivers: [],
      readers: 0,
    }
  }
  const pins = reading.pins.map((pin): ProbedPin => {
    const [root, ...deeper] = pin.part.split('/')
    const part = doc.components[root]
    if (deeper.length > 0) return { ...pin, ...(part?.sub ? { inside: part.sub.name } : {}) }
    return { ...pin, ...(part?.label ? { label: part.label } : {}) }
  })
  const named = pins.find(
    (pin) => pin.label !== undefined && (pin.type === 'input' || pin.type === 'output'),
  )
  return {
    value: reading.value,
    signal: reading.signal,
    conflict: reading.conflict,
    mixed: reading.mixed,
    name: named?.label ?? (reading.net === undefined ? t('Not connected') : t('Net {number}', { number: reading.net })),
    drivers: pins.filter((pin) => pin.drives),
    readers: pins.filter((pin) => !pin.drives).length,
    ...(reading.here ? { here: pins[reading.pins.indexOf(reading.here)] } : {}),
  }
}

/** What each pin of a part of the open circuit carries, and what a memory part keeps. */
export function readPart(docId: string): PartReading | undefined {
  return current().bridge.partReading(docId)
}

/** The key among `keys` that sits on the same wire as `terminal`, if any. */
function keyOnWire(keys: Iterable<string>, doc: CircuitDoc, terminal: Terminal): string | undefined {
  const nets = terminalNets(doc)
  const key = terminalKey(terminal)
  const net = nets.get(key) ?? key
  for (const other of keys) {
    if ((nets.get(other) ?? other) === net) return other
  }
  return undefined
}

/** Whether the wire at `terminal` has a row of its own in the timing diagram. */
export function isWatched(terminal: Terminal): boolean {
  return keyOnWire(current().watches.keys(), useEditor.getState().doc, terminal) !== undefined
}

/**
 * Gives the wire at `terminal` a row of its own in the timing diagram, or
 * takes it away. Returns true when the wire is now followed.
 */
export function toggleWatch(terminal: Terminal): boolean {
  const engine = current()
  const doc = useEditor.getState().doc
  const existing = keyOnWire(engine.watches.keys(), doc, terminal)
  if (existing !== undefined) engine.watches.delete(existing)
  else engine.watches.set(terminalKey(terminal), { terminal, name: describeNode(terminal).name })
  watchesChanged(engine)
  pushMarks(engine, doc)
  engine.host.record()
  publishMarks()
  return existing === undefined
}

/**
 * The problems of the open circuit as it runs now (`problems.ts`), with
 * its parts named by `nameOf`.
 */
export function currentProblems(doc: CircuitDoc, nameOf: PartNamer): Problem[] {
  return circuitProblems(doc, readLiveValues(doc, current().bridge), nameOf)
}

/** Whether the wire at `terminal` is pinned to the meter board. */
export function isMetered(terminal: Terminal): boolean {
  return keyOnWire(current().meters.keys(), useEditor.getState().doc, terminal) !== undefined
}

/**
 * Pins the wire at `terminal` to the meter board of the open circuit, or
 * takes it off. Returns true when the wire is now on the board. Like the
 * rows of the timing diagram, the board lives only for the session.
 */
export function toggleMeter(terminal: Terminal): boolean {
  const engine = current()
  const doc = useEditor.getState().doc
  const existing = keyOnWire(engine.meters.keys(), doc, terminal)
  if (existing !== undefined) engine.meters.delete(existing)
  else engine.meters.set(terminalKey(terminal), { terminal, name: describeNode(terminal).name })
  publishMarks()
  return existing === undefined
}

/** Takes the meter with `key` off the board. */
export function unpinMeter(key: string): void {
  if (current().meters.delete(key)) publishMarks()
}

/** What one meter on the board shows. */
export interface MeterReading {
  readonly key: string
  readonly name: string
  readonly signal: Signal
  readonly conflict: boolean
  readonly format: BusFormat
}

/** What every meter of the open circuit reads now. */
export function meterReadings(): MeterReading[] {
  const engine = current()
  const doc = useEditor.getState().doc
  return [...engine.meters].map(([key, meter]) => {
    const probe = engine.bridge.probeTerminal(key)
    return {
      key,
      name: meter.name,
      signal: probe?.value ?? [Z],
      conflict: probe?.conflict ?? false,
      format: formatAt(doc, meter.terminal),
    }
  })
}

/** Takes away the timing diagram row with `key`, when it is a wire the user added. */
export function unwatchRow(key: string): void {
  const engine = current()
  if (!key.startsWith('w:') || !engine.watches.delete(key.slice(2))) return
  watchesChanged(engine)
  pushMarks(engine, useEditor.getState().doc)
  publishMarks()
}

/** What the breakpoint on the wire at `terminal` waits for, if it has one. */
export function breakpointOn(terminal: Terminal): BreakWhen | undefined {
  const engine = current()
  const key = keyOnWire(engine.breaks.keys(), useEditor.getState().doc, terminal)
  return key === undefined ? undefined : engine.breaks.get(key)?.when
}

/**
 * Puts a breakpoint on the wire at `terminal`, in place of the one it may
 * have, or takes it away when `when` is null.
 */
export function setBreakpoint(terminal: Terminal, when: BreakWhen | null): void {
  const engine = current()
  const { doc } = useEditor.getState()
  const existing = keyOnWire(engine.breaks.keys(), doc, terminal)
  if (existing !== undefined) engine.breaks.delete(existing)
  if (when !== null) engine.breaks.set(terminalKey(terminal), { terminal, when })
  pushMarks(engine, doc)
  publishMarks()
}

/** Where on the canvas each breakpoint of the open circuit is marked. */
export function breakpointMarks(doc: CircuitDoc): Point[] {
  const marks: Point[] = []
  for (const point of current().breaks.values()) {
    const end = terminalEnd(doc, point.terminal)
    if (end) marks.push(end.pos)
  }
  return marks
}

/** Advances a paused simulation by one tick. */
export function stepSimulation(): void {
  useSim.setState({ breakHit: null })
  current().host.step(heatOn())
}

/** Takes a paused simulation one tick back, if it remembers that far. */
export function stepBack(): void {
  current().host.stepBack()
}

/**
 * Advances a paused simulation until a clock next rises and that edge has
 * spread through the circuit.
 */
export function stepToClockEdge(): void {
  const { bridge, host } = current()
  useSim.setState({ breakHit: null })
  host.stepToEdge(bridge.clockPins(), heatOn())
}

/** Moves a paused simulation on by `count` ticks, or until it comes to rest or meets a breakpoint. */
export function runTicks(count: number): void {
  useSim.setState({ breakHit: null })
  current().host.stepTicks(count, heatOn())
}

/** Starts the circuit over from time 0, as if switched off and on. */
export function restartSimulation(): void {
  const { bridge, host } = current()
  bridge.sim.restart()
  useSim.setState({ breakHit: null, pokes: useSim.getState().pokes + 1 })
  host.restart()
}

/**
 * The whole project as plain data, ready to be written to a file: every
 * circuit, the settings, where each canvas was looking and what every
 * switch was on.
 */
export function projectSnapshot(): ProjectData {
  const state = useEditor.getState()
  const views: Record<string, View> = { [state.active]: state.view }
  const inputs: Record<string, Readonly<Record<string, InputValue>>> = {}
  for (const id of state.order) {
    const parked = state.parked[id]
    if (parked) views[id] = parked.view
    const engine = engines.get(id)
    inputs[id] = engine ? engine.bridge.inputValues() : (waitingInputs[id] ?? {})
  }
  return toProjectData(state, { views, inputs })
}

if (typeof requestAnimationFrame === 'function') {
  let last = performance.now()
  const frame = (now: number): void => {
    // A tab left in the background must not come back with minutes to catch up.
    const seconds = Math.min((now - last) / 1000, 0.1)
    last = now
    const { running, speed, heatShown } = useSim.getState()
    if (running) current().host.advance(seconds, speed, heatShown)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

/**
 * Shows a presentation step of the open circuit: its switches go to the
 * values the step keeps. A step past either end shows the nearest one.
 */
export function showStep(index: number): void {
  const editor = useEditor.getState()
  const steps = editor.circuits[editor.active].steps ?? []
  if (steps.length === 0) return
  const at = Math.max(0, Math.min(steps.length - 1, index))
  const { bridge, host } = current()
  for (const [id, value] of Object.entries(steps[at].inputs)) bridge.setInput(id, value)
  editor.setStepIndex(at)
  host.nudge()
  useSim.setState({ breakHit: null, pokes: useSim.getState().pokes + 1 })
  publish()
}

/** Keeps the switches as they are now as a new presentation step. */
export function addStepHere(): void {
  useEditor.getState().addStep(current().bridge.inputValues())
}

/** Puts the switches as they are now into the step on show. */
export function updateStepHere(): void {
  const editor = useEditor.getState()
  editor.setStepInputs(editor.stepIndex, current().bridge.inputValues())
}
