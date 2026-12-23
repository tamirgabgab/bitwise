import { useEffect, useRef, useState } from 'react'
import { MAX_TEXT, TEXT_SIZES, TEXT_TYPE, UNIT, canvasHooks, textStyleOf, useEditor, worldToScreen } from '../editor/index.ts'
import { t } from '../i18n/index.ts'

/** The text label being written in place, and what it said when the writing began. */
interface Writing {
  readonly id: string
  readonly before: string
}

/**
 * Writing a text label in place: a double-click on it opens a field over it
 * on the canvas, in its own size and weight. Enter or leaving the field
 * keeps what was typed, as one edit; Escape puts the writing back. Moving
 * the view, opening another circuit or undoing ends it the same way.
 */
export function InlineText() {
  const [writing, setWriting] = useState<Writing | null>(null)
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLInputElement>(null)
  // Set once the writing is kept or put back, so the blur that follows does nothing more.
  const done = useRef(false)
  const part = useEditor((state) => (writing ? state.doc.components[writing.id] : undefined))
  const view = useEditor((state) => state.view)

  useEffect(() => {
    canvasHooks.editText = (id) => {
      const component = useEditor.getState().doc.components[id]
      if (component?.type !== TEXT_TYPE) return
      done.current = false
      setWriting({ id, before: component.text ?? '' })
      setDraft(component.text ?? '')
    }
    return () => {
      canvasHooks.editText = null
    }
  }, [])

  useEffect(() => {
    if (!writing) return
    field.current?.focus()
    field.current?.select()
  }, [writing])

  // The drawing changed under the field (another circuit, an undo, the part gone): stop writing.
  useEffect(() => {
    if (!writing) return
    const { active, epoch } = useEditor.getState()
    return useEditor.subscribe((state) => {
      if (state.active !== active || state.epoch !== epoch || !state.doc.components[writing.id]) setWriting(null)
    })
  }, [writing])

  if (!writing || !part) return null

  /** Ends the writing, keeping what was typed or not. */
  const finish = (kept: boolean): void => {
    if (done.current) return
    done.current = true
    if (kept && draft !== writing.before) useEditor.getState().setText(writing.id, draft)
    setWriting(null)
    // Back to the canvas, so its keys work again.
    document.querySelector<HTMLCanvasElement>('canvas.canvas')?.focus()
  }
  const { size, bold, align, color } = textStyleOf(part.params)
  const at = worldToScreen(view, part.pos)
  const pixels = TEXT_SIZES[size] * UNIT * view.zoom
  // The canvas never turns, so writing that starts or ends on its point does so on the screen's own side.
  const shift = align === 'left' ? '-0.25em' : align === 'right' ? 'calc(-100% + 0.25em)' : '-50%'

  return (
    <input
      ref={field}
      className="inline-text"
      aria-label={t('Text')}
      value={draft}
      maxLength={MAX_TEXT}
      spellCheck={false}
      autoComplete="off"
      dir="auto"
      style={{
        left: at.x,
        top: at.y,
        fontSize: `${pixels}px`,
        fontWeight: bold ? 700 : 600,
        width: `${Math.max(4, [...draft].length + 2)}ch`,
        transform: `translate(${shift}, -50%)`,
        textAlign: align,
        ...(color > 0 ? { color: `var(--lamp-${color})` } : {}),
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.code === 'Enter' || event.code === 'NumpadEnter') {
          event.preventDefault()
          finish(true)
        } else if (event.code === 'Escape') {
          event.preventDefault()
          finish(false)
        }
      }}
    />
  )
}
