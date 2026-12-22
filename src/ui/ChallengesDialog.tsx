import { CHALLENGES, openLevels } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { solvedText } from './ChallengeBar.tsx'
import { useProgress } from './challengeProgress.ts'
import { CloseIcon } from './icons.tsx'
import { openChallenge } from './persistence.ts'
import { useModal } from './useModal.ts'

/** The challenge levels: what each asks, whether it is solved, and in how many gates. */
export function ChallengesDialog() {
  const open = useChrome((state) => state.overlay === 'challenges')
  const close = useChrome.getState().closeOverlay
  const modal = useModal(open, close)
  const best = useProgress((state) => state.best)
  const playable = openLevels(new Set(Object.keys(best)))
  const solved = CHALLENGES.filter((challenge) => Object.hasOwn(best, challenge.id)).length

  return (
    <dialog {...modal} className="dialog challenges" aria-labelledby="challenges-title">
      {open && (
        <div>
          <header className="overlay-head">
            <h2 id="challenges-title">{t('Challenges')}</h2>
            <button type="button" className="tool" aria-label={t('Close the challenges')} title={t('Close (Esc)')} onClick={close}>
              <CloseIcon />
            </button>
          </header>
          <div className="challenges-body">
            <p className="challenges-note">
              {t('Build each circuit with as few gates as you can. A level checks itself with its test table and opens the next. {solved} of {count} solved.', {
                solved,
                count: CHALLENGES.length,
              })}
            </p>
            <ol className="challenges-list">
              {CHALLENGES.map((challenge, index) => {
                const done = Object.hasOwn(best, challenge.id)
                const can = playable.has(challenge.id)
                return (
                  <li key={challenge.id} className={can ? 'challenge' : 'challenge challenge-locked'}>
                    <span className="challenge-number" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className="challenge-text">
                      <span className="challenge-title">{t(challenge.title)}</span>
                      <span className="challenge-goal">{can ? t(challenge.goal) : t('Solve the level before to open this one.')}</span>
                      {done && (
                        <span className="challenge-score">
                          {solvedText(best[challenge.id], challenge.best)}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className={done || !can ? 'button' : 'button button-main'}
                      disabled={!can}
                      aria-label={t('Start the level “{name}”', { name: t(challenge.title) })}
                      onClick={() => void openChallenge(challenge)}
                    >
                      {done ? t('Play again') : t('Start')}
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>
      )}
    </dialog>
  )
}
