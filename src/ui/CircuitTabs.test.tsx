// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { SUB_TYPE, useEditor } from '../editor/index.ts'
import { CircuitTabs } from './CircuitTabs.tsx'

beforeEach(() => {
  const editor = useEditor.getState()
  editor.newProject()
  editor.addCircuit('Half adder')
  editor.addCircuit('Counter')
  editor.selectCircuit('k1')
  editor.addComponent(SUB_TYPE, { x: 0, y: 0 }, 'k2')
})

const names = (): string[] =>
  within(screen.getByRole('navigation', { name: 'Circuits' }))
    .getAllByRole('button')
    .filter((button) => button.classList.contains('tab-name'))
    .map((button) => button.textContent ?? '')

function menuOf(name: string): HTMLElement {
  fireEvent.contextMenu(screen.getByRole('button', { name }))
  return screen.getByRole('menu', { name: `Circuit ${name}` })
}

describe('the menu of a circuit tab', () => {
  it('duplicates a circuit as the tab after it, and opens the copy', () => {
    render(<CircuitTabs />)
    fireEvent.click(within(menuOf('Half adder')).getByRole('menuitem', { name: 'Duplicate circuit' }))
    expect(names()).toEqual(['Main', 'Half adder', 'Half adder copy', 'Counter'])
    expect(useEditor.getState().circuits[useEditor.getState().active].name).toBe('Half adder copy')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('moves a tab left and right, offering only the ways it can go', () => {
    render(<CircuitTabs />)
    const first = menuOf('Main')
    expect(within(first).queryByRole('menuitem', { name: 'Move left' })).toBeNull()
    fireEvent.click(within(first).getByRole('menuitem', { name: 'Move right' }))
    expect(names()).toEqual(['Half adder', 'Main', 'Counter'])
    fireEvent.click(within(menuOf('Counter')).getByRole('menuitem', { name: 'Move left' }))
    expect(names()).toEqual(['Half adder', 'Counter', 'Main'])
  })

  it('lists where a circuit is used, each opening, and renames from the menu', () => {
    render(<CircuitTabs />)
    const menu = menuOf('Half adder')
    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeTruthy()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Used in one circuit' }))
    const users = screen.getByRole('menu', { name: 'Circuit Half adder' })
    fireEvent.click(within(users).getByRole('menuitem', { name: 'Main' }))
    expect(useEditor.getState().active).toBe('k1')

    fireEvent.click(within(menuOf('Counter')).getByRole('menuitem', { name: /Rename/ }))
    expect(useEditor.getState().active).toBe('k3')
    expect(screen.getByRole('textbox', { name: 'Circuit name' })).toBeTruthy()
  })

  it('opens from the menu key, and offers no delete for the last circuit', () => {
    useEditor.getState().newProject()
    render(<CircuitTabs />)
    act(() => {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Main' }), { code: 'ContextMenu' })
    })
    const menu = screen.getByRole('menu', { name: 'Circuit Main' })
    expect(within(menu).queryByRole('menuitem', { name: 'Delete circuit' })).toBeNull()
    expect(within(menu).queryByRole('menuitem', { name: /Move/ })).toBeNull()
  })
})
