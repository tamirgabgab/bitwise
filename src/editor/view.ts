import type { Point, Rect } from './geometry.ts'

/** Screen pixels per grid unit at 100% zoom. */
export const UNIT = 16

/** Low enough to fit a wide circuit on the screen of a phone. */
export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 4

/** Where the canvas is looking: a pan in screen pixels and a zoom factor. */
export interface View {
  readonly panX: number
  readonly panY: number
  readonly zoom: number
}

export const DEFAULT_VIEW: View = { panX: 0, panY: 0, zoom: 1 }

export function screenToWorld(view: View, x: number, y: number): Point {
  const scale = UNIT * view.zoom
  return { x: (x - view.panX) / scale, y: (y - view.panY) / scale }
}

export function worldToScreen(view: View, p: Point): Point {
  const scale = UNIT * view.zoom
  return { x: p.x * scale + view.panX, y: p.y * scale + view.panY }
}

/** Screen pixels left free around a drawing that is fitted to the canvas. */
const FIT_MARGIN = 40

/**
 * The view that shows all of `bounds`, centred, on a canvas of the given
 * size. It zooms out as far as needed but never in past 100%.
 */
export function fitView(bounds: Rect, width: number, height: number): View {
  const spanX = Math.max(bounds.x1 - bounds.x0, 1) * UNIT
  const spanY = Math.max(bounds.y1 - bounds.y0, 1) * UNIT
  const room = (size: number): number => Math.max(size - 2 * FIT_MARGIN, 1)
  const zoom = Math.min(1, Math.max(MIN_ZOOM, Math.min(room(width) / spanX, room(height) / spanY)))
  const scale = UNIT * zoom
  return {
    zoom,
    panX: Math.round(width / 2 - ((bounds.x0 + bounds.x1) / 2) * scale),
    panY: Math.round(height / 2 - ((bounds.y0 + bounds.y1) / 2) * scale),
  }
}

/** Zooms by `factor`, keeping the world point under screen (x, y) in place. */
export function zoomAt(view: View, factor: number, x: number, y: number): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor))
  const k = zoom / view.zoom
  return { zoom, panX: x - (x - view.panX) * k, panY: y - (y - view.panY) * k }
}

/**
 * Two fingers moved over the canvas, from the screen points `before` to
 * `after`. The view follows them: it moves as far as the middle between
 * them did, and zooms as much as they came apart or together, so what was
 * under the fingers stays under them.
 */
export function pinchView(view: View, before: readonly [Point, Point], after: readonly [Point, Point]): View {
  const middle = ([a, b]: readonly [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const apart = ([a, b]: readonly [Point, Point]): number => Math.hypot(a.x - b.x, a.y - b.y)
  const from = middle(before)
  const to = middle(after)
  // Fingers that touch each other say nothing about the zoom.
  const was = apart(before)
  const zoomed = zoomAt(view, was < 1 ? 1 : apart(after) / was, from.x, from.y)
  return { ...zoomed, panX: zoomed.panX + to.x - from.x, panY: zoomed.panY + to.y - from.y }
}

/** Screen pixels kept free between a drawing and the edge when it is moved into sight. */
const SIGHT_MARGIN = 16

/**
 * The canvas changed size from `before` to `after` (a panel opened beside or
 * below it), and its left edge moved `moved` pixels to the right on the
 * screen, as when a panel opens on its left in a right-to-left page. First
 * the drawing stays where it was on the screen. Then, when all of `bounds`
 * was in sight before, it stays in sight: the view moves just enough, or
 * zooms out to fit when the drawing no longer fits at the same zoom. A
 * drawing that was partly out of sight is left where it was.
 */
export function keepInSight(
  view: View,
  bounds: Rect,
  before: { readonly width: number; readonly height: number },
  after: { readonly width: number; readonly height: number },
  moved = 0,
): View {
  const { x: left, y: top } = worldToScreen(view, { x: bounds.x0, y: bounds.y0 })
  const { x: right, y: bottom } = worldToScreen(view, { x: bounds.x1, y: bounds.y1 })
  const wasInSight = left >= 0 && top >= 0 && right <= before.width && bottom <= before.height
  const still = moved === 0 ? view : { ...view, panX: view.panX - moved }
  if (!wasInSight) return still
  if (right - left > after.width || bottom - top > after.height) {
    const fitted = fitView(bounds, after.width, after.height)
    return fitted.zoom < view.zoom ? fitted : still
  }
  // Along one axis: the shift that brings [low, high] inside [0, size].
  const shift = (low: number, high: number, size: number): number => {
    if (high > size) return Math.max(size - SIGHT_MARGIN - high, -low)
    if (low < 0) return Math.min(SIGHT_MARGIN - low, size - high)
    return 0
  }
  const dx = shift(left - moved, right - moved, after.width)
  const dy = shift(top, bottom, after.height)
  return dx === 0 && dy === 0 ? still : { ...still, panX: still.panX + dx, panY: still.panY + dy }
}

/** The same view moved so that the grid point `p` is in the middle of a canvas this size. */
export function centerOn(view: View, p: Point, width: number, height: number): View {
  const at = worldToScreen(view, p)
  return { ...view, panX: view.panX + width / 2 - at.x, panY: view.panY + height / 2 - at.y }
}

/** The most a single wheel event may zoom, as pixels of scroll. About 16%. */
const MAX_WHEEL_STEP = 100

/**
 * The zoom factor for one wheel event. Line and page scrolling are turned
 * into pixels, and one event never zooms more than one notch of an ordinary
 * mouse wheel, so a coarse wheel steps evenly while a touchpad stays smooth.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number, pageHeight: number): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * pageHeight : deltaY
  const step = Math.max(-MAX_WHEEL_STEP, Math.min(MAX_WHEEL_STEP, pixels))
  return Math.exp(-step * 0.0015)
}

/**
 * The view a part `t` (0 to 1) of the way from `from` to `to` on a canvas
 * this size. The zoom changes by the same factor in each step and the point
 * in the middle of the canvas moves in a straight line, so a move between
 * two views reads as one camera move rather than a slide and a zoom.
 */
export function viewBetween(from: View, to: View, t: number, width: number, height: number): View {
  if (t <= 0) return from
  if (t >= 1) return to
  const zoom = from.zoom * (to.zoom / from.zoom) ** t
  const a = screenToWorld(from, width / 2, height / 2)
  const b = screenToWorld(to, width / 2, height / 2)
  const middle = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
  const scale = UNIT * zoom
  return { zoom, panX: width / 2 - middle.x * scale, panY: height / 2 - middle.y * scale }
}

/** How near the edge of the canvas, in px, a drag starts to move the view. */
export const EDGE_ZONE = 32
/** How far the view moves in a frame, in px, with the pointer at or past the edge. */
export const EDGE_SPEED = 14

/**
 * How far to move the view this frame while something is dragged with the
 * pointer at `pointer` (in the canvas's own pixels, on a canvas `width` by
 * `height`): toward the edge it is near, faster the nearer, at full speed
 * at the edge or past it. Zero when it is near no edge. The view's pan
 * grows by it, so the drawing moves away from the edge and what lay past
 * it comes in.
 */
export function edgeScroll(pointer: Point, width: number, height: number): Point {
  const along = (at: number, size: number): number => {
    if (size <= EDGE_ZONE * 2) return 0
    if (at < EDGE_ZONE) return Math.round(EDGE_SPEED * Math.min(1, (EDGE_ZONE - at) / EDGE_ZONE))
    if (at > size - EDGE_ZONE) return -Math.round(EDGE_SPEED * Math.min(1, (at - (size - EDGE_ZONE)) / EDGE_ZONE))
    return 0
  }
  return { x: along(pointer.x, width), y: along(pointer.y, height) }
}
