import { create } from 'zustand'
import type { Point } from './geometry.ts'
import type { Terminal } from './document.ts'

/** What the rest of the app may ask of the canvas that is on screen. */
export interface CanvasRuntime {
  /** The grid point under a window position, or null if it is off the canvas. */
  clientToGrid(clientX: number, clientY: number): Point | null
  /** The grid point under the pointer, or null when the pointer is not over the canvas. */
  pointerGrid(): Point | null
  /** The grid point at the middle of the visible canvas. */
  gridCenter(): Point
  /** The middle of the visible canvas, in the canvas's own pixels. */
  screenCenter(): { x: number; y: number }
  /** How large the canvas is on screen, in its own pixels. */
  size(): { width: number; height: number }
  /** The open circuit as an SVG picture, in the colors on screen. */
  svg(): string
  /**
   * The same picture as a PNG file, or null when the browser cannot make
   * one. With `selection`, only the selected items, when there are any.
   */
  png(selection?: boolean): Promise<Blob | null>
  /** Fits the view to the selection, or to the whole circuit when nothing is selected. */
  zoomToSelection(): void
}

/**
 * How the canvas may be used. A read-only canvas, as on the embedded page,
 * moves and zooms its view and works switches and buttons, and edits nothing.
 */
export const canvasMode: { readOnly: boolean } = { readOnly: false }

/**
 * Whether a pointer or a finger is down on the canvas: what it does there
 * (a drag, a box, a pan) is not finished, so the floating bar of the
 * selection (`SelectionBar.tsx`) keeps out of the way until it is.
 */
export const useCanvasPress = create<{ readonly pressing: boolean }>()(() => ({ pressing: false }))

/** Set while a canvas is mounted. */
export const canvasRuntime: { current: CanvasRuntime | null } = { current: null }

/** What the canvas may ask of the rest of the app. Set by the app. */
export const canvasHooks: {
  /** Opens the machine editor on a state machine part. */
  editMachine: ((part: string) => void) | null
  /** Opens the menu of a part at a point of the window: a right-click or a long press on it. */
  partMenu: ((part: string, clientX: number, clientY: number) => void) | null
  /** Asks for a new name for a part: a double-click on it. */
  renamePart: ((part: string) => void) | null
  /** Writes a text label in place, on the canvas: a double-click on it. */
  editText: ((part: string) => void) | null
  /** Opens the menu of a wire at a point of the window: a right-click or a long press on it. */
  wireMenu: ((wire: string, clientX: number, clientY: number) => void) | null
  /** The selection was just copied: put it on the system's clipboard too. */
  copied: (() => void) | null
  /**
   * Text pasted from the system's clipboard. True when it held parts from
   * another tab or project and they were pasted; otherwise the canvas pastes
   * its own clipboard.
   */
  pasteText: ((text: string) => boolean) | null
  /**
   * A wire drawn from a pin was let go on empty canvas, at a grid point:
   * offer the parts that can go there (`addWired` in the store).
   */
  wireToNothing: ((from: Extract<Terminal, { kind: 'pin' }>, at: Point) => void) | null
  /** Opens the menu of the empty canvas at a grid point, shown at a point of the window. */
  canvasMenu: ((at: Point, clientX: number, clientY: number) => void) | null
  /**
   * The mouse rests on a use of a named circuit: show what the circuit holds
   * by the part's box, in the window's pixels. Null puts the card away.
   */
  peek: ((peek: { readonly part: string; readonly circuit: string; readonly box: ScreenBox } | null) => void) | null
} = {
  editMachine: null,
  partMenu: null,
  renamePart: null,
  editText: null,
  wireMenu: null,
  copied: null,
  pasteText: null,
  wireToNothing: null,
  canvasMenu: null,
  peek: null,
}

/** A box on the screen, in the window's pixels. */
export interface ScreenBox {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
