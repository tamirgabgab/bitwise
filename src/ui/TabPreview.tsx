import { useEffect, useState } from 'react'
import { isAnnotation, projectSvg, readCanvasTheme, useEditor } from '../editor/index.ts'
import type { CircuitDoc } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { chromeLength, uiZoom } from './uiSize.ts'

/*
 * A picture of a circuit on its tab: with the mouse resting on the tab of a
 * circuit that is not open, a small card under it shows what the circuit
 * holds, drawn like a thumbnail of the home screen.
 */

/** How long the mouse rests on a tab before its picture shows, in ms. */
export const PREVIEW_DELAY = 450

/** The box the picture is drawn for, about the size it is shown at. */
const FIT = { width: 240, height: 150 } as const

/** The width of the card in the chrome's own pixels: the picture, its padding and its border. */
const CARD_WIDTH = FIT.width + 18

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
  /** The tab it belongs to, as the screen measures it. */
  readonly under: DOMRect
}

/** The card under a tab: the circuit's picture, its name and how many parts it has. */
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
  return (
    <div
      className="tab-preview"
      aria-hidden="true"
      style={{ left: chromeLength(left), top: chromeLength(under.bottom + 4) }}
    >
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
