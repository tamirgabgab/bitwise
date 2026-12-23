import { LESSONS } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { CloseIcon } from './icons.tsx'
import { openLesson } from './persistence.ts'
import { useModal } from './useModal.ts'
import { LATEST_RELEASE, RELEASES } from './whatsNew.ts'
import type { NewsAction } from './whatsNew.ts'

/** Takes the reader where an item of the notes points. */
function follow(to: NewsAction): void {
  if (to === 'challenges') {
    useChrome.getState().openChallenges()
    return
  }
  const lesson = LESSONS.find((item) => item.id === to)
  useChrome.getState().closeOverlay()
  if (lesson) void openLesson(lesson)
}

/**
 * What the latest release brought. A returning visitor sees it once after
 * the app changes, in place of the home screen; the command search opens
 * it any time.
 */
export function WhatsNewDialog() {
  const open = useChrome((state) => state.overlay === 'news')
  const { closeOverlay, openHome } = useChrome.getState()
  const modal = useModal(open, closeOverlay)
  const release = RELEASES[0]

  return (
    <dialog {...modal} className="dialog news" aria-labelledby="news-title">
      {open && (
        <div>
          <header className="overlay-head">
            <h2 id="news-title">{t('New in Bitwise {version}', { version: LATEST_RELEASE })}</h2>
            <button type="button" className="tool" aria-label={t('Close what is new')} title={t('Close (Esc)')} onClick={closeOverlay}>
              <CloseIcon />
            </button>
          </header>
          <ul className="news-list">
            {release.items.map((item) => (
              <li key={item.title} className="news-item">
                <h3>{t(item.title)}</h3>
                <p>{t(item.text)}</p>
                {item.action && (
                  <button type="button" className="link" onClick={() => follow(item.action!.to)}>
                    {t(item.action.label)}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <footer className="dialog-actions">
            <button type="button" className="button button-main" onClick={openHome}>
              {t('Go to the home screen')}
            </button>
          </footer>
        </div>
      )}
    </dialog>
  )
}
