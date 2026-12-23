import { useState } from 'react'
import { MAX_TABLE_TEXT, columnNames, isTableProblem, parseTable, useEditor } from '../editor/index.ts'
import type { Cell } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { CloseIcon } from './icons.tsx'
import { Stepper } from './Stepper.tsx'
import { toast } from './toasts.ts'
import { useModal } from './useModal.ts'

/** How many rows of the table the preview shows. */
const PREVIEW_ROWS = 8

function cellText(cell: Cell): string {
  return cell === undefined ? '-' : cell.toString(16).toUpperCase()
}

/** What the window holds while it is open; it starts again each time it opens. */
function TableBox({ close }: { close: () => void }) {
  const radix = useEditor((state) => state.settings.radix)
  const [text, setText] = useState(() => useChrome.getState().tableText)
  // Null until the user says otherwise: the first line is names when it is not values.
  const [header, setHeader] = useState<boolean | null>(null)
  const [chosenInputs, setInputs] = useState<number | null>(null)
  const [name, setName] = useState(() => t('Circuit from a table'))
  const [problem, setProblem] = useState<string | null>(null)

  const table = text.trim() === '' ? null : parseTable(text, radix, header ?? undefined)
  const ready = table !== null && !isTableProblem(table) ? table : null
  const columns = ready?.names.length ?? 0
  const inputs = Math.min(Math.max(1, chosenInputs ?? columns - 1), Math.max(1, columns - 1))
  const names = ready ? columnNames(ready, inputs) : []

  const build = (): void => {
    if (!ready) return
    const result = useEditor.getState().tableToCircuit(text, inputs, ready.header, name)
    if ('problem' in result) {
      setProblem(result.problem)
      return
    }
    close()
    toast(t('Built “{name}” from the table', { name: useEditor.getState().circuits[result.circuit].name }))
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        build()
      }}
    >
      <header className="overlay-head">
        <h2 id="table-title">{t('Build from a table')}</h2>
        <button type="button" className="tool" aria-label={t('Close')} title={t('Close (Esc)')} onClick={close}>
          <CloseIcon />
        </button>
      </header>
      <div className="expression-body">
        <label htmlFor="table-text" className="expression-label">
          {t('Table at radix {radix}', { radix })}
        </label>
        <textarea
          id="table-text"
          data-first
          className="expression-input table-input"
          rows={5}
          spellCheck={false}
          autoComplete="off"
          maxLength={MAX_TABLE_TEXT}
          placeholder={'A\tB\tY\n0\t0\t0\n0\t1\t1'}
          value={text}
          aria-describedby="table-help table-problem"
          onChange={(event) => {
            setText(event.target.value)
            setProblem(null)
          }}
        />
        <p id="table-help" className="expression-help">
          {t('Paste rows from a spreadsheet, CSV or a Markdown table: one digit a cell, the inputs first. A dash or X is any value.')}
        </p>
        <p id="table-problem" className="expression-problem" aria-live="polite">
          {problem ?? (table !== null && isTableProblem(table) ? table.problem : '')}
        </p>
        {ready && (
          <>
            <div className="table-preview" role="region" aria-label={t('Preview')} tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    {names.map((column, index) => (
                      <th key={index} scope="col" className={index < inputs ? 'is-input' : 'is-output'}>
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ready.rows.slice(0, PREVIEW_ROWS).map((row, number) => (
                    <tr key={number}>
                      {row.map((cell, index) => (
                        <td key={index} className={index < inputs ? 'is-input' : 'is-output'}>
                          {cellText(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="expression-help">
              {ready.rows.length > PREVIEW_ROWS
                ? t('{count} rows; the first {shown} are shown.', { count: ready.rows.length, shown: PREVIEW_ROWS })
                : ready.rows.length === 1
                  ? t('1 row.')
                  : t('{count} rows.', { count: ready.rows.length })}
            </p>
            <div className="table-settings">
              <Stepper
                label={t('Inputs')}
                title={t('The first columns are inputs; the rest are outputs.')}
                value={inputs}
                min={1}
                max={columns - 1}
                onSet={(next) => {
                  setInputs(next)
                  setProblem(null)
                }}
              />
              <label className="check">
                <input
                  type="checkbox"
                  checked={ready.header}
                  onChange={(event) => {
                    setHeader(event.target.checked)
                    setProblem(null)
                  }}
                />
                {t('The first line names the columns')}
              </label>
            </div>
          </>
        )}
        <div className="field">
          <label htmlFor="table-name">{t('Name of the circuit')}</label>
          <input id="table-name" value={name} autoComplete="off" onChange={(event) => setName(event.target.value)} />
        </div>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button" onClick={close}>
          {t('Cancel')}
        </button>
        <button type="submit" className="button button-main" disabled={!ready}>
          {t('Build circuit')}
        </button>
      </footer>
    </form>
  )
}

/**
 * Builds a circuit from a table of values: a switch for each input column,
 * an output for each output column, and the gates of a sum of products for
 * each. It opens when a table is pasted on the canvas, with a preview.
 */
export function TableDialog() {
  const open = useChrome((state) => state.overlay === 'table')
  const close = useChrome.getState().closeOverlay
  const modal = useModal(open, close)
  return (
    <dialog {...modal} className="dialog expression table-dialog" aria-labelledby="table-title">
      {open && <TableBox close={close} />}
    </dialog>
  )
}
