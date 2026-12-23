import { useEffect, useState } from 'react'
import { SUB_TYPE, canvasHooks, canvasRuntime, useEditor, useTapConnect } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { ContextMenu } from './ContextMenu.tsx'
import type { MenuRow } from './ContextMenu.tsx'
import { replacementsFor } from './paletteModel.ts'
import { partName } from './parts.ts'
import { copyCircuitPicture } from './persistence.ts'
import { replacePartWith } from './replacing.ts'
import { useSheet } from './sheet.ts'

/** Gives a part a new name: its sheet opens on a phone, and the name field takes the focus. */
function renamePart(id: string): void {
  useEditor.getState().setSelection([id])
  useSheet.getState().setOpen(true)
  // The inspector draws the part's panel on the next frame.
  requestAnimationFrame(() => {
    const field = document.querySelector<HTMLInputElement>('.inspector [data-name-field]')
    field?.focus()
    field?.select()
  })
}

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
}

/**
 * What can be done to a part, at the pointer: a right-click on it, or a
 * finger resting on it. The canvas asks for it through `canvasHooks`.
 */
export function PartMenu() {
  const [place, setPlace] = useState<Place | null>(null)
  // The second page of the menu: the types the part can be made.
  const [choosing, setChoosing] = useState(false)

  useEffect(() => {
    canvasHooks.partMenu = (id, x, y) => {
      setChoosing(false)
      setPlace({ id, x, y })
    }
    canvasHooks.renamePart = renamePart
    return () => {
      canvasHooks.partMenu = null
      canvasHooks.renamePart = null
    }
  }, [])

  if (!place) return null
  const editor = useEditor.getState()
  const part = editor.doc.components[place.id]
  const type = part?.type ?? ''
  const others = replacementsFor(type, editor.settings)
  const choices: readonly MenuRow[] = [
    { name: t('Back'), run: () => setChoosing(false), stay: true },
    ...others.map((other): MenuRow => ({ name: partName(other), run: () => replacePartWith(place.id, other) })),
  ]
  const actions: readonly MenuRow[] = [
    { name: t('Rotate'), keys: 'R', run: editor.rotateSelection },
    { name: t('Flip'), keys: 'F', run: editor.flipSelection },
    { name: t('Duplicate'), keys: 'Ctrl+D', run: () => editor.duplicateSelection(2, 2) },
    { name: t('Rename'), run: () => renamePart(place.id) },
    { name: t('Connect'), run: () => useTapConnect.getState().arm({ kind: 'part', id: place.id }) },
    ...(others.length > 0 ? [{ name: t('Replace with…'), run: () => setChoosing(true), stay: true }] : []),
    ...(type === SUB_TYPE
      ? [{ name: t('Look inside'), run: () => useChrome.getState().openInside([place.id]) }]
      : []),
    {
      name: t('Select every {name}', { name: part?.sub?.name ?? partName(type) }),
      run: () => editor.selectSameAs(place.id),
    },
    part?.locked
      ? { name: t('Unlock'), run: () => editor.lockSelection(false) }
      : { name: t('Lock in place'), run: () => editor.lockSelection(true) },
    { name: t('Zoom to it'), keys: '.', run: () => canvasRuntime.current?.zoomToSelection() },
    { name: t('Copy a picture'), run: () => void copyCircuitPicture() },
    { name: t('Delete'), keys: 'Delete', run: editor.deleteSelection },
  ]
  return (
    <ContextMenu
      x={place.x}
      y={place.y}
      label={choosing ? t('Replace with') : t('Part')}
      page={choosing ? 'replace' : 'actions'}
      rows={choosing ? choices : actions}
      onClose={() => setPlace(null)}
    />
  )
}
