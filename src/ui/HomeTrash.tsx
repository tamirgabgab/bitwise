import { useState } from 'react'
import type { TrashedProject } from '../io/index.ts'
import { t } from '../i18n/index.ts'
import { DeleteIcon } from './icons.tsx'
import { deleteForGood, emptyTrash, restoreProject } from './persistence.ts'
import { savedWhen } from './projectList.ts'

/**
 * The projects in the trash, on the home screen: each can be brought back
 * or deleted for good, and the whole trash emptied. Only what cannot be
 * undone asks first, in place, never in a second window.
 */
export function HomeTrash({ trash, now }: { trash: readonly TrashedProject[]; now: number }) {
  // The project whose delete for good waits for a yes, or 'all' for emptying the trash.
  const [asking, setAsking] = useState<string | null>(null)
  const latest = [...trash].sort((a, b) => b.deleted - a.deleted)

  return (
    <section aria-labelledby="home-trash" className="home-trash">
      <div className="home-section-head">
        <h2 id="home-trash">
          {t('Trash')} <span className="home-count">{trash.length}</span>
        </h2>
        {asking !== 'all' && (
          <button type="button" className="button" onClick={() => setAsking('all')}>
            {t('Empty the trash')}
          </button>
        )}
      </div>
      {asking === 'all' ? (
        <div className="home-confirm home-trash-confirm" role="group" aria-label={t('Empty the trash')}>
          <p>
            {trash.length === 1
              ? t('Delete the one project in the trash for good? It cannot be brought back.')
              : t('Delete all {count} projects in the trash for good? They cannot be brought back.', { count: trash.length })}
          </p>
          <button type="button" className="button" autoFocus onClick={() => setAsking(null)}>
            {t('Keep them')}
          </button>
          <button
            type="button"
            className="button button-danger"
            onClick={() => {
              setAsking(null)
              emptyTrash()
            }}
          >
            {t('Empty the trash')}
          </button>
        </div>
      ) : (
        <p className="home-note">{t('Deleted projects stay here until you empty the trash.')}</p>
      )}
      <ul className="home-trash-list">
        {latest.map((project) => (
          <li key={project.id} className="home-trash-row">
            <span className="home-trash-name">
              <span className="home-name">{project.name}</span>
              <span className="home-meta">{t('Deleted {when}', { when: savedWhen(project.deleted, now) })}</span>
            </span>
            {asking === project.id ? (
              <div className="home-confirm" role="group" aria-label={t('Delete {name} for good', { name: project.name })}>
                <p>{t('Delete “{name}” for good? It cannot be brought back.', { name: project.name })}</p>
                <button type="button" className="button" autoFocus onClick={() => setAsking(null)}>
                  {t('Keep it')}
                </button>
                <button
                  type="button"
                  className="button button-danger"
                  onClick={() => {
                    setAsking(null)
                    deleteForGood(project.id)
                  }}
                >
                  {t('Delete for good')}
                </button>
              </div>
            ) : (
              <div className="home-trash-tools">
                <button
                  type="button"
                  className="button"
                  aria-label={t('Bring back {name}', { name: project.name })}
                  onClick={() => void restoreProject(project.id)}
                >
                  {t('Bring back')}
                </button>
                <button
                  type="button"
                  className="tool"
                  aria-label={t('Delete {name} for good', { name: project.name })}
                  title={t('Delete for good')}
                  onClick={() => setAsking(project.id)}
                >
                  <DeleteIcon />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
