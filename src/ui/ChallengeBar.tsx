import { useEffect, useState } from 'react'
import { challengeById, checkChallenge, nextLevel, radixOf, trackLevels, useEditor } from '../editor/index.ts'
import type { ChallengeResult } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useProgress } from './challengeProgress.ts'
import { partName } from './parts.ts'
import { openChallenge } from './persistence.ts'

/**
 * The goal of the challenge level the open circuit was started for, with a
 * button that checks it; a level solved is noted with its number of gates
 * and offers the next one.
 */
export function ChallengeBar() {
  const id = useEditor((state) => state.circuits[state.active]?.challenge)
  const doc = useEditor((state) => state.doc)
  const [result, setResult] = useState<ChallengeResult | null>(null)
  const challenge = challengeById(id)

  // What was checked no longer holds once the drawing changes.
  useEffect(() => setResult(null), [doc, id])

  if (!challenge) return null
  const index = trackLevels(radixOf(challenge)).indexOf(challenge)
  const next = nextLevel(challenge)

  const check = (): void => {
    const state = useEditor.getState()
    const outcome = checkChallenge(challenge, state.doc, state.circuits)
    if (outcome.kind === 'solved') useProgress.getState().record(challenge.id, outcome.gates)
    setResult(outcome)
  }

  return (
    <section className="challenge-bar" aria-label={t('Challenge')}>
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

/** How a level was solved: in how many gates, against the fewest known. */
export function solvedText(gates: number, best: number): string {
  if (gates <= best) {
    return gates === 1 ? t('Solved with one gate: the fewest known.') : t('Solved in {gates} gates: the fewest known.', { gates })
  }
  return t('Solved in {gates} gates. It can be done in {best}.', { gates, best })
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
