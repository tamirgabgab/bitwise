import { create } from 'zustand'

/*
 * Short messages that confirm something happened, such as a file being
 * saved. They show for a few seconds above the status bar and go away by
 * themselves; nothing has to be answered.
 */

/** A button on a message, for the one thing it offers to do. */
export interface ToastAction {
  readonly action: string
  readonly run: () => void
  /** An offer that may pass unanswered, such as Undo: it goes after `OFFER_TIME`. */
  readonly brief?: boolean
}

export interface Toast {
  readonly id: number
  readonly message: string
  readonly offer?: ToastAction
}

/** How many messages are on screen at once. A new one pushes the oldest out. */
export const TOAST_LIMIT = 3

/** How long a message stays, in milliseconds. */
export const TOAST_TIME = 4000

/** How long a short message stays on a phone, where it covers more of the screen, in ms. */
export const PHONE_TOAST_TIME = 2500

/** How long a brief offer, such as Undo, stays, in milliseconds: long enough to reach its button. */
export const OFFER_TIME = 8000

export const useToasts = create<{ toasts: readonly Toast[] }>()(() => ({ toasts: [] }))

let nextId = 1

/** Takes a message off the screen. */
export function dismissToast(id: number): void {
  useToasts.setState((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
}

/**
 * Shows a message for a few seconds, or, with a button that offers
 * something, until it is answered or dismissed (a brief offer goes by
 * itself, a little later). Returns its id.
 */
export function toast(message: string, offer?: ToastAction): number {
  const id = nextId++
  useToasts.setState((state) => ({
    toasts: [...state.toasts, { id, message, offer }].slice(-TOAST_LIMIT),
  }))
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches
  if (offer?.brief) setTimeout(() => dismissToast(id), OFFER_TIME)
  else if (!offer) setTimeout(() => dismissToast(id), phone ? PHONE_TOAST_TIME : TOAST_TIME)
  return id
}
