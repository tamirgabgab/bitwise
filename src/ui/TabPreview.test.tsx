// @vitest-environment jsdom
import './domTesting.ts'
import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { SUB_TYPE, canvasHooks, useEditor } from '../editor/index.ts'
import { CircuitPeek } from './TabPreview.tsx'

beforeEach(() => {
  const editor = useEditor.getState()
  editor.newProject()
  editor.addCircuit('Half adder')
  editor.addComponent('xor', { x: 0, y: 0 })
  editor.selectCircuit('k1')
  editor.addComponent(SUB_TYPE, { x: 0, y: 0 }, 'k2')
})

describe('the card of a named circuit on the canvas', () => {
  it('shows what the circuit holds while the canvas asks, and goes when it says so', () => {
    render(<CircuitPeek />)
    expect(document.querySelector('.tab-preview')).toBeNull()
    const [part] = Object.keys(useEditor.getState().doc.components)
    act(() => canvasHooks.peek?.({ part, circuit: 'k2', box: { left: 100, top: 100, right: 160, bottom: 140 } }))
    const card = document.querySelector<HTMLElement>('.tab-preview')!
    expect(card.textContent).toContain('Half adder')
    expect(card.textContent).toContain('1 part')
    act(() => canvasHooks.peek?.(null))
    expect(document.querySelector('.tab-preview')).toBeNull()
  })

  it('turns above the part when there is no room under it', () => {
    render(<CircuitPeek />)
    const bottom = window.innerHeight - 10
    act(() => canvasHooks.peek?.({ part: 'c1', circuit: 'k2', box: { left: 10, top: bottom - 40, right: 50, bottom } }))
    const card = document.querySelector<HTMLElement>('.tab-preview')!
    expect(parseFloat(card.style.top)).toBeLessThan(bottom - 40)
  })

  it('lets the canvas go of its hook once it leaves', () => {
    const { unmount } = render(<CircuitPeek />)
    expect(canvasHooks.peek).not.toBeNull()
    unmount()
    expect(canvasHooks.peek).toBeNull()
  })
})
