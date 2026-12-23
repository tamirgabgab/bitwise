import { useEffect, useRef } from 'react'
import { CheckIcon } from './icons.tsx'
import { Keys } from './Keys.tsx'
import { chromeLength, uiZoom } from './uiSize.ts'

/** A row of a menu at the pointer. */
export interface MenuRow {
  readonly name: string
  readonly keys?: string
  readonly run: () => void
  /** Leaves the menu open: a row that turns its page. */
  readonly stay?: boolean
  /** Set for one of a set of choices: whether it is the one in effect. */
  readonly checked?: boolean
}

/** How wide a menu at the pointer is drawn, in the chrome's pixels (`.part-menu`). */
const MENU_WIDTH = 240
/** How tall a row is at most, a finger's row, to keep the menu on the screen. */
const ROW_HEIGHT = 40

/**
 * A menu beside the pointer: what a right-click or a resting finger offers
 * on the canvas. It takes the focus, walks its rows with the arrow keys and
 * closes on Escape, a press elsewhere, a change of the window's size or a
 * row that does not keep it open. `page` names the set of rows on show, so
 * the focus goes back to the first row when it turns.
 */
export function ContextMenu({
  x,
  y,
  label,
  page,
  rows,
  onClose,
}: {
  x: number
  y: number
  label: string
  page: string
  rows: readonly MenuRow[]
  onClose: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus()
  }, [x, y, page])

  useEffect(() => {
    const shut = (): void => close.current()
    const onPointer = (event: PointerEvent): void => {
      if (!menu.current?.contains(event.target as Node)) shut()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.code === 'Escape') shut()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', shut)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', shut)
    }
  }, [])

  // On the screen, beside the pointer: never off its edge. The menu is
  // magnified with the chrome, so a place on the screen is divided by the zoom.
  const zoom = uiZoom()
  const left = chromeLength(Math.max(8, Math.min(x, window.innerWidth - 8 - MENU_WIDTH * zoom)))
  const top = chromeLength(Math.max(8, Math.min(y, window.innerHeight - (ROW_HEIGHT * rows.length + 16) * zoom)))

  return (
    <div
      ref={menu}
      className="menu part-menu"
      role="menu"
      aria-label={label}
      style={{ left, top }}
      onKeyDown={(event) => {
        const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])]
        const at = items.indexOf(document.activeElement as HTMLElement)
        const by = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0
        if (by === 0) return
        event.preventDefault()
        items[(at + by + items.length) % items.length]?.focus()
      }}
    >
      {rows.map((row) => (
        <button
          key={row.name}
          type="button"
          role={row.checked === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={row.checked}
          className="menu-item"
          onClick={() => {
            if (!row.stay) close.current()
            row.run()
          }}
        >
          <span className="menu-text">
            <span className="menu-name">{row.name}</span>
          </span>
          {row.keys && <Keys combo={row.keys} />}
          {row.checked && (
            <span className="menu-check">
              <CheckIcon />
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
