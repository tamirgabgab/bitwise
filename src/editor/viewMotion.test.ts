import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditor } from './store.ts'
import { VIEW_MOTION_MS, glideZoom, moveView, viewAhead } from './viewMotion.ts'

/** Frames waiting to be drawn, run by hand at a time of the test's choosing. */
let frames: Map<number, (now: number) => void>
let next = 1
let reduced = false

function runFrame(now: number): void {
  const waiting = [...frames.entries()]
  frames.clear()
  for (const [, frame] of waiting) frame(now)
}

beforeEach(() => {
  frames = new Map()
  reduced = false
  vi.stubGlobal('requestAnimationFrame', (frame: (now: number) => void) => {
    frames.set(next, frame)
    return next++
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce') }))
  vi.spyOn(performance, 'now').mockReturnValue(0)
  useEditor.getState().setView({ panX: 0, panY: 0, zoom: 1 })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('moving the view by a button or a key', () => {
  const target = { panX: -400, panY: -300, zoom: 2 }

  it('glides there over a few frames and ends exactly on the target', () => {
    moveView(target, 800, 600)
    expect(useEditor.getState().view.zoom).toBe(1)
    runFrame(VIEW_MOTION_MS / 2)
    const halfway = useEditor.getState().view.zoom
    expect(halfway).toBeGreaterThan(1)
    expect(halfway).toBeLessThan(2)
    runFrame(VIEW_MOTION_MS)
    expect(useEditor.getState().view).toEqual(target)
    expect(frames.size).toBe(0)
  })

  it('goes at once when motion is reduced', () => {
    reduced = true
    moveView(target, 800, 600)
    expect(useEditor.getState().view).toEqual(target)
    expect(frames.size).toBe(0)
  })

  it('gives way to the wheel or a drag that moves the view meanwhile', () => {
    moveView(target, 800, 600)
    runFrame(10)
    const hand = { panX: 5, panY: 5, zoom: 1.1 }
    useEditor.getState().setView(hand)
    runFrame(VIEW_MOTION_MS)
    expect(useEditor.getState().view).toEqual(hand)
    expect(viewAhead()).toEqual(hand)
  })

  it('zooms twice as far for two presses in a row, from where the first was going', () => {
    glideZoom(2, 400, 300, 800, 600)
    glideZoom(2, 400, 300, 800, 600)
    expect(viewAhead().zoom).toBe(4)
    runFrame(VIEW_MOTION_MS)
    expect(useEditor.getState().view.zoom).toBe(4)
  })
})
