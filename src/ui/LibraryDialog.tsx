import { useState } from 'react'
import { useEditor } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import type { LibraryEntry } from '../io/index.ts'
import { useChrome } from './chrome.ts'
import { entryState, putOpenCircuitInLibrary, removeFromLibrary, takeFromLibrary, useCircuitLibrary } from './circuitLibrary.ts'
import { CloseIcon, DeleteIcon } from './icons.tsx'
import { inputCount, outputCount } from './parts.ts'
import { useModal } from './useModal.ts'

/**
 * The circuit library the browser keeps for all projects: the open circuit
 * goes in, and an entry comes into the project as a copy of its own, or
 * brings the project's older copy up to date.
 */
export function LibraryDialog() {
  const open = useChrome((state) => state.overlay === 'library')
  const close = useChrome.getState().closeOverlay
  const modal = useModal(open, close)
  const entries = useCircuitLibrary((state) => state.entries)
  const circuitName = useEditor((state) => state.circuits[state.active]?.name ?? '')
  // Redraw when the project changes, so each entry says where it stands.
  useEditor((state) => state.circuits)
  const [deleting, setDeleting] = useState<string | null>(null)

  return (
    <dialog {...modal} className="dialog library" aria-labelledby="library-title">
      {open && (
        <div>
          <header className="overlay-head">
            <h2 id="library-title">{t('Circuit library')}</h2>
            <button type="button" className="tool" aria-label={t('Close the library')} title={t('Close (Esc)')} onClick={close}>
              <CloseIcon />
            </button>
          </header>
          <div className="library-body">
            <p className="note">
              {t('Kept by this browser for all your projects. A project takes a copy of its own, and a newer version is offered to it.')}
            </p>
            <button type="button" className="button button-main" onClick={putOpenCircuitInLibrary}>
              {t('Put “{name}” in the library', { name: circuitName })}
            </button>
            {entries.length === 0 ? (
              <p className="note">{t('The library is empty. Put a circuit in it to use it in other projects.')}</p>
            ) : (
              <ul className="library-list">
                {entries.map((entry) => (
                  <li key={entry.id} className="library-entry">
                    <div className="library-text">
                      <span className="library-name">{entry.name}</span>
                      <span className="library-meta">
                        {t('Version {version} · {inputs}, {outputs} · {date}', {
                          version: entry.version,
                          inputs: inputCount(entry.inputs),
                          outputs: outputCount(entry.outputs),
                          date: new Date(entry.saved).toLocaleDateString(),
                        })}
                      </span>
                    </div>
                    {deleting === entry.id ? (
                      <div className="home-confirm" role="group" aria-label={t('Delete {name}', { name: entry.name })}>
                        <p>{t('Delete “{name}” from the library? Projects keep their copies.', { name: entry.name })}</p>
                        <button type="button" className="button" autoFocus onClick={() => setDeleting(null)}>
                          {t('Keep it')}
                        </button>
                        <button
                          type="button"
                          className="button button-danger"
                          onClick={() => {
                            setDeleting(null)
                            removeFromLibrary(entry)
                          }}
                        >
                          {t('Delete from the library')}
                        </button>
                      </div>
                    ) : (
                      <EntryActions entry={entry} onDelete={() => setDeleting(entry.id)} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}

function EntryActions({ entry, onDelete }: { entry: LibraryEntry; onDelete: () => void }) {
  const state = entryState(entry)
  return (
    <div className="library-actions">
      {state === 'current' ? (
        <span className="note">{t('In this project')}</span>
      ) : (
        <button type="button" className="button" onClick={() => takeFromLibrary(entry)}>
          {state === 'behind' ? t('Update in the project') : t('Add to the project')}
        </button>
      )}
      <button
        type="button"
        className="tool"
        aria-label={t('Delete {name}', { name: entry.name })}
        title={t('Delete')}
        onClick={onDelete}
      >
        <DeleteIcon />
      </button>
    </div>
  )
}
