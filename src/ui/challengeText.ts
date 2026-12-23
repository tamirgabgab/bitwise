import { t } from '../i18n/index.ts'

/** How a level was solved: in how many gates, against the fewest known. */
export function solvedText(gates: number, best: number): string {
  if (gates <= best) {
    return gates === 1 ? t('Solved with one gate: the fewest known.') : t('Solved in {gates} gates: the fewest known.', { gates })
  }
  return t('Solved in {gates} gates. It can be done in {best}.', { gates, best })
}
