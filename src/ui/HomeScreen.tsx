import { useState } from 'react'
import { EXAMPLES, LESSONS } from '../editor/index.ts'
import { MAX_PROJECT_NAME, parseProject, readLocal } from '../io/index.ts'
import type { StoredProject } from '../io/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { BrandMark, CloseIcon, CopyIcon, DeleteIcon, NewIcon, OpenIcon, PinIcon, RenameIcon } from './icons.tsx'
import {
  backUpProjects,
  duplicateProject,
  openExample,
  openLesson,
  openProjectFile,
  pinProject,
  renameProject,
  restoreBackup,
  startNewProject,
  switchProject,
  trashProject,
  useStorage,
} from './persistence.ts'
import { HomeTrash } from './HomeTrash.tsx'
import { NameInput } from './NameInput.tsx'
import { arrangeProjects, savedWhen } from './projectList.ts'
import { Thumbnail } from './Thumbnail.tsx'
import { useModal } from './useModal.ts'

/** The text of a project the browser keeps, read as a project, or null. */
function storedProject(id: string) {
  return () => {
    const text = readLocal(id)
    return text === null ? null : parseProject(text)
  }
}

/** What the home screen shows. It lives only while the screen is open. */
function HomeBox({ close }: { close: () => void }) {
  const library = useStorage((state) => state.library)
  const ok = useStorage((state) => state.ok)
  const [renaming, setRenaming] = useState<string | null>(null)
  // Times are told from when the screen opened.
  const [now] = useState(() => Date.now())
  const then = (action: () => Promise<unknown>) => (): void => {
    close()
    void action()
  }
  const order = useChrome((state) => state.projectOrder)
  const [query, setQuery] = useState('')
  const projects = arrangeProjects(library.projects, query, order)
  // Finding and ordering are worth it only when there are a few.
  const many = library.projects.length > 1
  // Pinned projects lead, found and ordered like the rest.
  const pinned = projects.filter((project) => project.pinned)
  const others = projects.filter((project) => !project.pinned)

  const card = (project: StoredProject) => {
    const isOpen = project.id === library.open
    return (
      <li key={project.id} className={isOpen ? 'home-card is-open' : 'home-card'}>
        <button
          type="button"
          className="home-open"
          aria-current={isOpen ? 'true' : undefined}
          onClick={() => {
            // Closed first, so a failure message never opens over this screen.
            close()
            if (!isOpen) void switchProject(project.id)
          }}
        >
          <Thumbnail cacheKey={`${project.id}:${project.saved}`} data={storedProject(project.id)} />
          {renaming !== project.id && (
            <>
              <span className="home-name">{project.name}</span>
              <span className="home-meta">
                {isOpen ? t('Open now') : t('Saved {when}', { when: savedWhen(project.saved, now) })}
              </span>
            </>
          )}
        </button>
        {renaming === project.id && (
          <NameInput
            name={project.name}
            label={t('Project name')}
            maxLength={MAX_PROJECT_NAME}
            className="home-name-input"
            onDone={(name) => {
              setRenaming(null)
              if (name?.trim() && name.trim() !== project.name) renameProject(project.id, name)
            }}
          />
        )}
        <div className="home-tools">
          <button
            type="button"
            className="tool"
            aria-label={project.pinned ? t('Unpin {name}', { name: project.name }) : t('Pin {name}', { name: project.name })}
            aria-pressed={project.pinned === true}
            title={project.pinned ? t('Unpin') : t('Pin to the top')}
            onClick={() => pinProject(project.id, !project.pinned)}
          >
            <PinIcon on={project.pinned === true} />
          </button>
          <button
            type="button"
            className="tool"
            aria-label={t('Rename {name}', { name: project.name })}
            title={t('Rename')}
            onClick={() => setRenaming(project.id)}
          >
            <RenameIcon />
          </button>
          <button
            type="button"
            className="tool"
            aria-label={t('Make a copy of {name}', { name: project.name })}
            title={t('Make a copy')}
            onClick={() => duplicateProject(project.id)}
          >
            <CopyIcon />
          </button>
          <button
            type="button"
            className="tool"
            aria-label={t('Move {name} to the trash', { name: project.name })}
            title={t('Move to the trash')}
            onClick={() => void trashProject(project.id)}
          >
            <DeleteIcon />
          </button>
        </div>
      </li>
    )
  }

  return (
    <div className="home-page">
      <header className="home-head">
        <h1 id="home-title">
          <span className="wordmark">
            <BrandMark />
            Bitwise
          </span>
        </h1>
        <div className="home-actions">
          <button type="button" className="button button-main" onClick={then(startNewProject)}>
            <NewIcon />
            {t('Start a new project')}
          </button>
          <button type="button" className="button" onClick={then(openProjectFile)}>
            <OpenIcon />
            {t('Open a project file')}
          </button>
          <button type="button" className="button" onClick={() => useChrome.getState().openChallenges()}>
            {t('Challenges')}
          </button>
        </div>
        <button
          type="button"
          className="tool home-close"
          aria-label={t('Back to the canvas')}
          title={t('Back to the canvas (Esc)')}
          onClick={close}
        >
          <CloseIcon />
        </button>
      </header>

      <section aria-labelledby="home-projects">
        <div className="home-section-head">
          <h2 id="home-projects">
            {t('Projects in this browser')} <span className="home-count">{library.projects.length}</span>
          </h2>
          {many && (
            <div className="home-filter">
              <label className="home-find">
                <span>{t('Find')}</span>
                <input
                  type="search"
                  value={query}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    // Esc empties the field first; a second one closes the screen.
                    if (event.code === 'Escape' && query !== '') {
                      event.preventDefault()
                      setQuery('')
                    }
                  }}
                />
              </label>
              <label className="home-order">
                <span>{t('Order')}</span>
                <select
                  value={order}
                  onChange={(event) => useChrome.getState().setProjectOrder(event.target.value === 'name' ? 'name' : 'saved')}
                >
                  <option value="saved">{t('Saved last first')}</option>
                  <option value="name">{t('By name')}</option>
                </select>
              </label>
            </div>
          )}
        </div>
        {library.projects.length === 0 ? (
          <p className="home-note">
            {t('Nothing is kept yet. The project you have open is added here as soon as you change it.')}
          </p>
        ) : projects.length === 0 ? (
          <div className="home-none">
            <p className="home-note">{t('No project’s name holds “{query}”.', { query: query.trim() })}</p>
            <button type="button" className="button" onClick={() => setQuery('')}>
              {t('Clear the search')}
            </button>
          </div>
        ) : (
          <>
            {pinned.length > 0 && (
              <>
                <h3 className="home-subhead" id="home-pinned">
                  {t('Pinned')} <span className="home-count">{pinned.length}</span>
                </h3>
                <ul className="home-grid" aria-labelledby="home-pinned">
                  {pinned.map(card)}
                </ul>
              </>
            )}
            {pinned.length > 0 && others.length > 0 && (
              <h3 className="home-subhead" id="home-others">
                {t('Other projects')} <span className="home-count">{others.length}</span>
              </h3>
            )}
            {others.length > 0 && (
              <ul className="home-grid" aria-labelledby={pinned.length > 0 ? 'home-others' : undefined}>
                {others.map(card)}
              </ul>
            )}
          </>
        )}
        {ok && (
          <div className="home-backup">
            {library.projects.length > 0 && (
              <button type="button" className="button" onClick={backUpProjects}>
                {t('Back up all projects')}
              </button>
            )}
            <button type="button" className="button" onClick={() => void restoreBackup()}>
              {t('Restore from a backup')}
            </button>
            <span className="home-backup-note">{t('One file with every project kept here. A restore adds beside them and replaces nothing.')}</span>
          </div>
        )}
        {!ok && (
          <p className="home-note home-warn">
            {t('This browser is not keeping your projects right now. Save to a file to keep your work.')}
          </p>
        )}
      </section>

      {library.trash.length > 0 && <HomeTrash trash={library.trash} now={now} />}

      <section aria-labelledby="home-lessons">
        <h2 id="home-lessons">
          {t('Lessons')} <span className="home-count">{LESSONS.length}</span>
        </h2>
        <ul className="home-grid">
          {LESSONS.map((lesson) => (
            <li key={lesson.id} className="home-card">
              <button type="button" className="home-open" onClick={then(() => openLesson(lesson))}>
                <Thumbnail cacheKey={`lesson:${lesson.id}`} data={lesson.build} />
                <span className="home-name">{t(lesson.name)}</span>
                <span className="home-meta">{t(lesson.summary)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="home-examples">
        <h2 id="home-examples">
          {t('Examples')} <span className="home-count">{EXAMPLES.length}</span>
        </h2>
        <ul className="home-grid">
          {EXAMPLES.map((example) => (
            <li key={example.id} className="home-card">
              <button type="button" className="home-open" onClick={then(() => openExample(example))}>
                <Thumbnail cacheKey={`example:${example.id}`} data={example.build} />
                <span className="home-name">{t(example.name)}</span>
                <span className="home-meta">{t(example.summary)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/**
 * The home screen: the projects the browser keeps and the examples, each
 * with a picture. It opens when the app starts, and from the File menu.
 */
export function HomeScreen() {
  const open = useChrome((state) => state.overlay === 'home')
  const close = useChrome.getState().closeOverlay
  const modal = useModal(open, close)

  return (
    <dialog {...modal} className="dialog home" aria-labelledby="home-title">
      {open && <HomeBox close={close} />}
    </dialog>
  )
}
