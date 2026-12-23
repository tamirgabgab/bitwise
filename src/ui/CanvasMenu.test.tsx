// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canvasHooks, useEditor } from '../editor/index.ts'
import { terminalEnd } from '../editor/document.ts'
import { CanvasMenu } from './CanvasMenu.tsx'
import { useChrome } from './chrome.ts'
import { CommandPalette } from './CommandPalette.tsx'

beforeEach(() => useEditor.getState().newProject())
afterEach(() => act(() => useChrome.getState().closeOverlay()))

function menuAt(x: number, y: number): HTMLElement {
  render(<CanvasMenu />)
  act(() => canvasHooks.canvasMenu?.({ x, y }, 40, 40))
  return screen.getByRole('menu', { name: 'Canvas' })
}

describe('the menu of the empty canvas', () => {
  it('adds a text where the click was, and offers only what an empty drawing can use', () => {
    const menu = menuAt(6, 4)
    expect(within(menu).queryByRole('menuitem', { name: /Paste here/ })).toBeNull()
    expect(within(menu).queryByRole('menuitem', { name: /Select everything/ })).toBeNull()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Add a text here' }))
    const [text] = Object.values(useEditor.getState().doc.components)
    expect(text).toMatchObject({ type: 'text', pos: { x: 6, y: 4 } })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('pastes the clipboard on the spot, and opens quick add for that spot', () => {
    const editor = useEditor.getState()
    editor.addComponent('not', { x: 0, y: 0 })
    editor.selectAll()
    editor.copy()
    const menu = menuAt(20, 10)
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Paste here/ }))
    expect(useEditor.getState().doc.components.c2.pos).toEqual({ x: 20, y: 10 })

    fireEvent.click(within(menuAt(3, 3)).getByRole('menuitem', { name: /Add a part here/ }))
    expect(useChrome.getState().quickAdd).toEqual({ at: { x: 3, y: 3 } })
  })

  it('wires the part chosen in quick add to the pin a wire was drawn from', () => {
    const editor = useEditor.getState()
    editor.addComponent('input', { x: 0, y: 0 })
    render(<CanvasMenu />)
    render(<CommandPalette />)
    act(() => canvasHooks.wireToNothing?.({ kind: 'pin', component: 'c1', port: 'out' }, { x: 14, y: 2 }))
    const field = screen.getByRole('combobox')
    expect(field.getAttribute('placeholder')).toBe('Search parts to add on the end of the wire')
    fireEvent.change(field, { target: { value: 'not' } })
    fireEvent.keyDown(field, { code: 'Enter' })
    const { doc } = useEditor.getState()
    expect(doc.components.c2.type).toBe('not')
    expect(terminalEnd(doc, { kind: 'pin', component: 'c2', port: 'in' })?.pos).toEqual({ x: 14, y: 2 })
    expect(Object.keys(doc.wires)).toHaveLength(1)
  })
})
