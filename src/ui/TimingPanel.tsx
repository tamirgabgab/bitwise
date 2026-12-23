import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  findHazards,
  DEFAULT_SCOPE_VIEW,
  NO_MARKERS,
  SCOPE_NAMES,
  SCOPE_ZOOMS,
  currentScope,
  makeValueStyle,
  markerAt,
  markerText,
  markersBefore,
  placeMarker,
  readCanvasTheme,
  renderScope,
  scopeHeight,
  scopePan,
  scopeRowAt,
  scopeStart,
  scopeTickAt,
  scopeTicks,
  scopeSvg,
  scopeVcd,
  scopeZoom,
  isBusOpened,
  toggleBusDigits,
  unwatchRow,
  useEditor,
  useSim,
} from '../editor/index.ts'
import type { CanvasTheme, ScopeMarkers, ScopeView, ValueStyle } from '../editor/index.ts'
import { downloadText, safeFileName } from '../io/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { CloseIcon, PauseIcon, PictureIcon, PlayIcon, SaveIcon, ZoomInIcon, ZoomOutIcon } from './icons.tsx'
import { clampPanelHeight } from './panelSize.ts'
import { TimingList } from './TimingList.tsx'
import { toast } from './toasts.ts'

/** The name the files of the open circuit's diagram take. */
function fileBase(): string {
  const { circuits, active } = useEditor.getState()
  return `${safeFileName(circuits[active].name, 'circuit')}-timing`
}

/** Saves the timing diagram as it is on screen as an SVG picture, in the plain look of the page. */
function exportTimingSvg(view: ScopeView, width: number): void {
  const theme = readCanvasTheme(document.documentElement)
  const svg = scopeSvg(currentScope(), view, width, theme, makeValueStyle(useEditor.getState().settings, theme))
  const name = `${fileBase()}.svg`
  downloadText(name, svg, 'image/svg+xml')
  toast(t('Exported the timing diagram as {name}', { name }))
}

/** Saves everything the timing diagram recorded as a VCD file, for GTKWave and the like. */
function exportTimingVcd(): void {
  const { circuits, active } = useEditor.getState()
  const vcd = scopeVcd(currentScope(), circuits[active].name)
  if (typeof vcd !== 'string') {
    toast(t(vcd.problem))
    return
  }
  const name = `${fileBase()}.vcd`
  downloadText(name, vcd, 'text/plain')
  toast(t('Exported the timing diagram as {name}', { name }))
}

/** How far one press of an arrow key moves the edge of the panel. */
const KEY_STEP = 24

/**
 * The top edge of the panel, to drag it taller or shorter. A double click
 * gives the panel back the height its rows need.
 */
function PanelGrip({ height }: { height: number | null }) {
  const drag = useRef<{ y: number; height: number } | null>(null)
  const { setTimingHeight } = useChrome.getState()
  const panelHeight = (grip: HTMLElement): number =>
    grip.parentElement?.getBoundingClientRect().height ?? 0

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, height: panelHeight(event.currentTarget) }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const start = drag.current
    if (!start) return
    setTimingHeight(clampPanelHeight(start.height + start.y - event.clientY, window.innerHeight))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const by = event.code === 'ArrowUp' ? KEY_STEP : event.code === 'ArrowDown' ? -KEY_STEP : 0
    if (by === 0) return
    event.preventDefault()
    setTimingHeight(clampPanelHeight(panelHeight(event.currentTarget) + by, window.innerHeight))
  }

  return (
    <div
      className="panel-grip"
      role="separator"
      aria-orientation="horizontal"
      aria-label={t('Height of the timing diagram')}
      aria-valuenow={height ?? undefined}
      tabIndex={0}
      title={t('Drag to resize. Double-click for the height the rows need')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() => setTimingHeight(null)}
      onKeyDown={onKeyDown}
    />
  )
}

/**
 * The timing diagram: what the clocks, switches and outputs of the open
 * circuit, and any wire the user added, carried over the last ticks, one row
 * each. It zooms, can be frozen to look back while the run goes on, and shows
 * every value at the tick under the pointer.
 */
export function TimingPanel() {
  const open = useSim((state) => state.scopeOpen)
  const rows = useSim((state) => state.scopeRows)
  const settings = useEditor((state) => state.settings)
  const height = useChrome((state) => state.timingHeight)
  const [tickWidth, setTickWidth] = useState(DEFAULT_SCOPE_VIEW.tickWidth)
  /** The tick at the right edge while frozen, or null to follow the run. */
  const [end, setEnd] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const spanRef = useRef<HTMLSpanElement>(null)
  const cursorRef = useRef<number | null>(null)
  const redrawRef = useRef<() => void>(() => {})
  const [markers, setMarkers] = useState<ScopeMarkers>(NO_MARKERS)
  const [glitches, setGlitches] = useState(false)
  /** Whether the panel lists the changes, as a logic analyzer does, instead of drawing them. */
  const [listed, setListed] = useState(false)
  const glitchRef = useRef<HTMLOutputElement>(null)
  /** The marker being dragged, if one is. */
  const dragRef = useRef<'a' | 'b' | null>(null)

  // A restart takes the clock back past a frozen end: follow the run again.
  const restarted = useSim((state) => end !== null && state.time < end)
  if (restarted) setEnd(null)
  // ...and past markers put down later than where it now is.
  const behind = useSim((state) => markersBefore(markers, state.time) !== markers)
  if (behind) setMarkers(markersBefore(markers, useSim.getState().time))

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (spanRef.current) spanRef.current.textContent = ''
    if (!open || !canvas || !ctx) return
    let frame = 0
    // Read once, and again only when the theme changes: every frame draws with it.
    let look: { theme: CanvasTheme; style: ValueStyle } | null = null

    const draw = (): void => {
      frame = 0
      const scene = currentScope()
      const width = canvas.parentElement?.clientWidth ?? 0
      const height = scopeHeight(scene.signals.length, scene.radix)
      if (width === 0) return
      const ratio = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
        canvas.style.height = `${height}px`
      }
      if (!look) {
        const theme = readCanvasTheme(canvas)
        look = { theme, style: makeValueStyle(settings, theme, useEditor.getState().valueColors) }
      }
      const plain: ScopeView = { tickWidth, end, cursor: cursorRef.current, markers }
      const start = scopeStart(scene.time, width, plain)
      const hazards = glitches
        ? findHazards(scene.signals, scene.recorder, start, Math.min(start + scopeTicks(width, tickWidth), scene.time))
        : undefined
      const view: ScopeView = hazards ? { ...plain, hazards } : plain
      renderScope(ctx, width, height, ratio, look.theme, scene, view, look.style)
      if (glitchRef.current) {
        glitchRef.current.textContent = !hazards
          ? ''
          : hazards.length === 0
            ? t('No glitches in view')
            : hazards.length === 1
              ? t('One glitch in view')
              : t('{count} glitches in view', { count: hazards.length })
      }
      if (spanRef.current) {
        const shown = scopeTicks(width, tickWidth)
        const from = scopeStart(scene.time, width, view)
        spanRef.current.textContent =
          end === null
            ? t('The last {count} ticks', { count: shown })
            : t('Frozen at ticks {from} to {to}', { from, to: Math.min(from + shown, end) })
      }
    }
    const request = (): void => {
      if (frame === 0) frame = requestAnimationFrame(draw)
    }
    const newTheme = (): void => {
      look = null
      request()
    }
    redrawRef.current = request

    draw()
    const stops = [
      useSim.subscribe((state, previous) => {
        if (state.revision !== previous.revision) request()
      }),
      useEditor.subscribe((state, previous) => {
        if (
          state.theme !== previous.theme ||
          state.canvasLook !== previous.canvasLook ||
          state.valueColors !== previous.valueColors
        ) {
          newTheme()
        }
        else if (state.doc !== previous.doc) request()
      }),
    ]
    const observer = new ResizeObserver(request)
    if (canvas.parentElement) observer.observe(canvas.parentElement)
    const scheme = window.matchMedia('(prefers-color-scheme: dark)')
    scheme.addEventListener('change', newTheme)
    // The values are drawn in a face that may still be loading on the first frame.
    document.fonts.addEventListener('loadingdone', request)
    return () => {
      for (const stop of stops) stop()
      observer.disconnect()
      scheme.removeEventListener('change', newTheme)
      document.fonts.removeEventListener('loadingdone', request)
      cancelAnimationFrame(frame)
    }
  }, [open, rows, tickWidth, end, settings, markers, glitches, listed])

  // Ctrl and the wheel zoom; the wheel sideways, or with Shift, moves through time.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!open || !canvas) return
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        if (event.deltaY !== 0) setTickWidth((was) => scopeZoom(was, event.deltaY < 0 ? 1 : -1))
        return
      }
      const sideways = event.shiftKey ? event.deltaY : event.deltaX
      if (sideways === 0) return
      event.preventDefault()
      const now = useSim.getState().time
      const shown = scopeTicks(canvas.clientWidth, tickWidth)
      setEnd((was) => scopePan(was, now, shown, sideways))
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [open, rows, tickWidth, listed])

  if (!open) return null

  const pointAt = (event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  /** The row under the pointer when it is the name of a wire the user added. */
  const addedRowAt = (x: number, y: number): string | null => {
    if (x >= SCOPE_NAMES) return null
    const scene = currentScope()
    const row = scopeRowAt(y, scene.signals.length, scene.radix)
    const signal = row === null ? undefined : scene.signals[row]
    return signal && signal.kind === 'wire' && signal.digit === undefined && (signal.width === undefined || x >= 10)
      ? signal.key
      : null
  }
  /** The bus row under the pointer, when the pointer is on its name or its triangle. */
  const busRowAt = (x: number, y: number): string | null => {
    if (x >= SCOPE_NAMES) return null
    const scene = currentScope()
    const row = scopeRowAt(y, scene.signals.length, scene.radix)
    const signal = row === null ? undefined : scene.signals[row]
    if (!signal || signal.width === undefined) return null
    return signal.kind !== 'wire' || x < 10 ? signal.key : null
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const { x, y } = pointAt(event)
    const canvas = event.currentTarget
    const view: ScopeView = { tickWidth, end, cursor: null }
    const time = useSim.getState().time
    const tick = scopeTickAt(x, time, canvas.clientWidth, view)
    const dragging = dragRef.current
    if (dragging !== null && tick !== null) {
      if (markers[dragging] !== tick) setMarkers({ ...markers, [dragging]: tick })
    }
    const removable = addedRowAt(x, y) !== null
    const bus = busRowAt(x, y)
    const onMarker = dragging !== null || markerAt(x, markers, time, canvas.clientWidth, view) !== null
    canvas.style.cursor = removable || bus !== null ? 'pointer' : onMarker ? 'ew-resize' : ''
    canvas.title = bus !== null
      ? isBusOpened(bus)
        ? t('Click to close this bus')
        : t('Click to open this bus to its digits')
      : removable
      ? t('Click to take this wire out of the diagram')
      : x >= SCOPE_NAMES
        ? t('Click to put down marker A, then B. Drag a marker to move it')
        : ''
    if (tick !== cursorRef.current) {
      cursorRef.current = tick
      redrawRef.current()
    }
  }
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const { x } = pointAt(event)
    if (event.button !== 0 || x < SCOPE_NAMES) return
    const canvas = event.currentTarget
    const view: ScopeView = { tickWidth, end, cursor: null }
    const time = useSim.getState().time
    const grabbed = markerAt(x, markers, time, canvas.clientWidth, view)
    if (grabbed !== null) {
      dragRef.current = grabbed
      canvas.setPointerCapture(event.pointerId)
      return
    }
    const tick = scopeTickAt(x, time, canvas.clientWidth, view)
    if (tick !== null) setMarkers(placeMarker(markers, tick))
  }
  const onPointerUp = (): void => {
    dragRef.current = null
  }
  const onPointerLeave = (): void => {
    cursorRef.current = null
    redrawRef.current()
  }
  const onClick = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const { x, y } = pointAt(event)
    const bus = busRowAt(x, y)
    if (bus !== null) {
      toggleBusDigits(bus)
      return
    }
    const key = addedRowAt(x, y)
    if (key !== null) unwatchRow(key)
  }
  const frozen = end !== null

  return (
    <section
      className="timing"
      aria-label={t('Timing diagram')}
      style={height === null ? undefined : { height, maxHeight: '70vh' }}
    >
      <PanelGrip height={height} />
      <header className="timing-head">
        <h2>{t('Timing')}</h2>
        <span ref={spanRef} className="timing-span" />
        <button
          type="button"
          className="button timing-glitches"
          aria-pressed={glitches}
          title={t('Ring the short pulses that come from paths of different delays meeting: the mark of a hazard')}
          onClick={() => setGlitches((was) => !was)}
        >
          {t('Find glitches')}
        </button>
        <output ref={glitchRef} className="timing-span" />
        <button
          type="button"
          className="button timing-glitches"
          aria-pressed={listed}
          title={t('List every change as a logic analyzer does, a line for each tick')}
          onClick={() => setListed((was) => !was)}
        >
          {t('List')}
        </button>
        {markerText(markers) !== '' && (
          <>
            <output className="timing-markers">{markerText(markers)}</output>
            <button
              type="button"
              className="tool"
              aria-label={t('Take the markers away')}
              title={t('Take the markers away')}
              onClick={() => setMarkers(NO_MARKERS)}
            >
              <CloseIcon />
            </button>
          </>
        )}
        <button
          type="button"
          className="tool"
          aria-label={t('Zoom the timing diagram out')}
          title={t('Zoom out (Ctrl+wheel)')}
          disabled={tickWidth === SCOPE_ZOOMS[0]}
          onClick={() => setTickWidth((was) => scopeZoom(was, -1))}
        >
          <ZoomOutIcon />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('Zoom the timing diagram in')}
          title={t('Zoom in (Ctrl+wheel)')}
          disabled={tickWidth === SCOPE_ZOOMS[SCOPE_ZOOMS.length - 1]}
          onClick={() => setTickWidth((was) => scopeZoom(was, 1))}
        >
          <ZoomInIcon />
        </button>
        <button
          type="button"
          className="tool"
          aria-pressed={frozen}
          aria-label={t('Freeze the timing diagram')}
          title={
            frozen
              ? t('Follow the run again')
              : t('Freeze: the run goes on and the diagram stays put. Shift+wheel looks back')
          }
          onClick={() => setEnd(frozen ? null : useSim.getState().time)}
        >
          {frozen ? <PlayIcon /> : <PauseIcon />}
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('Export the timing diagram as an SVG picture')}
          title={t('Export as an SVG picture, as it is on screen')}
          disabled={rows === 0}
          onClick={() =>
            exportTimingSvg({ tickWidth, end, cursor: null, markers }, canvasRef.current?.clientWidth ?? 640)
          }
        >
          <PictureIcon />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('Export the timing diagram as a VCD file')}
          title={
            settings.radix === 2
              ? t('Export as a VCD file, for GTKWave: every change recorded')
              : t('VCD holds only 0, 1, X and Z: export it at radix 2')
          }
          disabled={rows === 0 || settings.radix !== 2}
          onClick={exportTimingVcd}
        >
          <SaveIcon />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('Close the timing diagram')}
          title={t('Close the timing diagram')}
          onClick={() => useSim.getState().setScopeOpen(false)}
        >
          <CloseIcon />
        </button>
      </header>
      {rows === 0 ? (
        <p className="timing-empty">
          {t(
            'Nothing to follow yet. Add a clock, an input or an output, or show a wire from its menu (right-click it), and it gets a row here.',
          )}
        </p>
      ) : listed ? (
        <TimingList end={end} />
      ) : (
        <div className="timing-body">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={
              rows === 1
                ? t('Values of 1 signal over the last ticks')
                : t('Values of {count} signals over the last ticks', { count: rows })
            }
            onPointerMove={onPointerMove}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={onPointerLeave}
            onClick={onClick}
          />
        </div>
      )}
    </section>
  )
}
