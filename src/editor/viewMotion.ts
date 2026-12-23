import { docBounds } from './hitTest.ts'
import { useEditor } from './store.ts'
import { fitView, viewBetween, zoomAt } from './view.ts'
import type { View } from './view.ts'

/*
 * Moving the view by a button or a key (fit, zoom to the selection, zoom in
 * and out) glides there in a short camera move, so the eye keeps its place.
 * The wheel, a drag and a pinch follow the hand at once; under
 * `prefers-reduced-motion` every move is at once. Opening a circuit frames
 * it at once too.
 */

/** How long a move of the view takes: the longest motion the chrome allows. */
export const VIEW_MOTION_MS = 140

/** The move under way: where it goes and the view it last set. */
let moving: { target: View; shown: View; frame: number } | null = null

function still(): boolean {
  if (typeof requestAnimationFrame !== 'function') return true
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Whether the view was moved by something else since the move set it. */
function interrupted(): boolean {
  return moving !== null && useEditor.getState().view !== moving.shown
}

/** Where the view is going: the end of the move under way, or the view itself. */
export function viewAhead(): View {
  if (moving && !interrupted()) return moving.target
  return useEditor.getState().view
}

/** Moves the view to `target` on a canvas this size, in a glide unless motion is reduced. */
export function moveView(target: View, width: number, height: number): void {
  const { view, setView } = useEditor.getState()
  if (moving) cancelAnimationFrame(moving.frame)
  moving = null
  if (still() || (view.zoom === target.zoom && view.panX === target.panX && view.panY === target.panY)) {
    setView(target)
    return
  }
  const from = view
  const start = performance.now()
  const step = (now: number): void => {
    // A wheel, a drag or another circuit took over: the move gives way.
    if (!moving || interrupted()) {
      moving = null
      return
    }
    const t = Math.min(1, (now - start) / VIEW_MOTION_MS)
    const eased = 1 - (1 - t) ** 3
    const shown = t >= 1 ? target : viewBetween(from, target, eased, width, height)
    moving.shown = shown
    setView(shown)
    if (t < 1) moving.frame = requestAnimationFrame(step)
    else moving = null
  }
  moving = { target, shown: view, frame: requestAnimationFrame(step) }
}

/** Shows the whole open circuit on a canvas this size. */
export function glideToFit(width: number, height: number): void {
  const bounds = docBounds(useEditor.getState().doc)
  if (bounds && width > 0 && height > 0) moveView(fitView(bounds, width, height), width, height)
}

/** Zooms by `factor` around the screen point (x, y), from where the view is going. */
export function glideZoom(factor: number, x: number, y: number, width: number, height: number): void {
  moveView(zoomAt(viewAhead(), factor, x, y), width, height)
}
