import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import {
  canvasHooks,
  canvasMode,
  canvasRuntime,
  componentBounds,
  useCanvasPress,
  useEditor,
  worldToScreen,
} from '../editor/index.ts'
import type { CircuitDoc } from '../editor/index.ts'
import type { Rect } from '../editor/geometry.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { CopyIcon, DeleteIcon, FlipIcon, LockIcon, MoreIcon, RotateIcon } from './icons.tsx'
import { chromeLength } from './uiSize.ts'

/** Screen pixels between the selection and the bar, and kept free at the canvas's edges. */
const GAP = 10
const EDGE = 8

/** The box around the selected parts, in grid units; undefined when no part is selected. */
function selectedBox(doc: CircuitDoc, selection: ReadonlySet<string>): Rect | undefined {
  const boxes = [...selection].flatMap((id) => {
    const box = componentBounds(doc, id)
    return box ? [box] : []
  })
  if (boxes.length === 0) return undefined
  return {
    x0: Math.min(...boxes.map((box) => box.x0)),
    y0: Math.min(...boxes.map((box) => box.y0)),
    x1: Math.max(...boxes.map((box) => box.x1)),
    y1: Math.max(...boxes.map((box) => box.y1)),
  }
}

function BarButton({
  label,
  keys,
  pressed,
  onClick,
  children,
}: {
  label: string
  keys?: string
  pressed?: boolean
  onClick: (button: HTMLButtonElement) => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className="tool"
      aria-label={label}
      aria-keyshortcuts={keys?.replace('Ctrl', 'Control')}
      aria-pressed={pressed}
      title={keys ? `${label} (${keys})` : label}
      onClick={(event) => onClick(event.currentTarget)}
    >
      {children}
    </button>
  )
}

/**
 * A small bar over the selected parts, with what is done to them most:
 * rotate, flip, duplicate, lock, delete, and the part's menu for one part.
 * It follows the view, sits under the parts when there is no room above,
 * and keeps out of the way while the pointer is down on the canvas.
 */
export function SelectionBar() {
  const doc = useEditor((state) => state.doc)
  const selection = useEditor((state) => state.selection)
  const view = useEditor((state) => state.view)
  const placing = useEditor((state) => state.placing !== null)
  const pressing = useCanvasPress((state) => state.pressing)
  const presenting = useChrome((state) => state.presenting)
  const bar = useRef<HTMLDivElement>(null)

  const box = selectedBox(doc, selection)
  const hidden = !box || pressing || placing || presenting || canvasMode.readOnly

  // Placed after it is drawn, when its size is known: centred over the
  // parts, inside the canvas, above them or else below.
  useLayoutEffect(() => {
    const element = bar.current
    const size = canvasRuntime.current?.size()
    if (!element || !box || !size) return
    const topLeft = worldToScreen(view, { x: box.x0, y: box.y0 })
    const bottomRight = worldToScreen(view, { x: box.x1, y: box.y1 })
    // On the screen, magnified with the rest of the chrome.
    const { width, height } = element.getBoundingClientRect()
    const away =
      bottomRight.x < 0 || topLeft.x > size.width || bottomRight.y < 0 || topLeft.y > size.height
    element.style.visibility = away ? 'hidden' : ''
    const middle = (topLeft.x + bottomRight.x) / 2
    const left = Math.min(Math.max(middle - width / 2, EDGE), Math.max(EDGE, size.width - width - EDGE))
    const above = topLeft.y - GAP - height
    const top = above >= EDGE ? above : Math.min(bottomRight.y + GAP, size.height - height - EDGE)
    element.style.left = `${chromeLength(left)}px`
    element.style.top = `${chromeLength(top)}px`
  })

  if (hidden) return null

  const editor = useEditor.getState()
  const parts = [...selection].filter((id) => doc.components[id])
  const locked = parts.every((id) => doc.components[id].locked)
  const one = parts.length === 1 ? parts[0] : undefined

  return (
    <div ref={bar} className="selection-bar" role="toolbar" aria-label={t('Selected parts')}>
      <BarButton label={t('Rotate')} keys="R" onClick={() => editor.rotateSelection()}>
        <RotateIcon />
      </BarButton>
      <BarButton label={t('Flip')} keys="F" onClick={() => editor.flipSelection()}>
        <FlipIcon />
      </BarButton>
      <BarButton label={t('Duplicate')} keys="Ctrl+D" onClick={() => editor.duplicateSelection(2, 2)}>
        <CopyIcon />
      </BarButton>
      <BarButton
        label={locked ? t('Unlock') : t('Lock in place')}
        pressed={locked}
        onClick={() => editor.lockSelection(!locked)}
      >
        <LockIcon />
      </BarButton>
      <BarButton label={t('Delete')} keys="Delete" onClick={() => editor.deleteSelection()}>
        <DeleteIcon />
      </BarButton>
      {one !== undefined && (
        <BarButton
          label={t('More actions')}
          onClick={(button) => {
            const rect = button.getBoundingClientRect()
            canvasHooks.partMenu?.(one, rect.left, rect.bottom)
          }}
        >
          <MoreIcon />
        </BarButton>
      )}
    </div>
  )
}
