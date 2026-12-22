import { describe, expect, it } from 'vitest'
import { TRAIL_LENGTH, WireTrail } from './trail.ts'

describe('WireTrail', () => {
  it('keeps only the changes, the latest few', () => {
    const trail = new WireTrail()
    for (let tick = 0; tick < 20; tick++) trail.note(tick, new Map([[1, String(Math.floor(tick / 2) % 2)]]))
    const steps = trail.recent(1)
    expect(steps).toHaveLength(TRAIL_LENGTH)
    expect(steps.at(-1)).toEqual({ tick: 18, text: '1' })
    expect(steps.every((step, index) => index === 0 || step.text !== steps[index - 1].text)).toBe(true)
  })

  it('starts over when time goes back, and a step back drops the future', () => {
    const trail = new WireTrail()
    trail.note(1, new Map([[1, '0']]))
    trail.note(5, new Map([[1, '1']]))
    trail.note(9, new Map([[1, '0']]))
    trail.rewind(6)
    expect(trail.recent(1).map((step) => step.text)).toEqual(['0', '1'])
    trail.note(0, new Map([[1, '1']]))
    expect(trail.recent(1)).toEqual([{ tick: 0, text: '1' }])
  })

  it('forgets a net that is gone', () => {
    const trail = new WireTrail()
    trail.note(1, new Map([[1, '0'], [2, '1']]))
    trail.note(2, new Map([[2, '1']]))
    expect(trail.recent(1)).toEqual([])
  })
})
