// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { canvasHooks, colorAt, isWatched, toggleWatch, useEditor } from '../editor/index.ts'
import { WireMenu } from './WireMenu.tsx'

/** A new project with a switch wired to a NOT; the one wire's id. */
let wire = ''
beforeEach(() => {
  const editor = useEditor.getState()
  editor.newProject()
  editor.addComponent('input', { x: 0, y: 0 })
  editor.addComponent('not', { x: 8, y: 0 })
  const [input, not] = Object.keys(useEditor.getState().doc.components)
  useEditor.getState().connect(
    { kind: 'terminal', terminal: { kind: 'pin', component: input, port: 'out' } },
    { kind: 'terminal', terminal: { kind: 'pin', component: not, port: 'in' } },
  )
  wire = Object.keys(useEditor.getState().doc.wires)[0]
})

function openMenu(): void {
  render(<WireMenu />)
  act(() => canvasHooks.wireMenu?.(wire, 20, 20))
}

const terminal = () => useEditor.getState().doc.wires[wire].from

describe('the menu of a wire', () => {
  it('shows the wire in the timing diagram, and offers to hide it the next time', () => {
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show in the timing diagram' }))
    expect(isWatched(terminal())).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
    act(() => canvasHooks.wireMenu?.(wire, 20, 20))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide from the timing diagram' }))
    expect(isWatched(terminal())).toBe(false)
  })

  it('gives the net a color from a page of its own, marking the one in effect', () => {
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Net color…' }))
    expect(screen.getByRole('menu', { name: 'Net color' })).toBeTruthy()
    expect(screen.getByRole('menuitemradio', { name: 'None' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Blue' }))
    expect(colorAt(useEditor.getState().doc, terminal())).toBe(4)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('offers how to write a value only on a bus', () => {
    openMenu()
    expect(screen.queryByRole('menuitem', { name: 'Write it as…' })).toBeNull()
  })

  it('takes the wire away as one step of undo', () => {
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /^Disconnect/ }))
    expect(Object.keys(useEditor.getState().doc.wires)).toHaveLength(0)
    useEditor.getState().undo()
    expect(Object.keys(useEditor.getState().doc.wires)).toHaveLength(1)
  })

  it('goes back from a page of choices and closes on Escape', () => {
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Net color…' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Back' }))
    expect(screen.getByRole('menu', { name: 'Wire' })).toBeTruthy()
    fireEvent.keyDown(window, { code: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

// Watching is kept by the session, not the project: leave none behind.
beforeEach(() => {
  const from = useEditor.getState().doc.wires[wire]?.from
  if (from && isWatched(from)) toggleWatch(from)
})
