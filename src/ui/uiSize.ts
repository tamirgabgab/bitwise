import { msg } from '../i18n/index.ts'

/*
 * The size of the interface: the bars, panels, menus and windows grow or
 * shrink together, through CSS `zoom` on each piece of the chrome
 * (`--ui-zoom`, set from `data-ui-size` on the page). The canvases keep
 * their own size: the drawing has its own zoom.
 */

export type UiSize = 'small' | 'normal' | 'large' | 'larger'

export const UI_SIZES: readonly { readonly id: UiSize; readonly name: string; readonly zoom: number }[] = [
  { id: 'small', name: msg('Small'), zoom: 0.9 },
  { id: 'normal', name: msg('Normal'), zoom: 1 },
  { id: 'large', name: msg('Large'), zoom: 1.15 },
  { id: 'larger', name: msg('Larger'), zoom: 1.3 },
]

export function isUiSize(value: unknown): value is UiSize {
  return UI_SIZES.some((size) => size.id === value)
}

/** How much the chrome is magnified now, read off the page. */
export function uiZoom(): number {
  const id = globalThis.document?.documentElement.dataset.uiSize
  return UI_SIZES.find((size) => size.id === id)?.zoom ?? 1
}

/**
 * A length measured on the screen, such as a place from `getBoundingClientRect`,
 * as a length for the style of a magnified piece of the chrome.
 */
export function chromeLength(screen: number): number {
  return screen / uiZoom()
}

/** Puts the size on the page, where the CSS picks it up. */
export function applyUiSize(size: UiSize): void {
  const root = globalThis.document?.documentElement
  if (!root) return
  if (size === 'normal') delete root.dataset.uiSize
  else root.dataset.uiSize = size
}
