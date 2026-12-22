import { useEffect, useRef, useState } from 'react'
import { SUB_TYPE, canvasHooks, canvasRuntime, useEditor, useTapConnect } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { Keys } from './Keys.tsx'
import { useSheet } from './sheet.ts'

/** Gives a part a new name: its sheet opens on a phone, and the name field takes the focus. */
export function renamePart(id: string): void {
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
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    canvasHooks.partMenu = (id, x, y) => setPlace({ id, x, y })
    canvasHooks.renamePart = renamePart
    return () => {
      canvasHooks.partMenu = null
      canvasHooks.renamePart = null
    }
  }, [])

  useEffect(() => {
    if (!place) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const close = (): void => setPlace(null)
    const onPointer = (event: PointerEvent): void => {
      if (!menu.current?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.code === 'Escape') close()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [place])

  if (!place) return null
  const editor = useEditor.getState()
  const pick = (action: () => void) => (): void => {
    setPlace(null)
    action()
  }
  const rows: readonly { name: string; keys?: string; run: () => void }[] = [
    { name: t('Rotate'), keys: 'R', run: editor.rotateSelection },
    { name: t('Flip'), keys: 'F', run: editor.flipSelection },
    { name: t('Duplicate'), keys: 'Ctrl+D', run: () => editor.duplicateSelection(2, 2) },
    { name: t('Rename'), run: () => renamePart(place.id) },
    { name: t('Connect'), run: () => useTapConnect.getState().arm({ kind: 'part', id: place.id }) },
    ...(editor.doc.components[place.id]?.type === SUB_TYPE
      ? [{ name: t('Look inside'), run: () => useChrome.getState().openInside([place.id]) }]
      : []),
    { name: t('Zoom to it'), keys: '.', run: () => canvasRuntime.current?.zoomToSelection() },
    { name: t('Delete'), keys: 'Delete', run: editor.deleteSelection },
  ]
  // On the screen, beside the pointer: never off its edge.
  const left = Math.max(8, Math.min(place.x, window.innerWidth - 248))
  const top = Math.max(8, Math.min(place.y, window.innerHeight - 40 * rows.length - 16))

  return (
    <div
      ref={menu}
      className="menu part-menu"
      role="menu"
      aria-label={t('Part')}
      style={{ left, top }}
      onKeyDown={(event) => {
        const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
        const at = items.indexOf(document.activeElement as HTMLElement)
        const by = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0
        if (by === 0) return
        event.preventDefault()
        items[(at + by + items.length) % items.length]?.focus()
      }}
    >
      {rows.map((row) => (
        <button key={row.name} type="button" role="menuitem" className="menu-item" onClick={pick(row.run)}>
          <span className="menu-text">
            <span className="menu-name">{row.name}</span>
          </span>
          {row.keys && <Keys combo={row.keys} />}
        </button>
      ))}
    </div>
  )
}
