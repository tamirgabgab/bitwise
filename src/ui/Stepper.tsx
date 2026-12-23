import { useId, useState } from 'react'
import { ZoomInIcon, ZoomOutIcon } from './icons.tsx'
import { t } from '../i18n/index.ts'
import { readWholeNumber } from './wholeNumber.ts'

interface StepperProps {
  label: string
  /** Shown when the label is hovered. */
  title?: string
  value: number
  min: number
  max: number
  /** Gets a value already inside the range. */
  onSet(next: number): void
  /** The value written in the radix's own way; such a value is not typed. */
  shown?: string
  /**
   * The parts it stands for hold different values: the field is empty and
   * any value set is given to all, even one equal to `value`.
   */
  mixed?: boolean
}

/**
 * A number with a button on each side. Unless it is a digit of the radix,
 * the number itself is a field: a value typed there takes effect on Enter or
 * when the field is left, and one outside the range is refused with a note
 * that names the range.
 */
export function Stepper({ label, title, value, min, max, onSet, shown, mixed = false }: StepperProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const noteId = useId()
  const set = (next: number): void => {
    setDraft(null)
    setError(null)
    // A value left over from a larger radix can sit above the range.
    const clamped = Math.min(max, Math.max(min, next))
    if (mixed || clamped !== value) onSet(clamped)
  }
  /** Takes what was typed. Returns whether it was taken. */
  const commit = (): boolean => {
    if (draft === null) return true
    const read = readWholeNumber(draft, min, max)
    if (!read.ok) {
      setError(read.message)
      return false
    }
    set(read.value)
    return true
  }
  const cancel = (): void => {
    setDraft(null)
    setError(null)
  }

  return (
    <>
      <div className="stepper" role="group" aria-label={label}>
        <span className="stepper-label" title={title}>
          {label}
        </span>
        <button
          type="button"
          className="tool"
          aria-label={t('{label}: lower', { label })}
          title={t('{label}: lower', { label })}
          disabled={value <= min}
          onClick={() => set(value - 1)}
        >
          <ZoomOutIcon />
        </button>
        {shown === undefined ? (
          <input
            className="stepper-value stepper-input"
            aria-label={label}
            aria-invalid={error !== null}
            aria-describedby={error !== null ? noteId : undefined}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            value={draft ?? (mixed ? '' : String(value))}
            placeholder={mixed ? t('Mixed') : undefined}
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              const text = event.target.value
              setDraft(text)
              // Once the note is up, it goes the moment the value is right.
              if (error !== null && readWholeNumber(text, min, max).ok) setError(null)
            }}
            onBlur={() => {
              // A refused value is not kept in the field; the note stays to say why.
              if (!commit()) setDraft(null)
            }}
            onKeyDown={(event) => {
              if (event.code === 'Enter' || event.code === 'NumpadEnter') {
                event.preventDefault()
                commit()
              } else if (event.code === 'Escape') {
                cancel()
              } else if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
                event.preventDefault()
                set(value + (event.code === 'ArrowUp' ? 1 : -1))
              }
            }}
          />
        ) : (
          <output className="stepper-value" aria-live="polite">
            {mixed ? '—' : shown}
          </output>
        )}
        <button
          type="button"
          className="tool"
          aria-label={t('{label}: higher', { label })}
          title={t('{label}: higher', { label })}
          disabled={value >= max}
          onClick={() => set(value + 1)}
        >
          <ZoomInIcon />
        </button>
      </div>
      {error !== null && (
        <p className="note stepper-error" id={noteId} role="alert">
          {error}
        </p>
      )}
    </>
  )
}
