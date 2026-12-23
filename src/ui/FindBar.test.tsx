// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canvasRuntime, useEditor, useFindMarks } from '../editor/index.ts'
import type { CanvasRuntime } from '../editor/runtime.ts'
import { listenForChromeKeys, useChrome } from './chrome.ts'
import { FindBar } from './FindBar.tsx'

let zooms = 0

/** Main holds two ANDs and a switch; a second circuit holds one more AND. */
beforeEach(() => {
  const editor = useEditor.getState()
  editor.newProject()
  editor.addComponent('and', { x: 0, y: 8 })
  editor.addComponent('input', { x: 0, y: 0 })
  editor.addComponent('and', { x: 0, y: 16 })
  const main = useEditor.getState().active
  const other = useEditor.getState().addCircuit('Adder')
  useEditor.getState().addComponent('and', { x: 0, y: 0 })
  useEditor.getState().selectCircuit(main)
  zooms = 0
  canvasRuntime.current = { zoomToSelection: () => zooms++ } as unknown as CanvasRuntime
  void other
})

afterEach(() => {
  act(() => useChrome.setState({ finding: false, findQuery: '' }))
  canvasRuntime.current = null
})

function typeIn(text: string): HTMLInputElement {
  const field = screen.getByRole('searchbox', { name: 'Find in the project' }) as HTMLInputElement
  fireEvent.change(field, { target: { value: text } })
  return field
}

describe('the search bar', () => {
  it('opens with Ctrl+F, rings what it found here and counts what is elsewhere', () => {
    const stop = listenForChromeKeys()
    render(<FindBar />)
    expect(screen.queryByRole('search')).toBeNull()
    act(() => void fireEvent.keyDown(window, { code: 'KeyF', ctrlKey: true }))
    stop()
    const field = typeIn('and')
    expect(document.activeElement).toBe(field)
    expect(screen.getByText('3 found, 1 in other circuits')).toBeTruthy()
    const marks = useFindMarks.getState()
    expect(marks.circuit).toBe(useEditor.getState().active)
    expect(marks.parts.size).toBe(2)
    typeIn('nothing like it')
    expect(screen.getByText('Nothing found')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Next match' })).toHaveProperty('disabled', true)
  })

  it('Enter selects each in turn, opening the other circuit, and glides to it', async () => {
    act(() => useChrome.getState().openFind())
    render(<FindBar />)
    const main = useEditor.getState().active
    const [first, , last] = Object.keys(useEditor.getState().doc.components)
    const field = typeIn('and')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect([...useEditor.getState().selection]).toEqual([first])
    expect(screen.getByText('1 of 3')).toBeTruthy()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect([...useEditor.getState().selection]).toEqual([last])
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(useEditor.getState().active).not.toBe(main)
    expect(useEditor.getState().selection.size).toBe(1)
    expect(screen.getByText('3 of 3')).toBeTruthy()
    // Back, the other way round, to the first circuit.
    fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })
    expect(useEditor.getState().active).toBe(main)
    expect([...useEditor.getState().selection]).toEqual([last])
    // Once the inspector has opened beside the canvas.
    await waitFor(() => expect(zooms).toBe(4))
  })

  it('Escape closes it and takes the rings away', () => {
    act(() => useChrome.getState().openFind())
    render(<FindBar />)
    const field = typeIn('and')
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('search')).toBeNull()
    expect(useFindMarks.getState().circuit).toBeNull()
    // The query waits for the next time.
    expect(useChrome.getState().findQuery).toBe('and')
  })
})
