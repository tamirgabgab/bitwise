import { useEffect, useRef, useState } from 'react'
import { solvedText } from './challengeText.ts'
import type { RefObject } from 'react'
import { challengeById, checkChallenge, nextLevel, radixOf, trackLevels, useEditor } from '../editor/index.ts'
import type { ChallengeResult } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useProgress } from './challengeProgress.ts'
import { partName } from './parts.ts'
import { openChallenge } from './persistence.ts'
import { chromeLength } from './uiSize.ts'

/**
 * The goal of the challenge level the open circuit was started for, with a
 * button that checks it; a level solved is noted with its number of gates
 * and offers the next one.
 */
export function ChallengeBar() {
  const id = useEditor((state) => state.circuits[state.active]?.challenge)
  const doc = useEditor((state) => state.doc)
  // A check holds only for the drawing it was made on.
  const [checked, setChecked] = useState<{ result: ChallengeResult; doc: typeof doc; id: typeof id } | null>(null)
  const result = checked && checked.doc === doc && checked.id === id ? checked.result : null
  const challenge = challengeById(id)
  const bar = useRef<HTMLElement>(null)
  useToastLift(bar, challenge !== undefined)

  if (!challenge) return null
  const index = trackLevels(radixOf(challenge)).indexOf(challenge)
  const next = nextLevel(challenge)

  const check = (): void => {
    const state = useEditor.getState()
    const outcome = checkChallenge(challenge, state.doc, state.circuits)
    if (outcome.kind === 'solved') useProgress.getState().record(challenge.id, outcome.gates)
    setChecked({ result: outcome, doc: state.doc, id })
  }

  return (
    <section ref={bar} className="challenge-bar" aria-label={t('Challenge')}>
      <p className="challenge-bar-goal">
        <strong>{t('Level {number}: {name}', { number: index + 1, name: t(challenge.title) })}</strong> {t(challenge.goal)}
      </p>
      <p className="challenge-bar-result" aria-live="polite">
        {result && <Outcome result={result} />}
      </p>
      <div className="challenge-bar-actions">
        <button type="button" className="button button-main" onClick={check}>
          {t('Check')}
        </button>
        {result?.kind === 'solved' && next && (
          <button type="button" className="button" onClick={() => void openChallenge(next)}>
            {t('Next level')}
          </button>
        )}
      </div>
    </section>
  )
}

/** The lowest a short message may sit, in pixels from the foot of the page. */
const TOAST_FOOT = 40

/**
 * Lifts the short messages above the bar while it is shown, through
 * `--toast-lift`, so they never cover the goal or the Check button.
 */
function useToastLift(bar: RefObject<HTMLElement | null>, shown: boolean): void {
  useEffect(() => {
    const element = bar.current
    if (!shown || !element) return
    const root = document.documentElement
    const place = (): void => {
      // The messages are magnified with the chrome: a length on the screen is divided by the zoom.
      const lift = Math.max(
        TOAST_FOOT,
        Math.ceil(chromeLength(window.innerHeight - element.getBoundingClientRect().top + 8)),
      )
      root.style.setProperty('--toast-lift', `${lift}px`)
    }
    place()
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    watch?.observe(element)
    window.addEventListener('resize', place)
    return () => {
      watch?.disconnect()
      window.removeEventListener('resize', place)
      root.style.removeProperty('--toast-lift')
    }
  }, [bar, shown])
}

function Outcome({ result }: { result: ChallengeResult }) {
  switch (result.kind) {
    case 'solved':
      return solvedText(result.gates, result.best)
    case 'forbidden':
      return (
        <span className="challenge-miss">
          {t('This level does not allow {parts}.', { parts: result.types.map((type) => partName(type)).join(', ') })}
        </span>
      )
    case 'failed':
      return (
        <span className="challenge-miss">
          {t('With the inputs')} <bdi dir="ltr">{result.when}</bdi>:{' '}
          {result.row.misses
            .map((miss) => t('{name} should be {expected}, shows {got}', { name: miss.column, expected: miss.expected, got: miss.got }))
            .join('; ')}
        </span>
      )
    case 'error':
      return <span className="challenge-miss">{result.message}</span>
  }
}
