import { useId, useState } from 'react'
import { formatSignal } from '../core/index.ts'
import {
  breakpointOn,
  busFormatName,
  colorAt,
  busFormatsFor,
  describeNode,
  formatAt,
  isMetered,
  isWatched,
  readBusValue,
  setBreakpoint,
  signalText,
  toggleMeter,
  toggleWatch,
  bendChain,
  useEditor,
  useSim,
  valueText,
} from '../editor/index.ts'
import type { BreakWhen, BusFormat, Terminal } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { pinName } from './probeText.ts'
import { InspectorSheet } from './InspectorSheet.tsx'
import { ChoiceField, ConeCheck } from './inspectorFields.tsx'
import { NET_COLOR_NAMES } from './netColorNames.ts'

function breakValue(when: BreakWhen | undefined): string {
  if (when === undefined) return 'never'
  return typeof when === 'object' ? 'value' : String(when)
}

/**
 * When the run pauses for the wire at `terminal`. A plain wire offers each
 * of its values; a bus `width` digits wide takes one typed in its `format`.
 */
export function BreakField({ terminal, width, format }: { terminal: Terminal; width: number; format: BusFormat }) {
  const settings = useEditor((state) => state.settings)
  const fieldId = useId()
  const valueId = useId()
  const problemId = useId()
  const when = breakpointOn(terminal)
  /** "Becomes a value" is chosen, and no value is set yet. */
  const [asking, setAsking] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const bus = width > 1
  const values = bus ? [] : Array.from({ length: settings.radix }, (_, digit) => digit)
  const choice = when === undefined && asking ? 'value' : breakValue(when)
  const written = draft ?? (typeof when === 'object' ? when.shown : '')

  const commit = () => {
    if (written.trim() === '') return setProblem(null)
    const read = readBusValue(written, settings.radix, width, format)
    if ('problem' in read) return setProblem(read.problem)
    setProblem(null)
    setDraft(null)
    setBreakpoint(terminal, { bus: formatSignal(read.signal), shown: written.trim() })
  }

  return (
    <>
      <div className="field">
        <label htmlFor={fieldId}>{t('Pause when it')}</label>
        <select
          id={fieldId}
          value={choice}
          onChange={(event) => {
            const next = event.target.value
            setAsking(next === 'value')
            setDraft(null)
            setProblem(null)
            setBreakpoint(
              terminal,
              next === 'never' || next === 'value'
                ? null
                : next === 'change' || next === 'conflict'
                  ? next
                  : Number(next),
            )
          }}
        >
          <option value="never">{t('Never')}</option>
          <option value="change">{t('Changes')}</option>
          <option value="conflict">{t('Is in conflict')}</option>
          {values.map((digit) => (
            <option key={digit} value={digit}>
              {t('Becomes {value}', { value: valueText(digit, settings) })}
            </option>
          ))}
          {bus && <option value="value">{t('Becomes a value')}</option>}
        </select>
      </div>
      {bus && choice === 'value' && (
        <div className="field">
          <label htmlFor={valueId}>{t('Value')}</label>
          <input
            id={valueId}
            className="mono"
            value={written}
            spellCheck={false}
            autoComplete="off"
            autoFocus={asking && when === undefined}
            aria-invalid={problem !== null}
            aria-describedby={problem === null ? undefined : problemId}
            onChange={(event) => {
              setDraft(event.target.value)
              setProblem(null)
            }}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit()
            }}
          />
        </div>
      )}
      {problem !== null && (
        <p className="note" id={problemId} role="alert">
          {problem}
        </p>
      )}
    </>
  )
}

/**
 * What the selected wire carries and what drives it, and the breakpoint
 * that pauses the run when the wire does something.
 */
export function WirePanel({ terminal, wire }: { terminal: Terminal; wire?: string }) {
  const settings = useEditor((state) => state.settings)
  // The reading follows the simulator, and the choice follows the breakpoints.
  useSim((state) => state.revision)
  useSim((state) => state.breakpoints)
  useSim((state) => state.meters)
  const doc = useEditor((state) => state.doc)
  const formatId = useId()
  const info = describeNode(terminal)
  const format = formatAt(doc, terminal)
  const bent = wire !== undefined && (bendChain(doc, wire)?.junctions.length ?? 0) > 0

  return (
    <InspectorSheet
      label={t('Wire')}
      title={t('Wire')}
      action={
        wire && (
          <>
            {bent && (
              <button
                type="button"
                className="button connect-button"
                title={t('Automatic route: take out the bends you made, so the wire finds its own way')}
                onClick={(event) => {
                  event.stopPropagation()
                  useEditor.getState().unbendWire(wire)
                }}
              >
                {t('Automatic route')}
              </button>
            )}
            <button
              type="button"
              className="button connect-button"
              title={t('Disconnect: take this wire away')}
              onClick={(event) => {
                event.stopPropagation()
                useEditor.getState().disconnect(wire)
              }}
            >
              {t('Disconnect')}
            </button>
          </>
        )
      }
    >
      <p className="wire-reading">
        <span className="wire-value">{signalText(info.signal, settings, format)}</span>
        <span>{info.conflict ? t('{name}, in conflict', { name: info.name }) : info.name}</span>
      </p>
      {info.signal.length > 1 && (
        <>
          <p className="note">{t('A bus of {count} digits.', { count: info.signal.length })}</p>
          <div className="field">
            <label htmlFor={formatId}>{t('Write it as')}</label>
            <select
              id={formatId}
              value={format}
              onChange={(event) =>
                useEditor.getState().setBusFormat(terminal, event.target.value as BusFormat)
              }
            >
              {busFormatsFor(settings.radix).map((choice) => (
                <option key={choice} value={choice}>
                  {busFormatName(choice, settings.radix)}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
      <ChoiceField
        label={t('Net color')}
        options={NET_COLOR_NAMES.map((name) => t(name))}
        value={colorAt(doc, terminal)}
        onSet={(color) => useEditor.getState().setNetColor(terminal, color)}
      />
      {info.mixed && (
        <p className="note">
          {t('Pins of different widths are wired together here.')}{' '}
          {t('Make the widths the same, or use a splitter or a merger.')}
        </p>
      )}
      {info.drivers.length === 0 ? (
        <p className="note">{t('Nothing drives it, so it floats.')}</p>
      ) : (
        <ul className="probe-pins">
          {info.drivers.map((pin) => (
            <li key={`${pin.part}:${pin.port}`}>
              <span>{pinName(pin)}</span>
              <span className="probe-pin-value">{signalText(pin.signal, settings)}</span>
            </li>
          ))}
        </ul>
      )}
      <BreakField terminal={terminal} width={info.signal.length} format={format} />
      {/* The same as the first row of the wire's menu, for the keyboard. */}
      <label className="check">
        <input
          type="checkbox"
          checked={isWatched(terminal)}
          onChange={() => {
            if (toggleWatch(terminal)) useSim.getState().setScopeOpen(true)
          }}
        />
        {t('Show in the timing diagram')}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={isMetered(terminal)}
          onChange={() => toggleMeter(terminal)}
        />
        {t('Pin to the meter board')}
      </label>
      <ConeCheck />
    </InspectorSheet>
  )
}
