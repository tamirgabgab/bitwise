import {
  bendWire,
  duplicateItems,
  isAnnotation,
  isSwitchKey,
  resizeFrame,
  SUB_TYPE,
  sameTerminal,
  selectionDoc,
  terminalEnd,
  terminalKey,
  turnComponents,
  withFrameContents,
} from './document.ts'
import type { CircuitDoc, DocComponent, Terminal, WireEnd } from './document.ts'
import { mirrorPoint, rectFromPoints, rectOfPoints, rotatePoint, snapPoint } from './geometry.ts'
import type { Point, Rotation } from './geometry.ts'
import { componentBounds, docBounds, frameHandleAt, hitTest, itemsInRect, terminalOfHit } from './hitTest.ts'
import type { Hit } from './hitTest.ts'
import { isPokeable, readLiveValues } from './liveValues.ts'
import type { LiveValues } from './liveValues.ts'
import { useProbe } from './probeStore.ts'
import { WirePulses, flowDirections } from './pulses.ts'
import { defaultParamsOf, renderScene } from './render.ts'
import type { Scene } from './render.ts'
import { routeWire } from './routing.ts'
import type { RouteEnd } from './routing.ts'
import { canvasHooks, canvasMode, canvasRuntime, useCanvasPress } from './runtime.ts'
import { nodeWidth, nodeWires, pinMarks } from './netMarks.ts'
import type { PinMarks } from './netMarks.ts'
import {
  breakpointMarks,
  criticalMarks,
  currentBridge,
  evaluatedParts,
  heatOfParts,
  holdButton,
  pokeInput,
  typeOnKeyboard,
  pressKey,
  releaseKey,
  releaseKeys,
  setSwitch,
  showStep,
  switchValue,
  toggleWatch,
} from './session.ts'
import { linksBetweenParts, linksFromPin, pinNear, useTapConnect, wireBetween } from './tapConnect.ts'
import { useFindMarks } from './find.ts'
import type { Link } from './tapConnect.ts'
import { useSim } from './simStore.ts'
import { useEditor } from './store.ts'
import type { EditorState, Placing, ProjectSettings } from './store.ts'
import { subRefOf } from './subcircuit.ts'
import { circuitPng, circuitSvg } from './svgExport.ts'
import { FRAME_SIZE, FRAME_TYPE, TEXT_TYPE, symbolOf } from './symbols.ts'
import { readCanvasTheme } from './theme.ts'
import type { CanvasTheme } from './theme.ts'
import type { GateStyle } from './symbols.ts'
import { makeValueStyle } from './valueStyle.ts'
import type { ValueStyle } from './valueStyle.ts'
import {
  UNIT,
  edgeScroll,
  fitView,
  keepInSight,
  pinchView,
  screenToWorld,
  wheelZoomFactor,
  worldToScreen,
} from './view.ts'
import { glideToFit, moveView } from './viewMotion.ts'
import { bendPoints, wirePath } from './wireLayout.ts'
import { wireHandles } from './wireShape.ts'
import { influenceCone } from './cone.ts'
import type { ConeMarks } from './cone.ts'
import { WheelSteps, digitOfKey, typedBusValue } from './digitKeys.ts'
import { alignGuides } from './guides.ts'
import { placementParams } from './placement.ts'
import { moveAndSplice, spliceTarget } from './splice.ts'
import { touchingPins } from './pinTouch.ts'
import { openInputs } from './problems.ts'
import type { Guide } from './guides.ts'

/** How far the pointer must travel, in pixels, before a press is a drag. */
const DRAG_THRESHOLD = 4
/** The same for a finger, which is never as still as a mouse. */
const TOUCH_SLOP = 10
/** How long a finger rests, in milliseconds, before it means what a right click does. */
const LONG_PRESS = 500

/** How long the mouse rests on a use of a named circuit before its picture shows, in ms. */
const PEEK_DELAY = 500
/** How far from a pin a press may end and still be a tap on it, which arms a connection, in grid units. */
const TAP_REACH = 0.8
/** How far a finger finds a pin, in screen pixels. */
const FINGER_REACH = 18

/** At this many ticks a second or fewer, the eye can follow a change spreading. */
const SLOW_SPEED = 5

const NO_PARTS: ReadonlySet<string> = new Set()

type Mode =
  | { readonly kind: 'idle' }
  | { readonly kind: 'pan'; lastX: number; lastY: number }
  /** The button is down but the pointer has not moved enough to mean a drag. */
  | {
      readonly kind: 'press'
      readonly hit: Hit | null
      readonly startX: number
      readonly startY: number
      readonly world: Point
      readonly shift: boolean
      /** Alt was down: dragging the selection leaves a copy behind. */
      readonly alt: boolean
      /** The press landed on the face of a switch: a click changes its value. */
      readonly poke: boolean
      /** A finger: dragged over empty canvas it moves the view, where a mouse selects. */
      readonly touch: boolean
    }
  /** Two fingers move and zoom the view. */
  | { readonly kind: 'pinch' }
  /** A push button is being held down. */
  | { readonly kind: 'hold'; readonly id: string }
  | {
      readonly kind: 'move'
      readonly start: Point
      /** The drag carries a copy and leaves the selection where it was. */
      readonly copy: boolean
      dx: number
      dy: number
      /** Quarter turns R gave the parts during the drag. */
      turns: number
    }
  /**
   * A straight stretch of a selected wire being dragged sideways. Junctions
   * go in at its two ends, `at`, and move with it.
   */
  | {
      readonly kind: 'bend'
      readonly wire: string
      readonly at: readonly Point[]
      /** The stretch runs left to right, so it moves only up and down. */
      readonly level: boolean
      readonly start: Point
      dx: number
      dy: number
    }
  | { readonly kind: 'marquee'; readonly start: Point; current: Point; readonly additive: boolean }
  /** The lower right corner of a frame being dragged to resize it. */
  | {
      readonly kind: 'resize'
      readonly id: string
      readonly start: Point
      readonly size: Point
      dx: number
      dy: number
    }
  | {
      readonly kind: 'wire'
      readonly from: WireEnd
      readonly fromEnd: RouteEnd
      current: Point
      target: Hit | null
      /** An end of a selected wire, carried to another place; `from` is its other end. */
      readonly rewire?: { readonly wire: string; readonly end: 'from' | 'to' }
    }

/** The drags that move the view when they come near the edge of the canvas. */
const EDGE_DRAGS: ReadonlySet<Mode['kind']> = new Set(['move', 'bend', 'marquee', 'resize', 'wire'])

/** True for a key press that belongs to a text field or to a window over the app. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.closest('dialog')) return true
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/**
 * Drives one canvas element: turns pointer and keyboard input into edits of
 * the document, and repaints whenever something visible changes.
 */
export class CanvasController {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly cleanups: (() => void)[] = []
  private mode: Mode = { kind: 'idle' }
  private hover: Hit | null = null
  /**
   * Where the pointer last was in the window, in window pixels. It is
   * followed over the whole window, so that the cards and maps drawn over
   * the canvas do not hide it.
   */
  private pointerAt: { x: number; y: number } | null = null
  /** The pointer rests on the face of a switch or button. */
  private hoverPoke = false
  /** The pointer rests on the corner that resizes a selected frame. */
  private hoverHandle = false
  /** The wires of the node under the pointer, kept for the drawing they were found in. */
  private lit: { doc: CircuitDoc; key: string; wires: ReadonlySet<string> } | null = null
  /** The pins a wire being drawn fits and does not, kept for the drawing and the wire's start. */
  private fits: { doc: CircuitDoc; key: string; marks: PinMarks | undefined } | null = null
  /** The document as it would look if the drag in progress ended now. */
  private previewDoc: CircuitDoc | null = null
  /** Where the parts being dragged line up with the others. */
  private guides: readonly Guide[] = []
  /** Where a pin of the parts being carried lands on a pin it will join. */
  private joins: readonly Point[] = []
  /** The part carried in from the palette, as last drawn, and what it was worked out for. */
  private ghost: { placing: Placing; doc: CircuitDoc; scene: Scene['ghost'] } | null = null
  /** The cone of influence last worked out, and what it was worked out for. */
  private cone: { doc: CircuitDoc; selection: ReadonlySet<string>; marks: ConeMarks | undefined } | null =
    null
  private theme: CanvasTheme
  private style: ValueStyle | null = null
  private styleSettings: ProjectSettings | null = null
  private width = 0
  private height = 0
  private pixelRatio = 1
  private frame = 0
  private spaceDown = false
  /** The frame that moves the view while a drag rests near the canvas's edge, and the last pointer of that drag. */
  private edgeFrame = 0
  private edgePointer: { clientX: number; clientY: number; pointerId: number; pointerType: string } | null = null
  private centered = false
  /** Where the canvas's left edge was on the screen when its size was last taken. */
  private left = 0
  private readonly pulses = new WirePulses()
  private readonly wheelSteps = new WheelSteps()
  /** Where each finger on the canvas is, in pixels from its corner, in the order they came down. */
  private readonly touches = new Map<number, Point>()
  /** The timer of a finger that may be resting for a long press, or 0. */
  private longPress = 0
  /** Counts down to the picture of the named circuit the mouse rests on. */
  private peekTimer = 0
  /** The part whose circuit's picture is shown. */
  private peeking: string | null = null
  /** Set when the user asked the system for less motion: no waves then. */
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)')

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot draw on a canvas')
    this.canvas = canvas
    this.ctx = ctx
    this.theme = readCanvasTheme(canvas)

    this.listen(canvas, 'pointerdown', this.onPointerDown)
    this.listen(canvas, 'pointermove', this.onPointerMove)
    this.listen(canvas, 'pointerup', this.onPointerUp)
    this.listen(canvas, 'pointercancel', this.onPointerCancel)
    this.listen(canvas, 'pointerleave', this.onPointerLeave)
    this.listen(canvas, 'wheel', this.onWheel, { passive: false })
    this.listen(canvas, 'contextmenu', this.onContextMenu)
    this.listen(canvas, 'dblclick', this.onDoubleClick)
    this.listen(window, 'pointermove', (event: PointerEvent) => {
      this.pointerAt = { x: event.clientX, y: event.clientY }
    })
    // A finger lifted where the canvas does not hear it, as when it lost the capture, is gone all the same.
    for (const type of ['pointerup', 'pointercancel'] as const) {
      this.listen(window, type, (event: PointerEvent) => {
        if (event.target !== this.canvas && this.touches.delete(event.pointerId) && this.touches.size === 0) {
          this.endLongPress()
          if (this.mode.kind === 'pinch') this.finish()
        }
      })
    }
    this.listen(document.documentElement, 'pointerleave', () => {
      this.pointerAt = null
    })
    this.listen(window, 'keydown', this.onKeyDown)
    this.listen(window, 'paste', this.onPaste)
    this.listen(window, 'keyup', this.onKeyUp)
    this.listen(window, 'blur', releaseKeys)

    const observer = new ResizeObserver(() => this.resize())
    observer.observe(canvas)
    this.cleanups.push(() => observer.disconnect())

    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')
    this.listen(darkQuery, 'change', () => this.refreshTheme())
    // Values are drawn in a face that may still be loading on the first frame.
    this.listen(document.fonts, 'loadingdone', () => this.requestDraw())

    this.cleanups.push(
      useEditor.subscribe((state, previous) => {
        if (
          state.theme !== previous.theme ||
          state.canvasLook !== previous.canvasLook ||
          state.valueColors !== previous.valueColors
        ) {
          this.refreshTheme()
        }
        if (state.gateStyle !== previous.gateStyle) this.requestDraw()
        if (state.active !== previous.active || state.epoch !== previous.epoch) {
          // Another drawing is on screen: whatever was being dragged is gone.
          this.mode = { kind: 'idle' }
          this.previewDoc = null
          this.pulses.reset()
          this.hover = null
          this.hoverPoke = false
          this.probe(null)
          this.setCursor()
          this.frameCircuit()
          useTapConnect.getState().cancel()
        }
        this.requestDraw()
      }),
      // A pin chosen by a tap is ringed until the second tap.
      useTapConnect.subscribe(() => this.requestDraw()),
      // The parts the search found are ringed while it is open.
      useFindMarks.subscribe(() => this.requestDraw()),
      // The simulator moved: wires and lamps may show new values.
      useSim.subscribe((state, previous) => {
        if (
          state.revision !== previous.revision ||
          state.running !== previous.running ||
          state.speed !== previous.speed ||
          state.criticalShown !== previous.criticalShown ||
          state.coneShown !== previous.coneShown ||
          state.heatShown !== previous.heatShown
        ) {
          this.requestDraw()
        }
      }),
    )

    canvasRuntime.current = {
      clientToGrid: (clientX, clientY) => {
        const rect = this.canvas.getBoundingClientRect()
        const x = clientX - rect.left
        const y = clientY - rect.top
        if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null
        return snapPoint(screenToWorld(useEditor.getState().view, x, y))
      },
      pointerGrid: () => {
        const at = this.pointerAt
        return at ? (canvasRuntime.current?.clientToGrid(at.x, at.y) ?? null) : null
      },
      gridCenter: () =>
        snapPoint(screenToWorld(useEditor.getState().view, this.width / 2, this.height / 2)),
      screenCenter: () => ({ x: this.width / 2, y: this.height / 2 }),
      zoomToSelection: () => this.zoomToSelection(),
      size: () => ({ width: this.width, height: this.height }),
      svg: () => this.picture(circuitSvg),
      png: (selection = false) => this.picture(circuitPng, selection),
    }
    this.cleanups.push(() => {
      canvasRuntime.current = null
      this.probe(null)
    })

    this.resize()
  }

  dispose(): void {
    this.endPeek()
    this.endLongPress()
    this.stopEdgeScroll()
    cancelAnimationFrame(this.frame)
    for (const cleanup of this.cleanups) cleanup()
  }

  private listen<T extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: T) => void,
    options?: AddEventListenerOptions,
  ): void {
    const listener = handler as (event: Event) => void
    target.addEventListener(type, listener, options)
    this.cleanups.push(() => target.removeEventListener(type, listener, options))
  }

  // ---- Painting ----

  private refreshTheme(): void {
    this.theme = readCanvasTheme(this.canvas)
    this.style = null
    this.requestDraw()
  }

  /** The way values look now, rebuilt only when the settings or theme change. */
  private valueStyle(settings: ProjectSettings): ValueStyle {
    if (!this.style || this.styleSettings !== settings) {
      this.style = makeValueStyle(settings, this.theme, useEditor.getState().valueColors)
      this.styleSettings = settings
    }
    return this.style
  }

  /** Brings a circuit that is on screen for the first time into view. */
  private frameCircuit(): void {
    if (this.width > 0 && this.height > 0) useEditor.getState().frame(this.width, this.height)
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    if (this.centered && rect.width > 0 && rect.height > 0) {
      // A panel opened beside or below the canvas: keep the drawing in sight.
      // In a right-to-left page the inspector opens on the left, and moves the canvas's edge.
      const { view, doc, setView } = useEditor.getState()
      const bounds = docBounds(doc)
      const before = { width: this.width, height: this.height }
      const moved = rect.left - this.left
      const kept = bounds
        ? keepInSight(view, bounds, before, rect, moved)
        : moved === 0
          ? view
          : { ...view, panX: view.panX - moved }
      if (kept !== view) setView(kept)
    }
    this.left = rect.left
    this.width = rect.width
    this.height = rect.height
    this.pixelRatio = window.devicePixelRatio || 1
    this.canvas.width = Math.max(1, Math.round(rect.width * this.pixelRatio))
    this.canvas.height = Math.max(1, Math.round(rect.height * this.pixelRatio))
    if (!this.centered && rect.width > 0 && rect.height > 0) {
      // Start with the grid origin in the middle of the canvas.
      this.centered = true
      const { view, setView } = useEditor.getState()
      if (view.panX === 0 && view.panY === 0) {
        setView({ ...view, panX: Math.round(rect.width / 2), panY: Math.round(rect.height / 2) })
      }
      this.frameCircuit()
    }
    this.draw()
  }

  private requestDraw(): void {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => this.draw())
  }

  private draw(): void {
    const state = useEditor.getState()
    const mode = this.mode
    const doc = this.previewDoc ?? state.doc

    let highlight: Point | null = null
    let wirePreview: Point[] | null = null
    if (mode.kind === 'wire') {
      const targetEnd = mode.target ? this.endOfHit(doc, mode.target) : undefined
      wirePreview = routeWire(mode.fromEnd, targetEnd ?? { pos: snapPoint(mode.current) })
      highlight = targetEnd?.pos ?? null
    } else if (mode.kind === 'idle' && this.hover && this.hover.kind !== 'component') {
      highlight = this.hover.pos
    }
    const hoverWires = mode.kind === 'idle' ? this.hoverWiresOf(doc) : undefined
    const pins = mode.kind === 'wire' ? this.pinMarksOf(doc, mode.from) : undefined
    // The pin a tap chose, waiting for the second tap.
    const armed = useTapConnect.getState().armed
    if (armed?.kind === 'pin' && mode.kind === 'idle') highlight = terminalEnd(doc, armed.terminal)?.pos ?? highlight

    const live = readLiveValues(doc, currentBridge())
    renderScene(this.ctx, this.width, this.height, this.pixelRatio, this.theme, {
      doc,
      selection: state.selection,
      view: state.view,
      highlight,
      hoverWires,
      pins,
      handles: mode.kind === 'idle' ? this.handlesOf(doc, state.selection) : undefined,
      ends:
        mode.kind === 'idle' && !canvasMode.readOnly
          ? this.endsOf(doc, state.selection).map((end) => end.pos)
          : undefined,
      wirePreview,
      marquee: mode.kind === 'marquee' ? rectFromPoints(mode.start, mode.current) : null,
      ghost: this.ghostOf(state),
      live,
      style: this.valueStyle(state.settings),
      pulse: this.pulseOf(doc, live),
      active: this.followsChanges() ? evaluatedParts() : NO_PARTS,
      critical: useSim.getState().criticalShown ? criticalMarks() : undefined,
      marks: breakpointMarks(doc),
      guides: mode.kind === 'move' ? this.guides : undefined,
      joins: mode.kind === 'move' && !mode.copy ? this.joins : undefined,
      cone: useSim.getState().coneShown ? this.coneOf(doc, state.selection) : undefined,
      heat: useSim.getState().heatShown ? heatOfParts() : undefined,
      found: this.foundIn(state.active),
      wireValues: state.wireValues,
      openPins: canvasMode.readOnly ? undefined : openInputs(doc),
      hoverPart: mode.kind === 'idle' && !canvasMode.readOnly ? this.hoverPartOf(doc) : undefined,
      gates: state.gateStyle,
    })
  }

  /** Draws where the parts of a move drag would land, turned as R turned them. */
  private previewMove(mode: Extract<Mode, { kind: 'move' }>): void {
    const state = useEditor.getState()
    const { dx, dy } = mode
    if (!mode.copy) {
      const turned = turnComponents(state.doc, state.selection, mode.turns)
      this.previewDoc = moveAndSplice(turned, state.selection, dx, dy)
      // What lies inside a frame moves with it and lines up with nothing of its own.
      const carried = withFrameContents(turned, state.selection)
      this.guides = alignGuides(this.previewDoc, carried)
      // Pins that would join once the parts are let go.
      this.joins = touchingPins(this.previewDoc, carried).map((touch) => touch.at)
    } else if (dx === 0 && dy === 0) {
      this.previewDoc = null
      this.guides = []
      this.joins = []
    } else {
      const copy = duplicateItems(state.doc, state.selection, { x: dx, y: dy })
      this.previewDoc = copy.doc
      this.guides = alignGuides(copy.doc, new Set(copy.ids))
    }
    this.requestDraw()
  }

  /** The part under the mouse, outlined so it is clear what a click takes: not a frame, which has its own edge. */
  private hoverPartOf(doc: CircuitDoc): string | undefined {
    if (this.hover?.kind !== 'component') return undefined
    const part = doc.components[this.hover.id]
    return part && part.type !== FRAME_TYPE ? part.id : undefined
  }

  /** The parts the open search found in this circuit, if it found any here. */
  private foundIn(circuit: string): ReadonlySet<string> | undefined {
    const marks = useFindMarks.getState()
    return marks.circuit === circuit && marks.parts.size > 0 ? marks.parts : undefined
  }

  /**
   * The wires of the electrical node under the pointer, lit so the user sees
   * at once what a pin, a junction or a wire is joined to. Nothing on a part
   * or on empty canvas, and nothing for a finger, which does not hover.
   */
  private hoverWiresOf(doc: CircuitDoc): ReadonlySet<string> | undefined {
    const terminal = this.hover?.kind === 'component' ? undefined : terminalOfHit(doc, this.hover)
    if (!terminal) return undefined
    const key = terminalKey(terminal)
    if (this.lit?.doc !== doc || this.lit.key !== key) this.lit = { doc, key, wires: nodeWires(doc, terminal) }
    return this.lit.wires.size > 0 ? this.lit.wires : undefined
  }

  /**
   * While a wire is drawn from `from`: the pins it fits, of its width, and
   * those of another width, which it could join only as a mixed wire.
   */
  private pinMarksOf(doc: CircuitDoc, from: WireEnd): PinMarks | undefined {
    const terminal: Terminal | undefined =
      from.kind === 'terminal' ? from.terminal : doc.wires[from.wire]?.from
    if (!terminal) return undefined
    const key = terminalKey(terminal)
    if (this.fits?.doc !== doc || this.fits.key !== key) {
      const width = nodeWidth(doc, terminal)
      const except = from.kind === 'terminal' ? key : undefined
      this.fits = { doc, key, marks: width === undefined ? undefined : pinMarks(doc, width, except) }
    }
    return this.fits.marks
  }

  /** The cone of influence of the selection in `doc`, worked out again only when either changed. */
  private coneOf(doc: CircuitDoc, selection: ReadonlySet<string>): ConeMarks | undefined {
    if (this.cone?.doc !== doc || this.cone.selection !== selection) {
      this.cone = { doc, selection, marks: influenceCone(doc, selection) }
    }
    return this.cone.marks
  }

  /**
   * A picture of the open circuit. It is drawn in the plain look of the
   * page, whatever look the canvas has: a blueprint or a scope screen is
   * for working, not for print.
   */
  private picture<T>(
    draw: (doc: CircuitDoc, theme: CanvasTheme, style: ValueStyle, live: LiveValues, gates: GateStyle) => T,
    selection = false,
  ): T {
    const state = useEditor.getState()
    const theme = readCanvasTheme(document.documentElement)
    const doc = selection && state.selection.size > 0 ? selectionDoc(state.doc, state.selection) : state.doc
    return draw(
      doc,
      theme,
      makeValueStyle(state.settings, theme),
      readLiveValues(doc, currentBridge()),
      state.gateStyle,
    )
  }

  /**
   * Notes which wires changed since the last frame, and gives the waves that
   * are running over them. While one runs, the canvas keeps redrawing.
   */
  private pulseOf(doc: CircuitDoc, live: LiveValues): Scene['pulse'] {
    if (this.calm.matches) return undefined
    const now = performance.now()
    const values = new Map<string, string>()
    for (const wire of Object.values(doc.wires)) {
      const value = live.at(wire.from)
      values.set(wire.id, `${value.signal.join(',')}|${value.conflict}`)
    }
    this.pulses.observe(values, now)
    if (!this.pulses.active(now)) return undefined
    this.requestDraw()
    const directions = flowDirections(doc)
    return (id) => {
      const progress = this.pulses.progress(id, now)
      return progress === undefined ? undefined : { progress, direction: directions.get(id) ?? 0 }
    }
  }

  /**
   * True when time moves slowly enough to watch a change go from part to
   * part: stepping through a paused circuit, or running at a crawl.
   */
  private followsChanges(): boolean {
    const { running, speed } = useSim.getState()
    return !running || (speed !== 'max' && speed <= SLOW_SPEED)
  }

  /** Shows the probe on the wire under the pointer, or puts it away. */
  /** The mouse came to rest on something: on a use of a named circuit, its picture shows a moment later. */
  private restOn(hover: Hit | null, event: PointerEvent): void {
    this.endPeek()
    if (event.pointerType !== 'mouse' || hover?.kind !== 'component') return
    const part = useEditor.getState().doc.components[hover.id]
    if (part?.type !== SUB_TYPE || !part.sub) return
    const id = part.id
    this.peekTimer = window.setTimeout(() => {
      this.peekTimer = 0
      const doc = useEditor.getState().doc
      const still = doc.components[id]
      if (this.mode.kind !== 'idle' || this.hover?.kind !== 'component' || this.hover.id !== id || !still?.sub) return
      const bounds = componentBounds(doc, id)
      if (!bounds) return
      const view = useEditor.getState().view
      const rect = this.canvas.getBoundingClientRect()
      const a = worldToScreen(view, { x: bounds.x0, y: bounds.y0 })
      const b = worldToScreen(view, { x: bounds.x1, y: bounds.y1 })
      this.peeking = id
      canvasHooks.peek?.({
        part: id,
        circuit: still.sub.circuit,
        box: { left: rect.left + a.x, top: rect.top + a.y, right: rect.left + b.x, bottom: rect.top + b.y },
      })
    }, PEEK_DELAY)
  }

  /** Puts the picture of a named circuit away, or stops it from coming. */
  private endPeek(): void {
    clearTimeout(this.peekTimer)
    this.peekTimer = 0
    if (this.peeking === null) return
    this.peeking = null
    canvasHooks.peek?.(null)
  }

  private probe(hover: Hit | null, event?: MouseEvent): void {
    const terminal = terminalOfHit(useEditor.getState().doc, hover)
    if (!terminal || !event) {
      if (useProbe.getState().at !== null) useProbe.setState({ at: null })
      return
    }
    const rect = this.canvas.getBoundingClientRect()
    useProbe.setState({
      at: { x: event.clientX - rect.left, y: event.clientY - rect.top, terminal },
    })
  }

  // ---- Helpers ----

  /** The part being carried in from the palette, if it is over the canvas. */
  private ghostOf(state: EditorState): Scene['ghost'] {
    const placing = state.placing
    if (!placing?.pos) return null
    if (this.ghost?.placing === placing && this.ghost.doc === state.doc) return this.ghost.scene
    const circuit = placing.circuit === undefined ? undefined : state.circuits[placing.circuit]
    const sub = circuit ? subRefOf(circuit) : undefined
    // The wire it would go into if it were dropped here.
    const part: DocComponent = {
      id: '',
      type: placing.type,
      params: { ...defaultParamsOf(placing.type), ...placementParams(placing.type, state.settings.radix) },
      delay: 1,
      pos: placing.pos,
      rotation: placing.rotation ?? 0,
      ...(sub ? { sub } : {}),
    }
    const scene = {
      type: placing.type,
      pos: placing.pos,
      rotation: placing.rotation,
      sub,
      onto: spliceTarget(state.doc, part)?.wire,
    }
    this.ghost = { placing, doc: state.doc, scene }
    return scene
  }

  private toWorld(event: MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect()
    return screenToWorld(
      useEditor.getState().view,
      event.clientX - rect.left,
      event.clientY - rect.top,
    )
  }

  /**
   * The switch or push button whose face is under `world`, if any. The face
   * answers clicks; the housing around it is for selecting and dragging.
   */
  private pokeTarget(doc: CircuitDoc, hit: Hit | null, world: Point): string | null {
    if (hit?.kind !== 'component') return null
    const component = doc.components[hit.id]
    if (!component || !isPokeable(component.type)) return null
    const face = symbolOf(component).face
    if (!face) return null
    const local = mirrorPoint(
      rotatePoint({ x: world.x - component.pos.x, y: world.y - component.pos.y }, ((4 - component.rotation) % 4) as Rotation),
      component.flip,
    )
    const reach = face.reach + 0.08
    const inside =
      Math.abs(local.x - face.pos.x) <= reach && Math.abs(local.y - face.pos.y) <= reach
    return inside ? hit.id : null
  }

  /** The switch at `world`, anywhere on its symbol, if there is one. */
  private switchAt(world: Point): string | null {
    const doc = useEditor.getState().doc
    const hit = hitTest(doc, world)
    return hit?.kind === 'component' && doc.components[hit.id]?.type === 'input' ? hit.id : null
  }

  /**
   * Puts the switch under the pointer on the digit a key types. A bus
   * switch takes the digit in at the bottom, as on a calculator. Returns
   * false when the pointer is on no switch or the key types no digit.
   */
  private typeOnSwitch(code: string): boolean {
    if (this.mode.kind !== 'idle' || this.hover?.kind !== 'component') return false
    const state = useEditor.getState()
    const part = state.doc.components[this.hover.id]
    if (part?.type !== 'input') return false
    const digit = digitOfKey(code, state.settings.radix)
    if (digit === undefined) return false
    const width = part.params.width ?? 1
    if (width === 1) return setSwitch(part.id, digit)
    const current = switchValue(part.id)
    return setSwitch(part.id, typedBusValue(typeof current === 'string' ? current : undefined, digit, width))
  }

  private endOfHit(doc: CircuitDoc, hit: Hit): RouteEnd | undefined {
    if (hit.kind === 'pin') return terminalEnd(doc, hit.terminal)
    if (hit.kind === 'junction' || hit.kind === 'wire') return { pos: hit.pos }
    return undefined
  }

  /** Fits the view to what is selected, or to the whole circuit when nothing is. */
  private zoomToSelection(): void {
    const { doc, selection } = useEditor.getState()
    const boxes = [...selection].flatMap((id) => {
      if (doc.components[id]) return [componentBounds(doc, id)!]
      const junction = doc.junctions[id]
      if (junction) return [{ x0: junction.pos.x, y0: junction.pos.y, x1: junction.pos.x, y1: junction.pos.y }]
      const wire = doc.wires[id]
      const path = wire && wirePath(doc, wire)
      return path ? [rectOfPoints(path)] : []
    })
    if (boxes.length === 0) {
      glideToFit(this.width, this.height)
      return
    }
    const box = {
      x0: Math.min(...boxes.map((each) => each.x0)),
      y0: Math.min(...boxes.map((each) => each.y0)),
      x1: Math.max(...boxes.map((each) => each.x1)),
      y1: Math.max(...boxes.map((each) => each.y1)),
    }
    // Room around it, so one small part does not fill the screen.
    const target = fitView({ x0: box.x0 - 3, y0: box.y0 - 3, x1: box.x1 + 3, y1: box.y1 + 3 }, this.width, this.height)
    moveView(target, this.width, this.height)
  }

  /** Sends a key to the one selected keyboard, if one is selected. True when it took the key. */
  private typeOnSelectedKeyboard(event: KeyboardEvent): boolean {
    const { selection, doc } = useEditor.getState()
    if (selection.size !== 1 || event.ctrlKey || event.metaKey || event.altKey) return false
    const [id] = selection
    if (doc.components[id]?.type !== 'keyboard') return false
    const code =
      event.key === 'Enter' ? 10 : event.key === 'Backspace' ? 8 : event.key.length === 1 ? event.key.charCodeAt(0) : undefined
    if (code === undefined || code > 126) return false
    event.preventDefault()
    typeOnKeyboard(id, code)
    return true
  }

  /** How much further a finger reaches than a mouse, in grid units at the present zoom. */
  private fingerSlack(): number {
    return Math.max(0, FINGER_REACH / (UNIT * useEditor.getState().view.zoom) - 0.55)
  }

  /** The handles of the one selected wire, where it can be dragged by (`wireShape.ts`). */
  private handlesOf(doc: CircuitDoc, selection: ReadonlySet<string>): Point[] {
    if (selection.size !== 1) return []
    const [id] = selection
    const wire = doc.wires[id]
    const path = wire && wirePath(doc, wire)
    return path ? wireHandles(path).map((handle) => handle.pos) : []
  }

  /** The two ends of the one selected wire, where it can be picked up and carried to another place. */
  private endsOf(doc: CircuitDoc, selection: ReadonlySet<string>): { end: 'from' | 'to'; pos: Point }[] {
    if (selection.size !== 1) return []
    const [id] = selection
    const wire = doc.wires[id]
    if (!wire) return []
    const ends: { end: 'from' | 'to'; pos: Point }[] = []
    for (const end of ['from', 'to'] as const) {
      const at = terminalEnd(doc, wire[end])
      if (at) ends.push({ end, pos: at.pos })
    }
    return ends
  }

  /** An end of the selected wire under the pointer. */
  private endAt(
    doc: CircuitDoc,
    selection: ReadonlySet<string>,
    world: Point,
    touch: boolean,
  ): { wire: string; end: 'from' | 'to' } | undefined {
    if (canvasMode.readOnly) return undefined
    const reach = touch ? FINGER_REACH / (UNIT * useEditor.getState().view.zoom) : 0.45
    const near = this.endsOf(doc, selection).find(
      (end) => Math.hypot(end.pos.x - world.x, end.pos.y - world.y) <= reach,
    )
    if (!near) return undefined
    const [wire] = selection
    return { wire, end: near.end }
  }

  /** A handle of the selected wire under the pointer, as a press on the wire there. */
  private handleAt(doc: CircuitDoc, selection: ReadonlySet<string>, world: Point, touch: boolean): Hit | undefined {
    const reach = touch ? FINGER_REACH / (UNIT * useEditor.getState().view.zoom) : 0.5
    const handle = this.handlesOf(doc, selection).find((pos) => Math.hypot(pos.x - world.x, pos.y - world.y) <= reach)
    if (!handle) return undefined
    const [id] = selection
    return { kind: 'wire', id, pos: handle }
  }

  /** A pin a finger is on, found a little way off, since a finger covers far more than a pin. */
  private fingerPin(doc: CircuitDoc, world: Point): Hit | undefined {
    const near = pinNear(doc, world, FINGER_REACH / (UNIT * useEditor.getState().view.zoom))
    return near ? { kind: 'pin', terminal: near.terminal, pos: near.pos } : undefined
  }

  /**
   * The second tap of a connection made by taps (`tapConnect.ts`). True when
   * it took the press; a press anywhere else lets the first tap go.
   */
  private connectByTap(doc: CircuitDoc, world: Point, touch: boolean): boolean {
    const tap = useTapConnect.getState()
    const armed = tap.armed
    if (!armed) {
      if (tap.choices || tap.nothing) tap.cancel()
      return false
    }
    const state = useEditor.getState()
    const hit = (touch ? this.fingerPin(doc, world) : undefined) ?? hitTest(doc, world, touch ? this.fingerSlack() : 0)
    const done = (): boolean => {
      this.mode = { kind: 'idle' }
      this.requestDraw()
      return true
    }
    if (hit?.kind === 'pin' && hit.terminal.kind === 'pin') {
      if (armed.kind === 'pin') {
        tap.cancel()
        if (sameTerminal(armed.terminal, hit.terminal)) return done()
        // Two pins a wire joins already: tapping them again takes it away.
        const joined = wireBetween(doc, armed.terminal, hit.terminal)
        if (joined) state.disconnect(joined)
        else state.connect({ kind: 'terminal', terminal: armed.terminal }, { kind: 'terminal', terminal: hit.terminal })
        return done()
      }
      this.settleLinks(linksFromPin(doc, hit.terminal, armed.id))
      return done()
    }
    if (hit?.kind === 'component' && !isAnnotation(doc.components[hit.id]?.type ?? '')) {
      if (armed.kind === 'part' && armed.id === hit.id) {
        tap.cancel()
        return done()
      }
      this.settleLinks(
        armed.kind === 'pin' ? linksFromPin(doc, armed.terminal, hit.id) : linksBetweenParts(doc, armed.id, hit.id),
      )
      return done()
    }
    if (armed.kind === 'pin' && (hit?.kind === 'wire' || hit?.kind === 'junction')) {
      const to = this.wireEndOfHit(hit)
      tap.cancel()
      if (to) state.connect({ kind: 'terminal', terminal: armed.terminal }, to)
      return done()
    }
    tap.cancel()
    this.requestDraw()
    return false
  }

  /** Makes the one way to connect, or asks which when there are several. */
  private settleLinks(links: readonly Link[]): void {
    const tap = useTapConnect.getState()
    if (links.length === 0) tap.failed()
    else if (links.length === 1) {
      tap.cancel()
      useEditor.getState().connect({ kind: 'terminal', terminal: links[0].from }, { kind: 'terminal', terminal: links[0].to })
    } else tap.offer(links)
  }

  private wireEndOfHit(hit: Hit): WireEnd | undefined {
    if (hit.kind === 'pin') return { kind: 'terminal', terminal: hit.terminal }
    if (hit.kind === 'junction') {
      return { kind: 'terminal', terminal: { kind: 'junction', junction: hit.id } }
    }
    if (hit.kind === 'wire') return { kind: 'wire', wire: hit.id, pos: hit.pos }
    return undefined
  }

  /** What a wire being drawn from `from` could attach to at `world`. */
  private wireTarget(from: WireEnd, world: Point, carried?: string): Hit | null {
    const hit = hitTest(useEditor.getState().doc, world)
    if (!hit || hit.kind === 'component') return null
    // The wire whose end is carried is not a place for it to go.
    if (hit.kind === 'wire' && hit.id === carried) return null
    const end = this.wireEndOfHit(hit)
    if (!end) return null
    if (from.kind === 'wire' && end.kind === 'wire' && from.wire === end.wire) return null
    if (
      from.kind === 'terminal' &&
      end.kind === 'terminal' &&
      sameTerminal(from.terminal, end.terminal)
    ) {
      return null
    }
    return hit
  }

  private setCursor(): void {
    let cursor = 'default'
    if (this.mode.kind === 'pan') cursor = 'grabbing'
    else if (this.spaceDown) cursor = 'grab'
    else if (this.mode.kind === 'wire') cursor = 'crosshair'
    else if (this.mode.kind === 'move') cursor = this.mode.copy ? 'copy' : 'move'
    else if (this.mode.kind === 'bend') cursor = 'move'
    else if (this.mode.kind === 'resize' || this.hoverHandle) cursor = 'nwse-resize'
    else if (this.mode.kind === 'hold' || this.hoverPoke) cursor = 'pointer'
    else if (this.hover?.kind === 'wire' && useEditor.getState().selection.has(this.hover.id)) {
      cursor = 'move'
    } else if (this.hover?.kind === 'pin' || this.hover?.kind === 'wire') cursor = 'crosshair'
    else if (this.hover) cursor = 'move'
    this.canvas.style.cursor = cursor
  }

  /**
   * Keeps a frame going that moves the view while a drag rests near the
   * canvas's edge (`edgeScroll`), and plays the drag's last pointer again
   * after each move, so what is dragged stays under it.
   */
  private edgeScrollFrom(event: PointerEvent): void {
    this.edgePointer = {
      clientX: event.clientX,
      clientY: event.clientY,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
    }
    if (this.edgeFrame !== 0) return
    const tick = (): void => {
      this.edgeFrame = 0
      const pointer = this.edgePointer
      if (!pointer || !EDGE_DRAGS.has(this.mode.kind)) return
      const rect = this.canvas.getBoundingClientRect()
      const by = edgeScroll({ x: pointer.clientX - rect.left, y: pointer.clientY - rect.top }, rect.width, rect.height)
      if (by.x === 0 && by.y === 0) return
      const state = useEditor.getState()
      state.setView({ ...state.view, panX: state.view.panX + by.x, panY: state.view.panY + by.y })
      this.onPointerMove(pointer as PointerEvent)
      if (this.edgeFrame === 0) this.edgeFrame = requestAnimationFrame(tick)
    }
    this.edgeFrame = requestAnimationFrame(tick)
  }

  private stopEdgeScroll(): void {
    if (this.edgeFrame !== 0) cancelAnimationFrame(this.edgeFrame)
    this.edgeFrame = 0
    this.edgePointer = null
  }

  private finish(): void {
    this.stopEdgeScroll()
    this.mode = { kind: 'idle' }
    this.previewDoc = null
    this.guides = []
    this.joins = []
    this.setCursor()
    this.requestDraw()
  }

  // ---- Touch ----

  private onCanvas(event: MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  private endLongPress(): void {
    clearTimeout(this.longPress)
    this.longPress = 0
  }

  /**
   * What a right click does at a place: steps a switch backwards, or gives a
   * wire a row of its own in the timing diagram or takes it away. Whether
   * the place answers to it at all.
   */
  private secondary(hit: Hit | null, world: Point, clientX: number, clientY: number): boolean {
    const doc = useEditor.getState().doc
    const poked = this.pokeTarget(doc, hit, world)
    if (poked !== null) {
      if (doc.components[poked].type === 'input') pokeInput(poked, -1)
      return true
    }
    if (hit?.kind === 'wire' && canvasHooks.wireMenu && !canvasMode.readOnly) {
      // A wire has a menu; a pin or a junction is watched in the timing diagram at once.
      this.openWireMenu(hit.id, clientX, clientY)
      return true
    }
    const terminal = hit?.kind === 'component' ? undefined : terminalOfHit(doc, hit)
    if (!terminal) return false
    if (toggleWatch(terminal)) useSim.getState().setScopeOpen(true)
    return true
  }

  /** A finger has rested where it came down: a touch screen has no right button. */
  private readonly onLongPress = (): void => {
    this.longPress = 0
    const mode = this.mode
    if (mode.kind !== 'press') return
    if (mode.hit === null) {
      // On empty canvas the finger now draws a box to select with, where a plain drag moves the view.
      this.mode = { kind: 'marquee', start: mode.world, current: mode.world, additive: false }
    } else {
      // A finger has no right button: resting on a part or a wire opens its menu.
      const rect = this.canvas.getBoundingClientRect()
      const at = [...this.touches.values()][0]
      const clientX = rect.left + (at?.x ?? 0)
      const clientY = rect.top + (at?.y ?? 0)
      if (this.secondary(mode.hit, mode.world, clientX, clientY)) {
        // Lifting the finger is not a tap as well.
        this.mode = { kind: 'idle' }
      } else if (mode.hit.kind === 'component') {
        this.openPartMenu(mode.hit.id, clientX, clientY)
      } else return
    }
    navigator.vibrate?.(10)
    this.requestDraw()
  }

  // ---- Pointer ----

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.canvas.focus()
    this.probe(null)
    this.endPeek()
    useCanvasPress.setState({ pressing: true })
    if (event.pointerType === 'touch') {
      // The first finger down: no other is on the glass, whatever was missed of the ones before.
      if (event.isPrimary) this.forgetTouches()
      this.touches.set(event.pointerId, this.onCanvas(event))
      if (this.touches.size > 2) return
      if (this.touches.size === 2) {
        // A second finger: what the first one began is dropped, and the two move and zoom the view.
        this.endLongPress()
        if (this.mode.kind === 'hold') holdButton(this.mode.id, false)
        this.finish()
        this.canvas.setPointerCapture(event.pointerId)
        this.mode = { kind: 'pinch' }
        return
      }
    }
    if (event.button === 1 || (event.button === 0 && this.spaceDown)) {
      event.preventDefault()
      this.canvas.setPointerCapture(event.pointerId)
      this.mode = { kind: 'pan', lastX: event.clientX, lastY: event.clientY }
      this.setCursor()
      return
    }
    if (event.button !== 0) return
    this.canvas.setPointerCapture(event.pointerId)

    const state = useEditor.getState()
    const world = this.toWorld(event)
    const touch = event.pointerType === 'touch'

    if (canvasMode.readOnly) {
      // Only switches and buttons answer; anywhere else the press moves the view.
      const poked = this.pokeTarget(state.doc, hitTest(state.doc, world, touch ? this.fingerSlack() : 0), world)
      if (poked !== null && state.doc.components[poked].type === 'button') {
        holdButton(poked, true)
        this.mode = { kind: 'hold', id: poked }
      } else if (poked !== null) {
        pokeInput(poked, event.shiftKey ? -1 : 1)
      } else {
        this.mode = { kind: 'pan', lastX: event.clientX, lastY: event.clientY }
      }
      this.setCursor()
      return
    }

    if (this.connectByTap(state.doc, world, touch)) return

    const resized = frameHandleAt(state.doc, state.selection, world)
    if (resized !== undefined) {
      const size = state.doc.components[resized].size ?? FRAME_SIZE
      this.mode = { kind: 'resize', id: resized, start: world, size, dx: 0, dy: 0 }
      this.setCursor()
      return
    }

    const grabbed = this.endAt(state.doc, state.selection, world, touch)
    if (grabbed) {
      const wire = state.doc.wires[grabbed.wire]
      const other = grabbed.end === 'from' ? wire.to : wire.from
      const fromEnd = terminalEnd(state.doc, other)
      if (!fromEnd) return
      this.mode = {
        kind: 'wire',
        from: { kind: 'terminal', terminal: other },
        fromEnd,
        current: world,
        target: null,
        rewire: grabbed,
      }
      // The wire is drawn as it would run from its other end; the old way goes.
      const { [grabbed.wire]: _carried, ...wires } = state.doc.wires
      this.previewDoc = { ...state.doc, wires }
      this.setCursor()
      this.requestDraw()
      return
    }

    const hit =
      this.handleAt(state.doc, state.selection, world, touch) ??
      (touch ? this.fingerPin(state.doc, world) : undefined) ??
      hitTest(state.doc, world, touch ? this.fingerSlack() : 0)

    if (hit?.kind === 'pin') {
      const fromEnd = terminalEnd(state.doc, hit.terminal)
      if (!fromEnd) return
      this.mode = {
        kind: 'wire',
        from: { kind: 'terminal', terminal: hit.terminal },
        fromEnd,
        current: world,
        target: null,
      }
      this.setCursor()
      this.requestDraw()
      return
    }

    const poked = this.pokeTarget(state.doc, hit, world)
    if (poked !== null && state.doc.components[poked].type === 'button') {
      // A push button acts the moment it goes down and lets go on release.
      holdButton(poked, true)
      this.mode = { kind: 'hold', id: poked }
      this.setCursor()
      return
    }

    // On a switch face Shift means "step backwards", not "add to selection".
    if (poked === null && (hit?.kind === 'component' || hit?.kind === 'junction')) {
      if (event.shiftKey) state.toggleSelected(hit.id)
      else if (!state.selection.has(hit.id)) state.setSelection([hit.id])
    }
    this.mode = {
      kind: 'press',
      hit,
      startX: event.clientX,
      startY: event.clientY,
      world,
      shift: event.shiftKey,
      alt: event.altKey,
      poke: poked !== null,
      touch: event.pointerType === 'touch',
    }
    if (event.pointerType === 'touch') {
      this.endLongPress()
      this.longPress = window.setTimeout(this.onLongPress, LONG_PRESS)
    }
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const state = useEditor.getState()
    if (this.touches.has(event.pointerId)) {
      const [first, second] = [...this.touches.keys()]
      const before = [this.touches.get(first), this.touches.get(second)]
      this.touches.set(event.pointerId, this.onCanvas(event))
      if (this.mode.kind === 'pinch') {
        const after = [this.touches.get(first), this.touches.get(second)]
        if (before[0] && before[1] && after[0] && after[1]) {
          state.setView(pinchView(state.view, [before[0], before[1]], [after[0], after[1]]))
        }
        return
      }
      // A finger that is not the one the gesture began with does nothing.
      if (event.pointerId !== first) return
    }
    const world = this.toWorld(event)
    const mode = this.mode
    if (EDGE_DRAGS.has(mode.kind)) this.edgeScrollFrom(event)

    switch (mode.kind) {
      case 'pan': {
        const { view } = state
        state.setView({
          ...view,
          panX: view.panX + event.clientX - mode.lastX,
          panY: view.panY + event.clientY - mode.lastY,
        })
        mode.lastX = event.clientX
        mode.lastY = event.clientY
        return
      }
      case 'press': {
        const travelled = Math.hypot(event.clientX - mode.startX, event.clientY - mode.startY)
        if (travelled < (mode.touch ? TOUCH_SLOP : DRAG_THRESHOLD)) return
        this.endLongPress()
        this.beginDrag(mode)
        if (this.mode.kind !== 'press') this.onPointerMove(event)
        return
      }
      case 'move': {
        const dx = Math.round(world.x - mode.start.x)
        const dy = Math.round(world.y - mode.start.y)
        if (dx === mode.dx && dy === mode.dy) return
        mode.dx = dx
        mode.dy = dy
        this.previewMove(mode)
        return
      }
      case 'bend': {
        const dx = mode.level ? 0 : Math.round(world.x - mode.start.x)
        const dy = mode.level ? Math.round(world.y - mode.start.y) : 0
        if (dx === mode.dx && dy === mode.dy) return
        mode.dx = dx
        mode.dy = dy
        this.previewDoc =
          dx === 0 && dy === 0 ? null : (bendWire(state.doc, mode.wire, mode.at, dx, dy)?.doc ?? null)
        this.requestDraw()
        return
      }
      case 'marquee':
        mode.current = world
        this.requestDraw()
        return
      case 'resize': {
        const dx = Math.round(world.x - mode.start.x)
        const dy = Math.round(world.y - mode.start.y)
        if (dx === mode.dx && dy === mode.dy) return
        mode.dx = dx
        mode.dy = dy
        this.previewDoc = resizeFrame(state.doc, mode.id, { x: mode.size.x + dx, y: mode.size.y + dy })
        this.requestDraw()
        return
      }
      case 'wire':
        mode.current = world
        mode.target = this.wireTarget(mode.from, world, mode.rewire?.wire)
        this.requestDraw()
        return
      case 'hold':
        return
      case 'idle': {
        const hover = hitTest(state.doc, world)
        const changed = JSON.stringify(hover) !== JSON.stringify(this.hover)
        this.hover = hover
        this.hoverPoke = this.pokeTarget(state.doc, hover, world) !== null
        this.hoverHandle = frameHandleAt(state.doc, state.selection, world) !== undefined
        this.setCursor()
        if (changed) {
          this.probe(hover, event)
          this.restOn(hover, event)
          this.requestDraw()
        } else if (hover !== null && useProbe.getState().at === null) {
          // A press put the probe away; it comes back as soon as the pointer moves.
          this.probe(hover, event)
        }
      }
    }
  }

  /** Starts dragging the straight stretch of a wire that runs through `pos`. */
  private bendOf(doc: CircuitDoc, wireId: string, pos: Point, start: Point): Mode {
    const wire = doc.wires[wireId]
    const path = wire && wirePath(doc, wire)
    const bend = path && bendPoints(wire, path, pos)
    if (!bend) return { kind: 'idle' }
    return { kind: 'bend', wire: wireId, ...bend, start, dx: 0, dy: 0 }
  }

  /** Decides what a press that started moving turns into. */
  private beginDrag(press: Extract<Mode, { kind: 'press' }>): void {
    const state = useEditor.getState()
    const hit = press.hit
    this.hover = null
    if (hit === null && press.touch) {
      // From where the finger came down, so the drawing stays under it.
      this.mode = { kind: 'pan', lastX: press.startX, lastY: press.startY }
    } else if (hit === null) {
      this.mode = {
        kind: 'marquee',
        start: press.world,
        current: press.world,
        additive: press.shift,
      }
    } else if (hit.kind === 'wire' && state.selection.has(hit.id) && !press.shift) {
      // A selected wire moves, like a selected part; any other wire starts a branch.
      this.mode = this.bendOf(state.doc, hit.id, hit.pos, press.world)
    } else if (hit.kind === 'wire') {
      this.mode = {
        kind: 'wire',
        from: { kind: 'wire', wire: hit.id, pos: hit.pos },
        fromEnd: { pos: hit.pos },
        current: press.world,
        target: null,
      }
    } else if (hit.kind !== 'pin' && (press.poke || state.selection.has(hit.id))) {
      // Dragging a switch by its face moves it like any other part.
      if (!state.selection.has(hit.id)) state.setSelection([hit.id])
      this.mode = { kind: 'move', start: press.world, copy: press.alt, dx: 0, dy: 0, turns: 0 }
    } else {
      // Shift-click just took this item out of the selection: nothing to drag.
      this.mode = { kind: 'idle' }
    }
    this.setCursor()
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId)
    }
    const touch = this.touches.delete(event.pointerId)
    if (this.touches.size === 0) useCanvasPress.setState({ pressing: false })
    this.endLongPress()
    if (this.mode.kind === 'pinch') {
      // The finger that stays down does nothing more: lifting it is not a tap.
      if (this.touches.size < 2) this.finish()
      return
    }
    const state = useEditor.getState()
    const mode = this.mode

    switch (mode.kind) {
      case 'hold':
        holdButton(mode.id, false)
        break
      case 'press': {
        const hit = mode.hit
        if (mode.poke && hit?.kind === 'component') {
          pokeInput(hit.id, mode.shift ? -1 : 1)
        } else if (hit === null) {
          if (!mode.shift) state.setSelection([])
        } else if (hit.kind === 'wire') {
          if (mode.shift) state.toggleSelected(hit.id)
          else state.setSelection([hit.id])
        } else if (hit.kind !== 'pin' && !mode.shift) {
          state.setSelection([hit.id])
        }
        break
      }
      case 'move':
        if (mode.copy) state.duplicateSelection(mode.dx, mode.dy)
        else if (mode.dx !== 0 || mode.dy !== 0 || mode.turns % 4 !== 0) {
          state.moveSelection(mode.dx, mode.dy, true, mode.turns)
        }
        break
      case 'bend':
        state.bendWire(mode.wire, mode.at, mode.dx, mode.dy)
        break
      case 'resize':
        state.resizeFrame(mode.id, { x: mode.size.x + mode.dx, y: mode.size.y + mode.dy })
        break
      case 'marquee': {
        const inside = itemsInRect(state.doc, rectFromPoints(mode.start, mode.current))
        state.setSelection(mode.additive ? [...state.selection, ...inside] : inside)
        break
      }
      case 'wire': {
        const to = mode.target ? this.wireEndOfHit(mode.target) : undefined
        const away = Math.hypot(mode.current.x - mode.fromEnd.pos.x, mode.current.y - mode.fromEnd.pos.y)
        if (mode.rewire) {
          // Let go on nothing, or where it was: the wire stays as it was.
          if (to) state.moveWireEnd(mode.rewire.wire, mode.rewire.end, to)
        } else if (to) state.connect(mode.from, to)
        else if (mode.from.kind === 'terminal' && mode.from.terminal.kind === 'pin') {
          if (away <= TAP_REACH) {
            // A tap on a pin, not a drag from it: the next tap says where the wire goes.
            useTapConnect.getState().arm({ kind: 'pin', terminal: mode.from.terminal })
          } else if (!mode.target) {
            // Let go on nothing: the part chosen next goes there, on the wire.
            const at = { x: Math.round(mode.current.x), y: Math.round(mode.current.y) }
            canvasHooks.wireToNothing?.(mode.from.terminal, at)
          }
        }
        break
      }
      default:
        break
    }
    const world = this.toWorld(event)
    // A finger that has left points at nothing.
    this.hover = touch ? null : hitTest(useEditor.getState().doc, world)
    this.hoverPoke = this.pokeTarget(useEditor.getState().doc, this.hover, world) !== null
    this.finish()
  }

  /** Forgets fingers that left without the canvas hearing of it, and what they were doing. */
  private forgetTouches(): void {
    if (this.touches.size === 0) return
    this.touches.clear()
    this.endLongPress()
    if (this.mode.kind === 'hold') holdButton(this.mode.id, false)
    if (this.mode.kind !== 'idle') this.finish()
  }

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.touches.delete(event.pointerId)
    if (this.touches.size === 0) useCanvasPress.setState({ pressing: false })
    this.endLongPress()
    if (this.mode.kind === 'hold') holdButton(this.mode.id, false)
    this.finish()
  }

  /** A right-click on a switch steps it backwards instead of opening a menu. */
  private readonly onContextMenu = (event: MouseEvent): void => {
    // Some browsers ask for a menu when a finger rests. The long press has that in hand.
    if (this.touches.size > 0 || canvasMode.readOnly) {
      event.preventDefault()
      return
    }
    const world = this.toWorld(event)
    const hit = hitTest(useEditor.getState().doc, world)
    if (this.secondary(hit, world, event.clientX, event.clientY)) event.preventDefault()
    else if (hit?.kind === 'component') {
      event.preventDefault()
      this.openPartMenu(hit.id, event.clientX, event.clientY)
    } else if (!hit && canvasHooks.canvasMenu) {
      event.preventDefault()
      this.mode = { kind: 'idle' }
      canvasHooks.canvasMenu({ x: Math.round(world.x), y: Math.round(world.y) }, event.clientX, event.clientY)
    }
  }

  /** Selects a wire and opens its menu at a point of the window. */
  private openWireMenu(id: string, clientX: number, clientY: number): void {
    useEditor.getState().setSelection([id])
    this.mode = { kind: 'idle' }
    canvasHooks.wireMenu?.(id, clientX, clientY)
  }

  /** Selects a part and opens its menu at a point of the window. */
  private openPartMenu(id: string, clientX: number, clientY: number): void {
    const state = useEditor.getState()
    if (!state.selection.has(id)) state.setSelection([id])
    this.mode = { kind: 'idle' }
    canvasHooks.partMenu?.(id, clientX, clientY)
  }

  /**
   * A double click on a part that stands for a named circuit opens it; on a
   * state machine it opens the machine editor.
   */
  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (canvasMode.readOnly) return
    const state = useEditor.getState()
    const hit = hitTest(state.doc, this.toWorld(event))
    if (hit?.kind !== 'component') return
    const part = state.doc.components[hit.id]
    if (part?.sub) state.enterCircuit(part.id)
    else if (part?.machine) canvasHooks.editMachine?.(part.id)
    else if (part?.type === TEXT_TYPE && canvasHooks.editText) canvasHooks.editText(part.id)
    else if (part && !isPokeable(part.type)) canvasHooks.renamePart?.(part.id)
  }

  private readonly onPointerLeave = (): void => {
    this.endPeek()
    if (this.mode.kind !== 'idle' || this.hover === null) return
    this.hover = null
    this.hoverPoke = false
    this.probe(null)
    this.setCursor()
    this.requestDraw()
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    this.endPeek()
    const rect = this.canvas.getBoundingClientRect()
    // Over a switch the wheel steps its value; a pinch (Ctrl) always zooms.
    const over = event.ctrlKey ? null : this.switchAt(this.toWorld(event))
    if (over !== null) {
      const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1
      const pixels = event.deltaY * lines
      const steps = this.wheelSteps.turn(over, pixels)
      if (steps !== 0) pokeInput(over, steps)
      return
    }
    const factor = wheelZoomFactor(event.deltaY, event.deltaMode, rect.height)
    useEditor.getState().zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top)
  }

  // ---- Keyboard ----

  /** Ctrl+V reached the canvas, and the paste event that carries the clipboard has not come yet. */
  private pastePending = false

  /** Parts copied in another tab or project come in here; anything else pastes the canvas's own clipboard. */
  private readonly onPaste = (event: ClipboardEvent): void => {
    if (!this.pastePending) return
    this.pastePending = false
    event.preventDefault()
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!(text !== '' && canvasHooks.pasteText?.(text))) useEditor.getState().paste()
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isTypingTarget(event.target) || canvasMode.readOnly) return
    this.endPeek()
    const tap = useTapConnect.getState()
    if (event.code === 'Escape' && (tap.armed || tap.choices)) {
      tap.cancel()
      this.requestDraw()
      return
    }
    // A selected keyboard takes what is typed, before any shortcut.
    if (this.typeOnSelectedKeyboard(event)) return
    const state = useEditor.getState()
    const command = event.ctrlKey || event.metaKey
    // `code` names the physical key, so shortcuts work on any keyboard layout.
    const code = event.code

    if (code === 'Space') {
      if (document.activeElement === this.canvas || document.activeElement === document.body) {
        event.preventDefault()
        this.spaceDown = true
        this.setCursor()
      }
      return
    }
    if (code === 'Escape') {
      if (state.placing) state.setPlacing(null)
      else if (this.mode.kind !== 'idle') this.finish()
      else state.setSelection([])
      return
    }

    // R turns what is carried: a part on its way from the palette, or the parts of a drag.
    if (code === 'KeyR' && !command && !event.altKey) {
      if (state.placing) {
        event.preventDefault()
        state.setPlacing({ ...state.placing, rotation: (((state.placing.rotation ?? 0) + 1) % 4) as Rotation })
        return
      }
      if (this.mode.kind === 'move' && !this.mode.copy) {
        event.preventDefault()
        this.mode.turns = (this.mode.turns + 1) % 4
        this.previewMove(this.mode)
        return
      }
    }

    if (command && code === 'KeyV') {
      // The browser hands the system's clipboard over in the paste event
      // that follows, without asking for leave. Where none comes, paste our own.
      this.pastePending = true
      setTimeout(() => {
        if (!this.pastePending) return
        this.pastePending = false
        useEditor.getState().paste()
      }, 50)
      return
    }

    if (command) {
      const actions: Record<string, () => void> = {
        KeyZ: () => (event.shiftKey ? state.redo() : state.undo()),
        KeyY: () => state.redo(),
        KeyC: () => {
          state.copy()
          canvasHooks.copied?.()
        },
        KeyX: () => {
          state.copy()
          canvasHooks.copied?.()
          state.deleteSelection()
        },
        KeyA: () => state.selectAll(),
        KeyG: () => void state.selectionToCircuit(),
        KeyD: () => state.duplicateSelection(2, 2),
      }
      const action = actions[code]
      if (!action) return
      event.preventDefault()
      action()
      return
    }

    // While the presentation steps are open, the arrows walk through them.
    const steps = state.stepsOpen ? (state.circuits[state.active].steps?.length ?? 0) : 0
    if (steps > 0 && !event.altKey) {
      const jumps: Record<string, number> = {
        ArrowRight: state.stepIndex + 1,
        ArrowDown: state.stepIndex + 1,
        PageDown: state.stepIndex + 1,
        ArrowLeft: state.stepIndex - 1,
        ArrowUp: state.stepIndex - 1,
        PageUp: state.stepIndex - 1,
        Home: 0,
        End: steps - 1,
      }
      if (code in jumps) {
        event.preventDefault()
        showStep(jumps[code])
        return
      }
    }

    // A digit typed over a switch puts it on that value, before any key the user gave a switch.
    if (!event.altKey && !event.shiftKey && this.typeOnSwitch(code)) {
      event.preventDefault()
      return
    }

    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    if (code in moves) {
      if (state.selection.size === 0) return
      event.preventDefault()
      state.moveSelection(moves[code][0], moves[code][1])
    } else if (code === 'Delete' || code === 'Backspace') {
      event.preventDefault()
      state.deleteSelection()
    } else if (code === 'KeyR') {
      state.rotateSelection()
    } else if (code === 'KeyF' && !event.altKey) {
      // A switch the user gave F to keeps it; otherwise F flips the selection.
      if (event.repeat || !pressKey(code, event.shiftKey)) state.flipSelection()
      else event.preventDefault()
    } else if (code === 'Period') {
      this.zoomToSelection()
    } else if (isSwitchKey(code) && !event.altKey && !event.repeat) {
      // A key the user gave to a switch or a push button of this circuit.
      if (pressKey(code, event.shiftKey)) event.preventDefault()
    }
  }

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (isSwitchKey(event.code)) releaseKey(event.code)
    if (event.code !== 'Space') return
    this.spaceDown = false
    this.setCursor()
  }
}
