// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canvasHooks, canvasRuntime, useCanvasPress, useEditor } from '../editor/index.ts'
import type { CanvasRuntime } from '../editor/runtime.ts'
import { SelectionBar } from './SelectionBar.tsx'

/** A switch wired to an AND, on a canvas 800 by 600. */
beforeEach(() => {
  const editor = useEditor.getState()
  editor.newProject()
  editor.addComponent('input', { x: 4, y: 8 })
  editor.addComponent('and', { x: 14, y: 8 })
  const [input, and] = Object.keys(useEditor.getState().doc.components)
  useEditor.getState().connect(
    { kind: 'terminal', terminal: { kind: 'pin', component: input, port: 'out' } },
    { kind: 'terminal', terminal: { kind: 'pin', component: and, port: 'in0' } },
  )
  useEditor.getState().setSelection([])
  canvasRuntime.current = { size: () => ({ width: 800, height: 600 }) } as unknown as CanvasRuntime
})

afterEach(() => {
  canvasRuntime.current = null
  canvasHooks.partMenu = null
  useCanvasPress.setState({ pressing: false })
})

const bar = () => screen.queryByRole('toolbar', { name: 'Selected parts' })

describe('the floating bar of the selection', () => {
  it('shows over selected parts only, and works on them as one edit each', () => {
    render(<SelectionBar />)
    expect(bar()).toBeNull()
    const [input, and] = Object.keys(useEditor.getState().doc.components)
    act(() => useEditor.getState().setSelection([and]))
    expect(bar()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }))
    expect(useEditor.getState().doc.components[and].rotation).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Flip' }))
    expect(useEditor.getState().doc.components[and].flip).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Lock in place' }))
    expect(useEditor.getState().doc.components[and].locked).toBe(true)
    expect(screen.getByRole('button', { name: 'Unlock' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }))
    expect(Object.keys(useEditor.getState().doc.components)).toHaveLength(3)
    // A wire alone has its own buttons, not these.
    const wire = Object.keys(useEditor.getState().doc.wires)[0]
    act(() => useEditor.getState().setSelection([wire]))
    expect(bar()).toBeNull()
    act(() => useEditor.getState().setSelection([input]))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(useEditor.getState().doc.components[input]).toBeUndefined()
    expect(bar()).toBeNull()
  })

  it('keeps out of the way while the pointer is down, and opens the menu of one part', () => {
    const menus: string[] = []
    canvasHooks.partMenu = (part) => menus.push(part)
    render(<SelectionBar />)
    const [input, and] = Object.keys(useEditor.getState().doc.components)
    act(() => useEditor.getState().setSelection([input, and]))
    // Several parts: no menu of one part.
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
    act(() => useCanvasPress.setState({ pressing: true }))
    expect(bar()).toBeNull()
    act(() => useCanvasPress.setState({ pressing: false }))
    act(() => useEditor.getState().setSelection([and]))
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(menus).toEqual([and])
  })

  it('sits above the parts in the canvas, and under them at its top edge', () => {
    render(<SelectionBar />)
    const [, and] = Object.keys(useEditor.getState().doc.components)
    act(() => useEditor.getState().setSelection([and]))
    const element = bar() as HTMLElement
    const top = parseFloat(element.style.top)
    // The part is at grid row 8, 128 pixels down at 100%: the bar is above it.
    expect(top).toBeLessThan(128)
    act(() => useEditor.getState().setView({ panX: 0, panY: -120, zoom: 1 }))
    expect(parseFloat(element.style.top)).toBeGreaterThan(0)
    expect(parseFloat(element.style.left)).toBeGreaterThanOrEqual(8)
  })
})
