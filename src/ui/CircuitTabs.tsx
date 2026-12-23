import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { MAX_CIRCUIT_NAME, useEditor, usersOf } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { ContextMenu } from './ContextMenu.tsx'
import type { MenuRow } from './ContextMenu.tsx'
import { ask } from './dialogs.ts'
import { CloseIcon, PlusIcon } from './icons.tsx'
import { NameInput } from './NameInput.tsx'
import { PREVIEW_DELAY, TabPreview } from './TabPreview.tsx'
import { toast } from './toasts.ts'

/** How far, in px, a mouse moves a tab before it is a drag and not a click. */
const DRAG_SLOP = 6
/** How long, in ms, a finger rests on a tab to open its menu. */
const TAB_LONG_PRESS = 500

/** Where a tab's menu is open: for which circuit, at which point of the window. */
interface TabMenuPlace {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly page: 'actions' | 'users'
}

/** A tab being dragged by the mouse: where the press began, and whether it moved enough. */
interface TabDrag {
  readonly id: string
  readonly pointer: number
  readonly startX: number
  moved: boolean
}

/** "A", "A and B", "A, B and C". */
function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return t('{list} and {last}', {
    list: names.slice(0, -1).join(', '),
    last: names[names.length - 1],
  })
}

let measure: CanvasRenderingContext2D | null | undefined

/**
 * How wide `text` is in the face of the tabs, in px, so the field that
 * renames a tab is as wide as the name it replaces.
 */
function tabTextWidth(text: string): number {
  measure ??= document.createElement('canvas').getContext('2d')
  const sample = document.querySelector('.tab-name, .tab-input')
  if (!measure || !sample) return text.length * 8
  measure.font = getComputedStyle(sample).font
  return Math.ceil(measure.measureText(text).width)
}

/** Deletes a circuit, after asking if anything would be lost with it. */
async function deleteCircuit(id: string): Promise<void> {
  const { circuits } = useEditor.getState()
  const circuit = circuits[id]
  const users = usersOf(circuits, id).map((user) => t('“{name}”', { name: circuits[user].name }))
  const hasParts = Object.keys(circuit.doc.components).length > 0
  if (hasParts || users.length > 0) {
    const gone = t('The circuit and everything drawn in it will be gone. This cannot be undone.')
    const used = t('It is used in {circuits}. Those parts are removed with it.', {
      circuits: listOf(users),
    })
    const agreed = await ask({
      title: t('Delete “{name}”?', { name: circuit.name }),
      // One paragraph per line.
      body: users.length > 0 ? `${gone}\n${used}` : gone,
      confirm: t('Delete circuit'),
      cancel: t('Keep it'),
      danger: true,
    })
    if (!agreed) return
  }
  useEditor.getState().removeCircuit(id)
}

/** Copies a circuit as a new tab after it, or says why it cannot. */
function duplicateCircuit(id: string): void {
  const done = useEditor.getState().duplicateCircuit(id)
  if ('problem' in done) toast(done.problem)
}

/**
 * One tab for every circuit of the project. The open one can be renamed in
 * place and deleted; the button at the end adds a circuit. A right-click, a
 * resting finger or the menu key opens a tab's menu, and the mouse drags a
 * tab to another place.
 */
export function CircuitTabs() {
  const order = useEditor((state) => state.order)
  const circuits = useEditor((state) => state.circuits)
  const active = useEditor((state) => state.active)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [menu, setMenu] = useState<TabMenuPlace | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const drag = useRef<TabDrag | null>(null)
  const press = useRef<number | undefined>(undefined)
  const bar = useRef<HTMLElement>(null)
  // The picture of a circuit whose tab the mouse rests on (`TabPreview.tsx`).
  const [preview, setPreview] = useState<{ id: string; under: DOMRect } | null>(null)
  const resting = useRef<number | undefined>(undefined)
  const { selectCircuit, renameCircuit, addCircuit, moveCircuit } = useEditor.getState()

  useEffect(
    () => () => {
      window.clearTimeout(press.current)
      window.clearTimeout(resting.current)
    },
    [],
  )

  const hidePreview = (): void => {
    window.clearTimeout(resting.current)
    setPreview(null)
  }

  /** The mouse came onto a tab: once it rests there, show what that circuit holds. */
  const restOn = (event: ReactPointerEvent<HTMLButtonElement>, id: string): void => {
    window.clearTimeout(resting.current)
    if (event.pointerType !== 'mouse' || id === useEditor.getState().active) return
    const tab = event.currentTarget
    resting.current = window.setTimeout(() => {
      if (drag.current || !tab.isConnected) return
      setPreview({ id, under: tab.getBoundingClientRect() })
    }, PREVIEW_DELAY)
  }

  // Opening a circuit, or its menu, puts the picture away.
  useEffect(hidePreview, [active, menu])

  // The open tab stays in sight when there are more tabs than room.
  useEffect(() => {
    bar.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const focusTab = (id: string | undefined): void => {
    if (id === undefined) return
    bar.current?.querySelector<HTMLElement>(`[data-circuit="${id}"]`)?.focus()
  }

  const openMenu = (id: string, x: number, y: number): void => {
    window.clearTimeout(press.current)
    setMenu({ id, x, y, page: 'actions' })
  }

  /** The menu at the tab's lower corner, for the keyboard. */
  const openMenuAtTab = (id: string): void => {
    const box = bar.current?.querySelector(`[data-circuit="${id}"]`)?.getBoundingClientRect()
    if (box) openMenu(id, box.left, box.bottom)
  }

  // The tabs run right to left in a right-to-left page, so "left" and "right" follow the screen.
  const rtl = () => getComputedStyle(bar.current ?? document.documentElement).direction === 'rtl'

  const menuRows = (place: TabMenuPlace): readonly MenuRow[] => {
    const { id } = place
    const index = order.indexOf(id)
    const users = usersOf(circuits, id)
    if (place.page === 'users') {
      return [
        ...users.map((user) => ({ name: circuits[user].name, run: () => selectCircuit(user) })),
        { name: t('Back'), run: () => setMenu({ ...place, page: 'actions' }), stay: true },
      ]
    }
    const earlier = { name: rtl() ? t('Move right') : t('Move left'), run: () => moveCircuit(id, index - 1) }
    const later = { name: rtl() ? t('Move left') : t('Move right'), run: () => moveCircuit(id, index + 1) }
    // In the order they sit on the screen: the left one first.
    const moves = rtl() ? [later, earlier] : [earlier, later]
    const canMove = (row: MenuRow): boolean => (row === earlier ? index > 0 : index < order.length - 1)
    return [
      ...(id === active ? [] : [{ name: t('Open'), run: () => selectCircuit(id) }]),
      {
        name: t('Rename'),
        keys: 'F2',
        run: () => {
          selectCircuit(id)
          setRenaming(id)
        },
      },
      { name: t('Duplicate circuit'), run: () => duplicateCircuit(id) },
      ...moves.filter(canMove),
      ...(users.length > 0
        ? [
            {
              name:
                users.length === 1
                  ? t('Used in one circuit')
                  : t('Used in {count} circuits', { count: users.length }),
              run: () => setMenu({ ...place, page: 'users' }),
              stay: true,
            },
          ]
        : []),
      ...(order.length > 1 ? [{ name: t('Delete circuit'), run: () => void deleteCircuit(id) }] : []),
    ]
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string): void => {
    hidePreview()
    if (event.pointerType === 'touch') {
      // A finger swipes the bar; one that rests opens the tab's menu.
      const { clientX, clientY } = event
      window.clearTimeout(press.current)
      press.current = window.setTimeout(() => openMenu(id, clientX, clientY), TAB_LONG_PRESS)
      return
    }
    if (event.button !== 0 || order.length < 2) return
    drag.current = { id, pointer: event.pointerId, startX: event.clientX, moved: false }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.pointerType === 'touch') {
      window.clearTimeout(press.current)
      return
    }
    const held = drag.current
    if (!held || held.pointer !== event.pointerId) return
    if (!held.moved) {
      if (Math.abs(event.clientX - held.startX) < DRAG_SLOP) return
      held.moved = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setDragging(held.id)
    }
    // The tab takes the place of the one under the pointer, past its middle.
    const tabs = [...(bar.current?.querySelectorAll<HTMLElement>('.tab') ?? [])]
    const from = order.indexOf(held.id)
    const under = tabs.findIndex((tab) => {
      const box = tab.getBoundingClientRect()
      return event.clientX >= box.left && event.clientX <= box.right
    })
    if (under < 0 || under === from) return
    const box = tabs[under].getBoundingClientRect()
    const middle = box.left + box.width / 2
    // Toward the end of the order: past the middle in the way the tabs run.
    const forward = under > from
    const towardEnd = rtl() ? event.clientX < middle : event.clientX > middle
    if (forward === towardEnd) moveCircuit(held.id, under)
  }

  const endPress = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    window.clearTimeout(press.current)
    const held = drag.current
    if (!held || held.pointer !== event.pointerId) return
    drag.current = null
    if (held.moved) {
      setDragging(null)
      // The click that ends a drag does not also open the tab.
      const swallow = (click: MouseEvent): void => click.stopPropagation()
      window.addEventListener('click', swallow, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
    }
  }

  const onKey = (event: ReactKeyboardEvent, id: string): void => {
    const index = order.indexOf(id)
    if (event.code === 'ContextMenu' || (event.shiftKey && event.code === 'F10')) {
      event.preventDefault()
      openMenuAtTab(id)
    } else if (event.code === 'F2') {
      event.preventDefault()
      selectCircuit(id)
      setRenaming(id)
    } else if (event.code === 'ArrowRight') {
      focusTab(order[index + 1])
    } else if (event.code === 'ArrowLeft') {
      focusTab(order[index - 1])
    }
  }

  return (
    <nav ref={bar} className="tabs" aria-label={t('Circuits')}>
      {order.map((id) => {
        const { name } = circuits[id]
        const open = id === active
        return (
          <div
            key={id}
            className={['tab', open ? 'tab-open' : '', dragging === id ? 'tab-dragging' : ''].filter(Boolean).join(' ')}
          >
            {renaming === id ? (
              <NameInput
                name={name}
                label={t('Circuit name')}
                maxLength={MAX_CIRCUIT_NAME}
                className="tab-input"
                // As wide as the name, so the tab keeps its size while typing starts.
                style={(draft) => ({ width: `${Math.max(tabTextWidth(draft), 24)}px` })}
                onDone={(next) => {
                  setRenaming(null)
                  if (next !== null) renameCircuit(id, next)
                  // Typing took the focus; give it back to the tab.
                  requestAnimationFrame(() => focusTab(id))
                }}
              />
            ) : (
              <button
                type="button"
                className="tab-name"
                data-circuit={id}
                aria-current={open ? 'page' : undefined}
                aria-keyshortcuts="F2"
                aria-haspopup="menu"
                title={
                  open
                    ? t('{name}. Double-click or press F2 to rename', { name })
                    : t('Open {name}', { name })
                }
                onClick={() => selectCircuit(id)}
                onDoubleClick={() => setRenaming(id)}
                onKeyDown={(event) => onKey(event, id)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  openMenu(id, event.clientX, event.clientY)
                }}
                onPointerDown={(event) => onPointerDown(event, id)}
                onPointerEnter={(event) => restOn(event, id)}
                onPointerLeave={hidePreview}
                onPointerMove={onPointerMove}
                onPointerUp={endPress}
                onPointerCancel={endPress}
              >
                {name}
              </button>
            )}
            {/* Kept, hidden, while renaming, so the tabs after it do not move. */}
            {open && order.length > 1 && (
              <button
                type="button"
                className="tab-close"
                style={renaming === id ? { visibility: 'hidden' } : undefined}
                tabIndex={renaming === id ? -1 : undefined}
                aria-label={t('Delete circuit {name}', { name })}
                title={t('Delete {name}', { name })}
                onClick={() => void deleteCircuit(id)}
              >
                <CloseIcon />
              </button>
            )}
          </div>
        )
      })}
      <button
        type="button"
        className="tool tab-add"
        aria-label={t('Add a circuit')}
        title={t('Add a circuit')}
        onClick={() => setRenaming(addCircuit())}
      >
        <PlusIcon />
      </button>
      {preview && preview.id !== active && !dragging && <TabPreview id={preview.id} under={preview.under} />}
      {menu && Object.hasOwn(circuits, menu.id) && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={t('Circuit {name}', { name: circuits[menu.id].name })}
          page={menu.page}
          rows={menuRows(menu)}
          onClose={() => {
            setMenu(null)
            focusTab(menu.id)
          }}
        />
      )}
    </nav>
  )
}
