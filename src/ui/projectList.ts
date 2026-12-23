import { language, t } from '../i18n/index.ts'
import type { StoredProject } from '../io/index.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** When a project was last saved, as a person would say it: "5 minutes ago". */
export function savedWhen(saved: number, now: number): string {
  const ago = Math.max(0, now - saved)
  if (ago < MINUTE) return t('just now')
  if (ago < HOUR) {
    const count = Math.floor(ago / MINUTE)
    return count === 1 ? t('1 minute ago') : t('{count} minutes ago', { count })
  }
  if (ago < DAY) {
    const count = Math.floor(ago / HOUR)
    return count === 1 ? t('1 hour ago') : t('{count} hours ago', { count })
  }
  if (ago < 7 * DAY) {
    const count = Math.floor(ago / DAY)
    return count === 1 ? t('1 day ago') : t('{count} days ago', { count })
  }
  return t('on {date}', { date: new Date(saved).toLocaleDateString(dateLocale()) })
}

/** The locale dates are written in: Hebrew's, or the browser's own for English. */
function dateLocale(): string | undefined {
  return language() === 'he' ? 'he-IL' : undefined
}

/** The projects, the one saved last first. */
export function latestFirst(projects: readonly StoredProject[]): StoredProject[] {
  return [...projects].sort((a, b) => b.saved - a.saved)
}

/** How the home screen orders the projects: the one saved last first, or by name. */
export type ProjectOrder = 'saved' | 'name'

/**
 * The projects the home screen lists: those whose name holds every word of
 * the query, in either case, in the order chosen. Names are compared the way
 * the open language sorts them, numbers by their value ("Adder 2" before
 * "Adder 10").
 */
export function arrangeProjects(
  projects: readonly StoredProject[],
  query: string,
  order: ProjectOrder,
): StoredProject[] {
  const locale = dateLocale()
  const words = query.toLocaleLowerCase(locale).split(/\s+/).filter(Boolean)
  const found = projects.filter((project) => {
    const name = project.name.toLocaleLowerCase(locale)
    return words.every((word) => name.includes(word))
  })
  if (order === 'saved') return latestFirst(found)
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  return found.sort((a, b) => collator.compare(a.name, b.name) || b.saved - a.saved)
}
