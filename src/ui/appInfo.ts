import { language } from '../i18n/index.ts'
import { useEditor } from '../editor/index.ts'

/*
 * What a bug report needs to know about this copy of the app: its version,
 * where it runs and how it is set, and the last errors the page met. Never
 * the user's projects, names or anything typed: only what any copy of the
 * app could say about itself.
 */

declare const __APP_VERSION__: string

/** The version of the app, written in by the build from package.json. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'

/** How many of the latest errors a report carries. */
const KEPT_ERRORS = 5

const errors: string[] = []

/** Notes an error of the page, the newest last, at most `KEPT_ERRORS`. */
export function noteError(message: string): void {
  errors.push(message.replace(/\s+/g, ' ').slice(0, 300))
  if (errors.length > KEPT_ERRORS) errors.shift()
}

/** Starts noting the errors the page meets, for a bug report. */
export function watchErrors(): void {
  window.addEventListener('error', (event) => {
    const where = event.filename ? ` (${event.filename.split('/').pop()}:${event.lineno})` : ''
    noteError(`${event.message}${where}`)
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason: unknown = event.reason
    noteError(reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason))
  })
}

/** Where the app runs: the site or the desktop app. */
function home(): string {
  return import.meta.env.MODE === 'desktop' ? 'desktop app' : 'web'
}

/**
 * The details a bug report needs, as plain text in English, so whoever
 * reads the report can read them whatever language the app speaks.
 */
export function reportDetails(): string {
  const { settings } = useEditor.getState()
  const lines = [
    `Bitwise ${APP_VERSION} (${home()})`,
    `Browser: ${navigator.userAgent}`,
    `Language: ${language()}`,
    `Screen: ${screen.width}x${screen.height} at ${window.devicePixelRatio}x`,
    `Radix: ${settings.radix}, gate kit: ${settings.preset}`,
  ]
  lines.push(errors.length === 0 ? 'Recent errors: none' : 'Recent errors:', ...errors.map((error) => `- ${error}`))
  return lines.join('\n')
}
