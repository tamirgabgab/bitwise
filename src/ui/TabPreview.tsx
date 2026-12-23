import { useEffect, useState } from 'react'
import { canvasHooks, isAnnotation, projectSvg, readCanvasTheme, useEditor } from '../editor/index.ts'
import type { CircuitDoc, ScreenBox } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { chromeLength, uiZoom } from './uiSize.ts'

/*
 * A picture of a circuit on its tab: with the mouse resting on the tab of a
 * circuit that is not open, a small card under it shows what the circuit
 * holds, drawn like a thumbnail of the home screen. The same card shows by a
 * use of a named circuit on the canvas the mouse rests on (`CircuitPeek`).
 */

/** How long the mouse rests on a tab before its picture shows, in ms. */
export const PREVIEW_DELAY = 450

/** The box the picture is drawn for, about the size it is shown at. */
const FIT = { width: 240, height: 150 } as const

/** The width of the card in the chrome's own pixels: the picture, its padding and its border. */
const CARD_WIDTH = FIT.width + 18

/** About the height of the card in the chrome's own pixels, to tell whether it fits under its box. */
const CARD_HEIGHT = FIT.height + 70

/** Pictures already drawn, by the drawing they show, its look and its gate style. */
const drawn = new WeakMap<CircuitDoc, Map<string, string>>()

/** A picture of a circuit of the open project as an image address, or null when it has nothing to draw. */
export function circuitPicture(id: string): string | null {
  const state = useEditor.getState()
  if (!Object.hasOwn(state.circuits, id)) return null
  const { doc } = state.circuits[id]
  if (Object.keys(doc.components).length === 0) return null
  const theme = readCanvasTheme(document.documentElement)
  const key = `${theme.background}|${state.gateStyle}|${state.settings.radix}`
  const kept = drawn.get(doc)?.get(key)
  if (kept) return kept
  try {
    const project = { circuits: state.circuits, order: state.order, active: id, settings: state.settings }
    const svg = projectSvg(project, theme, state.gateStyle, FIT)
    const picture = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    drawn.set(doc, (drawn.get(doc) ?? new Map<string, string>()).set(key, picture))
    return picture
  } catch {
    return null
  }
}

interface TabPreviewProps {
  /** The circuit to show. */
  readonly id: string
  /** The tab or the part it belongs to, as the screen measures it. */
  readonly under: ScreenBox
}

/** The card under a tab or a part: the circuit's picture, its name and how many parts it has. */
export function TabPreview({ id, under }: TabPreviewProps) {
  const circuit = useEditor((state) => (Object.hasOwn(state.circuits, id) ? state.circuits[id] : undefined))
  const [picture, setPicture] = useState<string | null | undefined>(undefined)

  // Drawn a frame later, so the card shows at once and the picture follows.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setPicture(circuitPicture(id)))
    return () => cancelAnimationFrame(frame)
  }, [id, circuit?.doc])

  if (!circuit) return null
  const parts = Object.values(circuit.doc.components).filter((part) => !isAnnotation(part.type)).length
  // Under the tab, from its start edge (the right one in Hebrew), and kept on the screen.
  const width = CARD_WIDTH * uiZoom()
  const start = document.documentElement.dir === 'rtl' ? under.right - width : under.left
  const left = Math.max(8, Math.min(start, window.innerWidth - width - 8))
  // Over the box when there is no room under it.
  const height = CARD_HEIGHT * uiZoom()
  const below = under.bottom + 4 + height <= window.innerHeight - 8
  const top = below ? under.bottom + 4 : Math.max(8, under.top - 4 - height)
  return (
    <div className="tab-preview" aria-hidden="true" style={{ left: chromeLength(left), top: chromeLength(top) }}>
      {picture ? (
        <img className="tab-preview-picture" src={picture} alt="" width={FIT.width} height={FIT.height} />
      ) : (
        <div className="tab-preview-picture tab-preview-empty">
          {picture === null ? t('This circuit is empty') : ''}
        </div>
      )}
      <div className="tab-preview-name">{circuit.name}</div>
      <div className="tab-preview-count">
        {parts === 1 ? t('1 part') : t('{count} parts', { count: parts })}
      </div>
    </div>
  )
}

/** The card by a use of a named circuit the mouse rests on, as the canvas asks (`canvasHooks.peek`). */
export function CircuitPeek() {
  const [peek, setPeek] = useState<{ readonly circuit: string; readonly box: ScreenBox } | null>(null)
  useEffect(() => {
    canvasHooks.peek = setPeek
    return () => {
      canvasHooks.peek = null
    }
  }, [])
  return peek ? <TabPreview id={peek.circuit} under={peek.box} /> : null
}
