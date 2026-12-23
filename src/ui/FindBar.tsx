import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { canvasRuntime, findParts, useEditor, useFindMarks } from '../editor/index.ts'
import type { FindMatch } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { CloseIcon, DownIcon, SearchIcon, UpIcon } from './icons.tsx'
import { partTypeWords } from './parts.ts'

/** What the bar says about what it found. */
function status(matches: readonly FindMatch[], current: number | null, active: string): string {
  if (matches.length === 0) return t('Nothing found')
  if (current !== null) return t('{index} of {count}', { index: current + 1, count: matches.length })
  const elsewhere = matches.filter((match) => match.circuit !== active).length
  if (elsewhere === 0) return matches.length === 1 ? t('One found') : t('{count} found', { count: matches.length })
  return t('{count} found, {elsewhere} in other circuits', { count: matches.length, elsewhere })
}

/**
 * Selects a part found, opening its circuit first if it is another, and
 * glides the view to it. The glide waits two frames: a selection opens the
 * inspector beside the canvas, and the canvas keeps its drawing in sight as
 * it narrows, which would stop a glide begun before.
 */
function goTo(match: FindMatch): void {
  const editor = useEditor.getState()
  if (match.circuit !== editor.active) editor.selectCircuit(match.circuit)
  useEditor.getState().setSelection([match.part])
  const later = globalThis.requestAnimationFrame ?? ((run: () => void) => setTimeout(run, 16))
  later(() => later(() => canvasRuntime.current?.zoomToSelection()))
}

/**
 * The search bar over the canvas (Ctrl+F): finds parts in every circuit of
 * the project by name, type or label (`find.ts`). Enter goes to the next
 * one, Shift+Enter to the one before; each is selected and the view glides
 * to it. The others found in the open circuit are ringed while it is open.
 */
export function FindBar() {
  const finding = useChrome((state) => state.finding)
  const asked = useChrome((state) => state.findAsked)
  const query = useChrome((state) => state.findQuery)
  const circuits = useEditor((state) => state.circuits)
  const order = useEditor((state) => state.order)
  const active = useEditor((state) => state.active)
  const [current, setCurrent] = useState<number | null>(null)
  // The circuit the walk through the matches started in, which leads the
  // list until the query changes, so going to another circuit keeps the order.
  const [origin, setOrigin] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)

  const first = origin !== null && Object.hasOwn(circuits, origin) ? origin : active
  const matches = useMemo(
    () => (finding ? findParts({ circuits, order, active: first }, query, partTypeWords) : []),
    [finding, circuits, order, first, query],
  )
  // A match the user went to stays current while it is still found.
  const shown = current !== null && current < matches.length ? current : null

  useEffect(() => {
    if (!finding) return
    field.current?.focus()
    field.current?.select()
  }, [finding, asked])

  useEffect(() => {
    const parts = new Set(matches.filter((match) => match.circuit === active).map((match) => match.part))
    useFindMarks.setState({ circuit: finding ? active : null, parts })
  }, [finding, matches, active])

  useEffect(() => () => useFindMarks.setState({ circuit: null, parts: new Set() }), [])

  if (!finding) return null

  const step = (by: 1 | -1): void => {
    if (matches.length === 0) return
    const next = shown === null ? (by === 1 ? 0 : matches.length - 1) : (shown + by + matches.length) % matches.length
    if (shown === null) setOrigin(first)
    setCurrent(next)
    goTo(matches[next])
  }

  const close = (): void => {
    useChrome.getState().closeFind()
    setCurrent(null)
    setOrigin(null)
    document.querySelector<HTMLCanvasElement>('canvas.canvas')?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  return (
    <div className="find-bar" role="search" aria-label={t('Find in the project')}>
      <SearchIcon />
      <input
        ref={field}
        className="find-input"
        type="search"
        aria-label={t('Find in the project')}
        placeholder={t('Name, type or label')}
        value={query}
        onChange={(event) => {
          useChrome.getState().setFindQuery(event.target.value)
          setCurrent(null)
          setOrigin(null)
        }}
        onKeyDown={onKeyDown}
      />
      {query.trim() !== '' && (
        <span className="find-status" aria-live="polite">
          {status(matches, shown, active)}
        </span>
      )}
      <button
        type="button"
        className="tool"
        aria-label={t('Previous match')}
        aria-keyshortcuts="Shift+Enter"
        title={`${t('Previous match')} (Shift+Enter)`}
        disabled={matches.length === 0}
        onClick={() => step(-1)}
      >
        <UpIcon />
      </button>
      <button
        type="button"
        className="tool"
        aria-label={t('Next match')}
        aria-keyshortcuts="Enter"
        title={`${t('Next match')} (Enter)`}
        disabled={matches.length === 0}
        onClick={() => step(1)}
      >
        <DownIcon />
      </button>
      <button type="button" className="tool" aria-label={t('Close the search')} title={t('Close the search')} onClick={close}>
        <CloseIcon />
      </button>
    </div>
  )
}
