import { useEffect, useState } from 'react'
import { FRAME_TYPE, TEXT_TYPE, canvasHooks, useEditor } from '../editor/index.ts'
import type { Point } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { fitToScreen } from './commands.ts'
import { ContextMenu } from './ContextMenu.tsx'
import type { MenuRow } from './ContextMenu.tsx'
import { tidyUp } from './tidying.ts'

interface Place {
  /** The grid point that was right-clicked, where what is added goes. */
  readonly at: Point
  readonly x: number
  readonly y: number
}

/**
 * What can be done on an empty spot of the canvas, at the pointer: a
 * right-click there. What it adds goes where the click was. The canvas asks
 * for it through `canvasHooks`; a wire drawn into empty canvas asks for the
 * parts that can go on its end the same way.
 */
export function CanvasMenu() {
  const [place, setPlace] = useState<Place | null>(null)

  useEffect(() => {
    canvasHooks.canvasMenu = (at, x, y) => setPlace({ at, x, y })
    canvasHooks.wireToNothing = (from, at) => useChrome.getState().openQuickAdd(at, from)
    return () => {
      canvasHooks.canvasMenu = null
      canvasHooks.wireToNothing = null
    }
  }, [])

  if (!place) return null
  const editor = useEditor.getState()
  const { at } = place
  const hasParts = Object.keys(editor.doc.components).length > 0
  const rows: readonly MenuRow[] = [
    ...(editor.clipboard ? [{ name: t('Paste here'), keys: 'Ctrl+V', run: () => editor.paste(at) }] : []),
    { name: t('Add a part here'), keys: '/', run: () => useChrome.getState().openQuickAdd(at) },
    { name: t('Add a text here'), run: () => editor.addComponent(TEXT_TYPE, at) },
    { name: t('Add a frame here'), run: () => editor.addComponent(FRAME_TYPE, at) },
    ...(hasParts
      ? [
          { name: t('Select everything'), keys: 'Ctrl+A', run: editor.selectAll },
          { name: t('Fit the circuit to the screen'), run: fitToScreen },
          { name: t('Arrange the circuit left to right'), run: editor.arrangeAll },
          { name: t('Clean up the circuit'), run: tidyUp },
        ]
      : []),
  ]
  return (
    <ContextMenu
      x={place.x}
      y={place.y}
      label={t('Canvas')}
      page="actions"
      rows={rows}
      onClose={() => setPlace(null)}
    />
  )
}
