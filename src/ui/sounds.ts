import { litLamps, useEditor, useSim } from '../editor/index.ts'
import type { WorkKind } from '../editor/index.ts'
import { useChrome } from './chrome.ts'

/**
 * Soft sounds, off until the user turns them on (`sounds` in `useChrome`):
 * a click when a switch or a push button is worked by hand, and a short
 * chime when a lamp of the open circuit lights. They are made with Web
 * Audio, so there are no sound files to load.
 */

/** What can be heard. */
export type Cue = WorkKind | 'lamp'

/** The least time, in ms, between two chimes, so a running clock does not ring on and on. */
export const CHIME_GAP = 180

/** How loud the sounds are, at most: soft beside anything else the computer plays. */
const VOLUME = 0.07

let audio: AudioContext | null = null

/** The page's audio, made at the first sound; null where the browser has none. */
function context(): AudioContext | null {
  if (audio) return audio
  const Maker =
    globalThis.AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Maker) return null
  try {
    audio = new Maker()
  } catch {
    return null
  }
  return audio
}

/** One tone that glides from `from` to `to` Hz and dies away over `length` seconds. */
function tone(
  ctx: AudioContext,
  from: number,
  to: number,
  length: number,
  loudness: number,
  shape: OscillatorType,
  delay = 0,
): void {
  const start = ctx.currentTime + delay
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = shape
  oscillator.frequency.setValueAtTime(from, start)
  oscillator.frequency.exponentialRampToValueAtTime(to, start + length)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(VOLUME * loudness, start + 0.006)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  oscillator.connect(gain).connect(ctx.destination)
  oscillator.start(start)
  oscillator.stop(start + length + 0.02)
}

/** Plays a cue at once. Does nothing where the browser has no audio. */
export function playCue(cue: Cue): void {
  const ctx = context()
  if (!ctx) return
  // A page may make sound only after the user touched it; the first click wakes it.
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
  switch (cue) {
    case 'switch':
      tone(ctx, 1500, 700, 0.045, 1, 'triangle')
      return
    case 'press':
      tone(ctx, 900, 500, 0.05, 1, 'triangle')
      return
    case 'release':
      tone(ctx, 1200, 900, 0.035, 0.6, 'triangle')
      return
    case 'lamp':
      // Two soft partials, a fifth apart, like a small bell.
      tone(ctx, 880, 880, 0.32, 0.7, 'sine')
      tone(ctx, 1320, 1320, 0.22, 0.35, 'sine', 0.01)
      return
  }
}

/**
 * Turns the sounds on or off. Turning them on plays a click at once: it is
 * the user's own click, so the browser lets the page's audio start.
 */
export function turnSounds(on: boolean): void {
  useChrome.getState().setSounds(on)
  if (on) playCue('switch')
}

/**
 * Listens for what makes a sound while sounds are on: every switch and
 * button the user works (`worked` in `useSim`) and every lamp of the open
 * circuit that lights. Lamps lit when the sounds come on, or when another
 * circuit opens, ring nothing. Returns a function that stops listening.
 */
export function watchSounds(
  play: (cue: Cue) => void = playCue,
  now: () => number = () => performance.now(),
): () => void {
  let lit: ReadonlySet<string> | null = null
  let shown = useEditor.getState().active
  let lastChime = -Infinity

  const stopWorks = useSim.subscribe((state, previous) => {
    if (!useChrome.getState().sounds) {
      lit = null
      return
    }
    if (state.worked.count !== previous.worked.count) play(state.worked.kind)
    if (state.revision === previous.revision) return
    const { active } = useEditor.getState()
    const before = active === shown ? lit : null
    shown = active
    lit = litLamps()
    if (!before) return
    for (const id of lit) {
      if (before.has(id)) continue
      if (now() - lastChime >= CHIME_GAP) {
        lastChime = now()
        play('lamp')
      }
      return
    }
  })
  // Turning the sounds on starts from the lamps lit now.
  const stopChoice = useChrome.subscribe((state, previous) => {
    if (state.sounds === previous.sounds) return
    lit = state.sounds ? litLamps() : null
    shown = useEditor.getState().active
  })
  return () => {
    stopWorks()
    stopChoice()
  }
}
