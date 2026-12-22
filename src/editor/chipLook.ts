import { NET_COLORS } from './netColor.ts'

/*
 * How a named circuit looks where it is used: a shape for its box, a color
 * for its name band, how wide it is and on which side each pin sits. It
 * belongs to the circuit, so every use of it looks the same, and it is
 * saved with the circuit. There is no free drawing.
 */

export const CHIP_SHAPES = ['box', 'round', 'notch'] as const
export type ChipShape = (typeof CHIP_SHAPES)[number]

export const PIN_SIDES = ['left', 'right', 'top', 'bottom'] as const
export type PinSide = (typeof PIN_SIDES)[number]

/** The narrowest and widest a box can be, in grid units; always an even number. */
export const MIN_CHIP_WIDTH = 4
export const MAX_CHIP_WIDTH = 24
export const DEFAULT_CHIP_WIDTH = 8

export interface ChipLook {
  /** The outline: a box, a box with round corners, or a chip with a notch. Box when left out. */
  readonly shape?: ChipShape
  /** The color of the name band, 1 to `NET_COLORS` (the `--lamp-*` colors); plain when left out. */
  readonly color?: number
  /** The width of the body, an even number of grid units. */
  readonly width?: number
  /** The side of a pin, by its port (the id of its switch or output inside); else inputs left, outputs right. */
  readonly sides?: Readonly<Record<string, PinSide>>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A look read from anywhere, a file among them: only what is known and in
 * range is kept, and undefined when nothing is left.
 */
export function cleanChipLook(value: unknown): ChipLook | undefined {
  if (!isRecord(value)) return undefined
  const shape = CHIP_SHAPES.find((known) => known === value.shape)
  const color =
    typeof value.color === 'number' && Number.isInteger(value.color) && value.color >= 1 && value.color <= NET_COLORS
      ? value.color
      : undefined
  const width =
    typeof value.width === 'number' && Number.isFinite(value.width)
      ? chipWidth(value.width)
      : undefined
  const sides: Record<string, PinSide> = {}
  if (isRecord(value.sides)) {
    for (const [port, side] of Object.entries(value.sides).slice(0, 512)) {
      const known = PIN_SIDES.find((name) => name === side)
      if (known && /^[A-Za-z][\w-]{0,31}$/.test(port) && !(port in Object.prototype)) sides[port] = known
    }
  }
  const look: ChipLook = {
    ...(shape && shape !== 'box' ? { shape } : {}),
    ...(color !== undefined ? { color } : {}),
    ...(width !== undefined && width !== DEFAULT_CHIP_WIDTH ? { width } : {}),
    ...(Object.keys(sides).length > 0 ? { sides } : {}),
  }
  return Object.keys(look).length > 0 ? look : undefined
}

/** A width made even and kept in range. */
export function chipWidth(width: number): number {
  const even = Math.round(width / 2) * 2
  return Math.min(MAX_CHIP_WIDTH, Math.max(MIN_CHIP_WIDTH, even))
}

/** Whether two looks draw the same. */
export function sameChipLook(a: ChipLook | undefined, b: ChipLook | undefined): boolean {
  return JSON.stringify(cleanChipLook(a) ?? {}) === JSON.stringify(cleanChipLook(b) ?? {})
}
