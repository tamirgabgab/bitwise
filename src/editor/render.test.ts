import { describe, expect, it } from 'vitest'
import { EDGE_GAP, MAX_TEXT_BOOST, MIN_TEXT_PX, insideEdge, textPixels } from './render.ts'
import { SvgContext } from './svgContext.ts'

describe('textPixels', () => {
  it('keeps text that is already readable', () => {
    expect(textPixels(12, MIN_TEXT_PX)).toBe(12)
    expect(textPixels(MIN_TEXT_PX, MIN_TEXT_PX)).toBe(MIN_TEXT_PX)
  })

  it('enlarges slightly small text to the floor', () => {
    expect(textPixels(MIN_TEXT_PX / 1.2, MIN_TEXT_PX)).toBe(MIN_TEXT_PX)
  })

  it('leaves out text that is far too small to read', () => {
    expect(textPixels(MIN_TEXT_PX / (MAX_TEXT_BOOST + 0.1), MIN_TEXT_PX)).toBe(0)
  })
})

describe('insideEdge', () => {
  const carry = { text: 'Carry', pos: { x: 3, y: 0 }, size: 0.58, inward: { x: -1, y: 0 } }
  const measure = (ctx: SvgContext, pixels: number): number => {
    ctx.font = `600 ${pixels}px sans-serif`
    return ctx.measureText(carry.text).width
  }

  it('keeps every letter of a pin name inside the edge of its box', () => {
    const ctx = new SvgContext()
    ctx.setTransform(16, 0, 0, 16, 0, 0)
    const at = insideEdge(ctx as unknown as CanvasRenderingContext2D, carry, carry.inward)
    const half = measure(ctx, 0.58 * 16) / 2 / 16
    expect(at.y).toBe(0)
    expect(at.x + half).toBeCloseTo(3 - EDGE_GAP)
  })

  it('needs only the height of the writing on a part turned a quarter', () => {
    const ctx = new SvgContext()
    ctx.setTransform(0, 16, -16, 0, 0, 0)
    const at = insideEdge(ctx as unknown as CanvasRenderingContext2D, carry, carry.inward)
    expect(at.x).toBeCloseTo(3 - EDGE_GAP - (0.58 * 0.72) / 2)
  })
})
