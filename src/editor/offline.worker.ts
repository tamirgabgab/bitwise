import { setLanguage } from '../i18n/index.ts'
import type { Dictionary, Language } from '../i18n/index.ts'
import { doJob } from './offlineJobs.ts'
import type { OfflineJob } from './offlineJobs.ts'

/*
 * The worker behind `offline.ts`. It speaks the page's language, told when
 * it starts and whenever the language changes, so its messages match.
 */

type Message =
  | { readonly kind: 'language'; readonly language: Language; readonly dictionary: Dictionary }
  | { readonly kind: 'job'; readonly id: number; readonly job: OfflineJob }

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<Message>) => void) | null
  postMessage(message: unknown): void
}

scope.onmessage = (event) => {
  const message = event.data
  if (message.kind === 'language') {
    setLanguage(message.language, message.dictionary)
    return
  }
  try {
    scope.postMessage({ id: message.id, result: doJob(message.job) })
  } catch (error) {
    scope.postMessage({ id: message.id, error: String(error) })
  }
}
