import type { CircuitDoc } from './document.ts'
import { docBounds } from './hitTest.ts'
import { readLiveValues } from './liveValues.ts'
import type { LiveValues } from './liveValues.ts'
import type { Project } from './project.ts'
import { SimBridge } from './simBridge.ts'
import { STROKE, renderScene } from './render.ts'
import type { Scene } from './render.ts'
import { SvgContext } from './svgContext.ts'
import type { GateStyle } from './symbols.ts'
import type { CanvasTheme } from './theme.ts'
import { makeValueStyle } from './valueStyle.ts'
import type { ValueStyle } from './valueStyle.ts'
import { UNIT } from './view.ts'
import { wirePath } from './wireLayout.ts'

/** Empty space left around the drawing, in grid units. */
const MARGIN = 2
/** Pixels per grid unit at the picture's natural size. */
const SCALE = UNIT * 1.5

/** The box a small picture is drawn for, in pixels. */
export interface PictureFit {
  readonly width: number
  readonly height: number
}

/**
 * How heavy an outline looks in a small picture, in its pixels: lines
 * thinner than this are thickened, up to `MAX_LINE_SCALE` times.
 */
const FIT_STROKE = 1.4
const MAX_LINE_SCALE = 4

interface Picture {
  readonly width: number
  readonly height: number
  readonly scene: Scene
  /** How many times heavier than on the canvas its lines are drawn. */
  readonly lineScale: number
}

/**
 * The size of a picture of a drawing, and the scene that draws it. With
 * `fit` the drawing is shrunk to that box at most, so writing too small to
 * read there is left out, and its lines are made heavier to stay seen.
 */
export function pictureOf(
  doc: CircuitDoc,
  style: ValueStyle,
  live: LiveValues,
  gates?: GateStyle,
  fit?: PictureFit,
): Picture {
  let { x0, y0, x1, y1 } = docBounds(doc) ?? { x0: 0, y0: 0, x1: 0, y1: 0 }
  // A wire can run outside the box of the parts it joins.
  for (const wire of Object.values(doc.wires)) {
    for (const point of wirePath(doc, wire) ?? []) {
      x0 = Math.min(x0, point.x)
      y0 = Math.min(y0, point.y)
      x1 = Math.max(x1, point.x)
      y1 = Math.max(y1, point.y)
    }
  }
  // Names stand above their parts and keycaps below them.
  x0 -= MARGIN
  y0 -= MARGIN
  x1 += MARGIN
  y1 += MARGIN
  const scale = fit ? Math.min(SCALE, fit.width / (x1 - x0), fit.height / (y1 - y0)) : SCALE
  return {
    width: Math.ceil((x1 - x0) * scale),
    height: Math.ceil((y1 - y0) * scale),
    lineScale: fit ? Math.min(MAX_LINE_SCALE, Math.max(1, FIT_STROKE / (STROKE * scale))) : 1,
    scene: {
      doc,
      selection: new Set(),
      view: { panX: -x0 * scale, panY: -y0 * scale, zoom: scale / UNIT },
      highlight: null,
      wirePreview: null,
      marquee: null,
      ghost: null,
      live,
      style,
      active: new Set(),
      marks: [],
      paper: true,
      gates,
    },
  }
}

/**
 * A drawing as an SVG picture: the whole circuit with the values it carries
 * now, on a plain background and without anything that belongs to editing.
 */
export function circuitSvg(
  doc: CircuitDoc,
  theme: CanvasTheme,
  style: ValueStyle,
  live: LiveValues,
  gates?: GateStyle,
  fit?: PictureFit,
): string {
  const { width, height, scene, lineScale } = pictureOf(doc, style, live, gates, fit)
  const ctx = new SvgContext()
  ctx.lineScale = lineScale
  renderScene(ctx as unknown as CanvasRenderingContext2D, width, height, 1, theme, scene)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}">\n${ctx.body}\n</svg>\n`
  )
}

/** How many pixels a PNG picture has for each pixel of the SVG one. */
export const PNG_SCALE = 2

/**
 * The same picture as `circuitSvg`, drawn on a canvas and handed back as a
 * PNG file, `PNG_SCALE` times as sharp. Null when the browser cannot make one.
 */
export function circuitPng(
  doc: CircuitDoc,
  theme: CanvasTheme,
  style: ValueStyle,
  live: LiveValues,
  gates?: GateStyle,
): Promise<Blob | null> {
  const { width, height, scene } = pictureOf(doc, style, live, gates)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width * PNG_SCALE)
  canvas.height = Math.max(1, height * PNG_SCALE)
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)
  renderScene(ctx, width, height, PNG_SCALE, theme, scene)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

/** How long a picture of a project lets its circuit settle, in ticks. */
const PICTURE_TICKS = 200

/**
 * A picture of a whole project, for a thumbnail: the circuit that was open,
 * with its switches at rest and the values that gives once it settles (or
 * after a while, for a circuit with a clock).
 */
export function projectSvg(project: Project, theme: CanvasTheme, gates?: GateStyle, fit?: PictureFit): string {
  const doc = project.circuits[project.active]?.doc ?? project.circuits[project.order[0]].doc
  const bridge = new SimBridge()
  bridge.sim.setRadix(project.settings.radix)
  bridge.sync(doc, project.circuits)
  bridge.sim.settle(PICTURE_TICKS)
  return circuitSvg(
    doc,
    theme,
    makeValueStyle(project.settings, theme),
    readLiveValues(doc, bridge),
    gates,
    fit,
  )
}

