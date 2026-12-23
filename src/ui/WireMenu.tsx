import { useEffect, useState } from 'react'
import {
  bendChain,
  busFormatName,
  busFormatsFor,
  canvasHooks,
  colorAt,
  describeNode,
  formatAt,
  isMetered,
  isWatched,
  toggleMeter,
  toggleWatch,
  useEditor,
  useSim,
} from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { ContextMenu } from './ContextMenu.tsx'
import type { MenuRow } from './ContextMenu.tsx'
import { NET_COLOR_NAMES } from './netColorNames.ts'

interface Place {
  readonly wire: string
  readonly x: number
  readonly y: number
}

/** Which rows the menu shows: what can be done, or the choices of one of them. */
type Page = 'actions' | 'color' | 'format'

/**
 * What can be done to a wire, at the pointer: a right-click on it, or a
 * finger resting on it. It holds what the wire's panel holds that is one
 * choice away (watching it, its color, how a bus is written, its route) and
 * taking it away. The canvas asks for it through `canvasHooks`.
 */
export function WireMenu() {
  const [place, setPlace] = useState<Place | null>(null)
  const [page, setPage] = useState<Page>('actions')

  useEffect(() => {
    canvasHooks.wireMenu = (wire, x, y) => {
      setPage('actions')
      setPlace({ wire, x, y })
    }
    return () => {
      canvasHooks.wireMenu = null
    }
  }, [])

  if (!place) return null
  const editor = useEditor.getState()
  const { doc, settings } = editor
  const wire = doc.wires[place.wire]
  if (!wire) return null
  const terminal = wire.from
  const back: MenuRow = { name: t('Back'), run: () => setPage('actions'), stay: true }
  const bus = describeNode(terminal).signal.length > 1
  const bent = (bendChain(doc, wire.id)?.junctions.length ?? 0) > 0

  let rows: readonly MenuRow[]
  let label: string
  if (page === 'color') {
    const color = colorAt(doc, terminal)
    label = t('Net color')
    rows = [
      back,
      ...NET_COLOR_NAMES.map(
        (name, index): MenuRow => ({
          name: t(name),
          checked: color === index,
          run: () => useEditor.getState().setNetColor(terminal, index),
        }),
      ),
    ]
  } else if (page === 'format') {
    const format = formatAt(doc, terminal)
    label = t('Write it as')
    rows = [
      back,
      ...busFormatsFor(settings.radix).map(
        (choice): MenuRow => ({
          name: busFormatName(choice, settings.radix),
          checked: format === choice,
          run: () => useEditor.getState().setBusFormat(terminal, choice),
        }),
      ),
    ]
  } else {
    label = t('Wire')
    rows = [
      {
        name: isWatched(terminal) ? t('Hide from the timing diagram') : t('Show in the timing diagram'),
        run: () => {
          if (toggleWatch(terminal)) useSim.getState().setScopeOpen(true)
        },
      },
      {
        name: isMetered(terminal) ? t('Take off the meter board') : t('Pin to the meter board'),
        run: () => toggleMeter(terminal),
      },
      { name: t('Net color…'), run: () => setPage('color'), stay: true },
      ...(bus ? [{ name: t('Write it as…'), run: () => setPage('format'), stay: true }] : []),
      ...(bent ? [{ name: t('Automatic route'), run: () => useEditor.getState().unbendWire(wire.id) }] : []),
      { name: t('Disconnect'), keys: 'Delete', run: () => useEditor.getState().disconnect(wire.id) },
    ]
  }

  return (
    <ContextMenu
      x={place.x}
      y={place.y}
      label={label}
      page={page}
      rows={rows}
      onClose={() => setPlace(null)}
    />
  )
}
