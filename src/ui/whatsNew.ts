import { msg } from '../i18n/index.ts'

/*
 * What each release brought, for the window a returning visitor sees once
 * after the app changes. The newest release comes first; its version is
 * the one `useChrome.seenRelease` is compared with.
 */

/** Where an item of the notes can take the reader. */
export type NewsAction = 'lesson-assembler' | 'lesson-processor' | 'challenges'

export interface NewsItem {
  readonly title: string
  readonly text: string
  readonly action?: { readonly label: string; readonly to: NewsAction }
}

export interface Release {
  readonly version: string
  readonly items: readonly NewsItem[]
}

export const RELEASES: readonly Release[] = [
  {
    version: '0.2.0',
    items: [
      {
        title: msg('An assembler for ROM and RAM'),
        text: msg('Write a program with labels and comments, and the assembler turns each line into a word of the memory.'),
        action: { label: msg('Open the assembler lesson'), to: 'lesson-assembler' },
      },
      {
        title: msg('A processor, step by step'),
        text: msg('A new lesson works the clock of the small processor by hand. Both processors now jump.'),
        action: { label: msg('Open the processor lesson'), to: 'lesson-processor' },
      },
      {
        title: msg('Challenges at radix 3'),
        text: msg('A track of its own, with ternary gates and the fewest known for each level.'),
        action: { label: msg('Open the challenges'), to: 'challenges' },
      },
      {
        title: msg('Memory files'),
        text: msg('Load the words of a ROM from a hex or Intel HEX file, save them back, and keep a program as .asm.'),
      },
      {
        title: msg('More of Logisim'),
        text: msg('Files with circuits used inside others and with splitters now open.'),
      },
      {
        title: msg('Updates for the desktop app'),
        text: msg('The desktop app finds a new version by itself and offers to install it.'),
      },
    ],
  },
]

/** The version of the newest release. */
export const LATEST_RELEASE = RELEASES[0].version

/** Whether a visitor who has seen `seen` (null for never) should be shown the notes when they come back. */
export function hasNews(seen: string | null): boolean {
  return seen !== LATEST_RELEASE
}
