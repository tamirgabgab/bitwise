// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canvasHooks, useEditor } from '../editor/index.ts'
import { PartMenu } from './PartMenu.tsx'
import { useToasts } from './toasts.ts'

/** A new project with a switch wired to the first input of a two-input AND. */
beforeEach(() => {
  const editor = useEditor.getState()
  editor.newProject()
  editor.addComponent('input', { x: 0, y: 0 })
  editor.addComponent('and', { x: 8, y: 0 })
  const [input, and] = Object.keys(useEditor.getState().doc.components)
  useEditor.getState().connect(
    { kind: 'terminal', terminal: { kind: 'pin', component: input, port: 'out' } },
    { kind: 'terminal', terminal: { kind: 'pin', component: and, port: 'in0' } },
  )
})

afterEach(() => useToasts.setState({ toasts: [] }))

function openMenu(id: string): void {
  render(<PartMenu />)
  act(() => canvasHooks.partMenu?.(id, 20, 20))
}

describe('the menu of a part', () => {
  it('makes a gate another gate, keeping its wires, as one step of undo', () => {
    const [, and] = Object.keys(useEditor.getState().doc.components)
    openMenu(and)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Replace with…' }))
    expect(screen.getByRole('menu', { name: 'Replace with' })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'OR' }))
    const { doc, past } = useEditor.getState()
    expect(doc.components[and].type).toBe('or')
    expect(Object.keys(doc.wires)).toHaveLength(1)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(useToasts.getState().toasts).toHaveLength(0)
    useEditor.getState().undo()
    expect(useEditor.getState().doc.components[and].type).toBe('and')
    expect(past.length).toBe(useEditor.getState().past.length + 1)
  })

  it('says how many wires had to go', () => {
    const [, and] = Object.keys(useEditor.getState().doc.components)
    openMenu(and)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Replace with…' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'NOT' }))
    expect(Object.keys(useEditor.getState().doc.wires)).toHaveLength(0)
    expect(useToasts.getState().toasts.map((each) => each.message)).toEqual([
      'One wire had no pin on NOT to stay on and was taken away.',
    ])
  })

  it('goes back to the actions', () => {
    const [, and] = Object.keys(useEditor.getState().doc.components)
    openMenu(and)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Replace with…' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Back' }))
    expect(screen.getByRole('menuitem', { name: /^Rotate/ })).toBeTruthy()
  })
})
