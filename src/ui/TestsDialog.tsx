import { useId, useState } from 'react'
import { fillTestsOffline, parseTests, runTestsOffline, useEditor } from '../editor/index.ts'
import type { TestRun } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { CloseIcon } from './icons.tsx'
import { useModal } from './useModal.ts'

/**
 * The test table of the open circuit (`testTable.ts`): its text to write,
 * a run against a fresh copy of the circuit, and what each row did. The
 * text is kept with the circuit as it is typed.
 */
export function TestsDialog() {
  const open = useChrome((state) => state.overlay === 'tests')
  const close = useChrome.getState().closeOverlay
  const modal = useModal(open, close)
  const circuitName = useEditor((state) => state.circuits[state.active]?.name ?? '')
  const text = useEditor((state) => state.circuits[state.active]?.tests ?? '')
  const [run, setRun] = useState<TestRun | undefined | null>(null)
  const [replacing, setReplacing] = useState(false)
  // A run or a fill goes on in a worker (`offline.ts`); the buttons wait for it.
  const [busy, setBusy] = useState(false)
  const fieldId = useId()

  const start = async (): Promise<void> => {
    const { doc, circuits, settings } = useEditor.getState()
    setBusy(true)
    try {
      setRun(await runTestsOffline(doc, circuits, settings.radix, parseTests(text, doc, settings.radix)))
    } finally {
      setBusy(false)
    }
  }
  const fill = async (): Promise<void> => {
    if (text.trim() !== '' && !replacing) {
      setReplacing(true)
      return
    }
    const { doc, circuits, settings } = useEditor.getState()
    setBusy(true)
    try {
      useEditor.getState().setTests(await fillTestsOffline(doc, circuits, settings.radix))
    } finally {
      setBusy(false)
    }
    setReplacing(false)
    setRun(null)
  }

  return (
    <dialog {...modal} className="dialog tests" aria-labelledby="tests-title">
      {open && (
        <div>
          <header className="overlay-head">
            <h2 id="tests-title">{t('Test table: {name}', { name: circuitName })}</h2>
            <button type="button" className="tool" aria-label={t('Close the test table')} title={t('Close (Esc)')} onClick={close}>
              <CloseIcon />
            </button>
          </header>
          <div className="tests-body">
            <label htmlFor={fieldId} className="tests-note">
              {t(
                'Name the switches and outputs on the first line, then one row of values per line. C pulses a clock, - takes any value.',
              )}
            </label>
            <textarea
              id={fieldId}
              className="tests-text"
              spellCheck={false}
              rows={10}
              value={text}
              placeholder={'a b | sum carry\n0 0 | 0   0\n1 1 | 0   1'}
              onChange={(event) => {
                useEditor.getState().setTests(event.target.value)
                setRun(null)
                setReplacing(false)
              }}
            />
            <div className="tests-actions">
              <button type="button" className="button button-main" disabled={busy} aria-busy={busy} onClick={() => void start()}>
                {busy ? t('Running…') : t('Run the tests')}
              </button>
              <button type="button" className="button" disabled={busy} onClick={() => void fill()}>
                {replacing ? t('Replace the table with the circuit as it is?') : t('Fill from the circuit')}
              </button>
            </div>
            <TestResults run={run} />
          </div>
        </div>
      )}
    </dialog>
  )
}

function TestResults({ run }: { run: TestRun | undefined | null }) {
  if (run === null) return null
  if (run === undefined) {
    return <p className="tests-summary">{t('There is nothing to run yet: write the names and a row.')}</p>
  }
  if (run.kind === 'error') {
    return (
      <p className="tests-summary tests-error" role="alert">
        {t('Line {line}: {message}', { line: run.line, message: run.message })}
      </p>
    )
  }
  return (
    <div aria-live="polite">
      <p className={run.failed > 0 ? 'tests-summary tests-error' : 'tests-summary'}>
        {run.failed === 0
          ? t('All {count} rows passed.', { count: run.passed })
          : t('{passed} passed, {failed} failed.', { passed: run.passed, failed: run.failed })}
      </p>
      <ol className="tests-rows">
        {run.rows.map((row) => (
          <li key={row.line} className={row.passed ? 'tests-pass' : 'tests-fail'}>
            <span className="tests-mark" aria-hidden="true">
              {row.passed ? '✓' : '✗'}
            </span>
            <span>
              {row.passed
                ? t('Line {line} passed', { line: row.line })
                : t('Line {line}: {misses}', {
                    line: row.line,
                    misses: row.misses
                      .map((miss) => t('{name} should be {expected}, shows {got}', { name: miss.column, expected: miss.expected, got: miss.got }))
                      .join('; '),
                  })}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
