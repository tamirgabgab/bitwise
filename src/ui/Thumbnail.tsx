import { useEffect, useRef, useState } from 'react'
import { fromProjectData, projectSvg, readCanvasTheme, useEditor } from '../editor/index.ts'
import type { ProjectData } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useResolvedTheme } from './useResolvedTheme.ts'

/*
 * Small pictures of projects, for the home screen and the versions. Each is
 * an SVG of the circuit that was open, drawn through the same code as the
 * canvas, in the plain look of the page. Drawing one lays out every wire, so
 * they are made one at a time after the window shows, and kept.
 */

/** A project whose open circuit has no parts: there is nothing to draw. */
const EMPTY = 'empty'
/** The box a picture is drawn for: about the size it is shown at, so its lines and writing are in proportion. */
const FIT = { width: 320, height: 200 } as const

const pictures = new Map<string, string | null>()
/** At most this many pictures are kept; then the oldest are drawn again when needed. */
const KEPT = 120
let queue: Promise<void> = Promise.resolve()

function keyOf(key: string): string {
  const theme = readCanvasTheme(document.documentElement)
  return `${key}|${theme.background}|${useEditor.getState().gateStyle}`
}

function draw(data: () => ProjectData | null): string | null {
  try {
    const saved = data()
    if (!saved) return null
    const project = fromProjectData(saved)
    const open = project.circuits[project.active] ?? project.circuits[project.order[0]]
    if (Object.keys(open.doc.components).length === 0) return EMPTY
    const theme = readCanvasTheme(document.documentElement)
    const svg = projectSvg(project, theme, useEditor.getState().gateStyle, FIT)
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  } catch {
    return null
  }
}

interface ThumbnailProps {
  /** Names the project and its state: a new key draws a new picture. */
  readonly cacheKey: string
  /** The project to draw, or null when it cannot be read. */
  readonly data: () => ProjectData | null
}

export function Thumbnail({ cacheKey, data }: ThumbnailProps) {
  // A change of theme or gate style, even one the system makes while the
  // window is open, gives a new key, so the picture is drawn again.
  useResolvedTheme()
  useEditor((state) => state.gateStyle)
  const full = keyOf(cacheKey)
  // Drawn after the window shows, so the latest `data` is kept here for it.
  const source = useRef(data)
  useEffect(() => {
    source.current = data
  })
  const [, setDrawn] = useState(0)
  const known = pictures.has(full)

  useEffect(() => {
    if (pictures.has(full)) return
    let live = true
    queue = queue
      .then(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
      .then(() => {
        if (!live || pictures.has(full)) return
        const url = draw(source.current)
        if (pictures.size >= KEPT) pictures.delete(pictures.keys().next().value as string)
        pictures.set(full, url)
        setDrawn((count) => count + 1)
      })
    return () => {
      live = false
    }
  }, [full])

  const url = known ? (pictures.get(full) ?? null) : undefined
  return (
    <span className="thumb" aria-hidden="true">
      {url === EMPTY ? (
        <span className="thumb-none">{t('Still empty')}</span>
      ) : url ? (
        <img src={url} alt="" />
      ) : url === null ? (
        <span className="thumb-none">{t('No picture')}</span>
      ) : null}
    </span>
  )
}
