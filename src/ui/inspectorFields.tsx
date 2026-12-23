import { useEffect, useId, useRef, useState } from 'react'
import {
  MAX_LABEL,
  MAX_TEXT,
  NET_TYPE,
  isSwitchKey,
  keyName,
  readPart,
  setSwitch,
  signalText,
  switchValue,
  useEditor,
  useTapConnect,
  useSim,
} from '../editor/index.ts'
import type { Machine } from '../editor/index.ts'
import { CloseIcon } from './icons.tsx'
import { t } from '../i18n/index.ts'
import { portLabel } from './probeText.ts'

/** A parameter that picks one of a few ways, by its number. */
export function ChoiceField(props: {
  label: string
  options: readonly string[]
  value: number
  onSet(next: number): void
  /** The parts it stands for differ: nothing is chosen until one is picked. */
  mixed?: boolean
}) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{t(props.label)}</label>
      <select
        id={id}
        value={props.mixed ? '' : props.value}
        onChange={(event) => event.target.value !== '' && props.onSet(Number(event.target.value))}
      >
        {props.mixed && (
          <option value="" disabled>
            {t('Mixed')}
          </option>
        )}
        {props.options.map((option, index) => (
          <option key={option} value={index}>
            {t(option)}
          </option>
        ))}
      </select>
    </div>
  )
}

interface NameFieldProps {
  id: string
  type: string
  label: string
  /** The field holds the writing of a text label or a frame's title, not the name of a part. */
  writing?: boolean
  /** What the field is called, when not "Text" or "Name". */
  caption?: string
}

/**
 * The name of a switch or an output, or the writing of a text label. It is
 * typed freely and becomes an edit, one step of undo, when the user is done
 * with the field.
 */
export function NameField({ id, type, label, writing = false, caption }: NameFieldProps) {
  const [draft, setDraft] = useState(label)
  const latest = useRef(label)
  // What the field showed when it opened: the name or writing as the drawing had it.
  const shown = useRef(label)
  const fieldId = useId()

  const save = (text: string): void => {
    const state = useEditor.getState()
    if (writing) state.setText(id, text)
    else state.setLabel(id, text)
  }
  const commit = (text: string): void => {
    // A net label keeps its name: a blank one is refused, so show the old one.
    if (type === NET_TYPE && text.trim() === '') {
      setDraft(label)
      latest.current = label
      return
    }
    latest.current = text
    save(text)
  }

  // The canvas can take the selection away without the field losing focus
  // first. What was typed is kept, unless the part is no longer the same one.
  // Nothing typed, nothing kept: the field also closes when the name changes
  // elsewhere (an undo, writing on the canvas), and must not put the old one back.
  useEffect(() => {
    const { active, epoch } = useEditor.getState()
    return () => {
      const state = useEditor.getState()
      if (latest.current === shown.current) return
      if (state.active !== active || state.epoch !== epoch) return
      if (state.doc.components[id]?.type !== type) return
      if (writing) state.setText(id, latest.current)
      else state.setLabel(id, latest.current)
    }
  }, [id, type, writing])

  return (
    <div className="field">
      <label htmlFor={fieldId}>{caption ?? (writing ? t('Text') : t('Name'))}</label>
      <input
        id={fieldId}
        data-name-field=""
        value={draft}
        maxLength={writing ? MAX_TEXT : MAX_LABEL}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setDraft(event.target.value)
          latest.current = event.target.value
        }}
        onBlur={() => commit(draft)}
        onKeyDown={(event) => {
          if (event.code === 'Enter' || event.code === 'NumpadEnter') {
            commit(draft)
          } else if (event.code === 'Escape') {
            setDraft(label)
            latest.current = label
          }
        }}
      />
    </div>
  )
}

interface KeyFieldProps {
  id: string
  code: string | undefined
}

/**
 * The keyboard key that works a switch or a push button. Pressing the field
 * and then a key sets it.
 */
export function KeyField({ id, code }: KeyFieldProps) {
  const [listening, setListening] = useState(false)
  const [refused, setRefused] = useState(false)
  const { setKey } = useEditor.getState()

  return (
    <>
      <div className="field">
        <span className="field-label">{t('Key')}</span>
        <button
          type="button"
          className="button key-button"
          aria-label={
            listening
              ? t('Press a letter or a digit')
              : code
                ? t('Key {key}. Press to change it', { key: keyName(code) })
                : t('No key. Press to choose one')
          }
          onClick={() => {
            setListening(!listening)
            setRefused(false)
          }}
          onBlur={() => setListening(false)}
          onKeyDown={(event) => {
            if (!listening) return
            // The key is for this field, not a shortcut of the canvas.
            event.stopPropagation()
            if (event.code === 'Tab') return
            event.preventDefault()
            if (event.code === 'Escape') {
              setListening(false)
            } else if (isSwitchKey(event.code)) {
              setKey(id, event.code)
              setListening(false)
              setRefused(false)
            } else if (!/^(Shift|Control|Alt|Meta)/.test(event.code)) {
              setRefused(true)
            }
          }}
        >
          {listening ? t('Press a key') : code ? keyName(code) : t('Choose')}
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('Remove the key')}
          title={t('Remove the key')}
          disabled={!code}
          onClick={() => setKey(id, null)}
        >
          <CloseIcon />
        </button>
      </div>
      {refused && <p className="note">{t('Use a letter or a digit. R is taken: it rotates.')}</p>}
    </>
  )
}

/**
 * The value of a switch on a bus, typed as digits. Clicking the switch only
 * goes one number up or down, which is a long way on a wide bus.
 */
export function BusValueField({ id, width }: { id: string; width: number }) {
  // The simulator moving is what changes the value.
  useSim((state) => state.revision)
  useSim((state) => state.pokes)
  const shown = String(switchValue(id) ?? '')
  const [draft, setDraft] = useState<string | null>(null)
  const [refused, setRefused] = useState(false)
  const fieldId = useId()

  const commit = (): void => {
    if (draft === null) return
    const text = draft.trim().toUpperCase()
    setRefused(text !== '' && !setSwitch(id, text))
    setDraft(null)
  }

  return (
    <>
      <div className="field">
        <label htmlFor={fieldId}>{t('Value')}</label>
        <input
          id={fieldId}
          value={draft ?? shown}
          maxLength={width}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setDraft(event.target.value)
            setRefused(false)
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.code === 'Enter' || event.code === 'NumpadEnter') commit()
            else if (event.code === 'Escape') setDraft(null)
          }}
        />
      </div>
      {refused && <p className="note">{t('Use up to {width} digits of this radix.', { width })}</p>}
    </>
  )
}

/** The name a state machine gives one of its pins, if it names it. */
function machinePinName(machine: Machine | undefined, port: string): string | undefined {
  const numbered = machine ? /^(in|out)(\d)$/.exec(port) : null
  if (!machine || !numbered) return undefined
  return (numbered[1] === 'in' ? machine.inputs : machine.outputs)[Number(numbered[2])]
}

/**
 * What a part carries right now: the value a memory part keeps, then every
 * pin, inputs first. It follows the simulation as it runs.
 */
export function PartValues({ id }: { id: string }) {
  const settings = useEditor((state) => state.settings)
  const machine = useEditor((state) => state.doc.components[id]?.machine)
  useSim((state) => state.revision)
  const reading = readPart(id)
  if (!reading || reading.pins.length === 0) return null
  const pins = [
    ...reading.pins.filter((pin) => pin.direction === 'in'),
    ...reading.pins.filter((pin) => pin.direction === 'out'),
  ]
  return (
    <section className="part-values" aria-label={t('Values now')}>
      {reading.stored && (
        <p className="wire-reading">
          {machine ? (
            <>
              <span>{t('in state')}</span>
              <span className="wire-value">{machine.states[reading.stored[0]]?.name ?? '?'}</span>
            </>
          ) : (
            <>
              <span className="wire-value">{signalText(reading.stored, settings)}</span>
              <span>{t('kept inside')}</span>
            </>
          )}
        </p>
      )}
      <ul className="probe-pins">
        {pins.map((pin) => (
          <li key={pin.port}>
            <span>
              {pin.direction === 'in' ? '\u2192 ' : '\u2190 '}
              {machinePinName(machine, pin.port) ?? portLabel(pin.port)}
            </span>
            <span className="probe-pin-value">{signalText(pin.signal, settings)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Turns the cone of influence of the selection on and off, as the command does. */
export function ConeCheck() {
  const shown = useSim((state) => state.coneShown)
  return (
    <label className="check" title={t('Light up what this drives and fade what has nothing to do with it')}>
      <input type="checkbox" checked={shown} onChange={() => useSim.getState().setConeShown(!shown)} />
      {t('Show the cone of influence')}
    </label>
  )
}

/** Starts connecting a part by taps: the next part tapped is the other end (`tapConnect.ts`). */
export function ConnectButton({ id }: { id: string }) {
  return (
    <button
      type="button"
      className="button connect-button"
      title={t('Connect this part: then tap the part to connect it to')}
      onClick={(event) => {
        // On a phone the button sits on the head of the sheet, which opens on a tap.
        event.stopPropagation()
        useTapConnect.getState().arm({ kind: 'part', id })
      }}
    >
      {t('Connect')}
    </button>
  )
}
