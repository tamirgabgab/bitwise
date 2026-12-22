// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { packWord } from '../core/index.ts'
import { useEditor } from '../editor/index.ts'
import { resetEditor } from '../editor/store.ts'
import { AssemblerDialog } from './AssemblerDialog.tsx'
import { useChrome } from './chrome.ts'

beforeEach(() => {
  resetEditor()
  act(() => useEditor.getState().addComponent('rom', { x: 0, y: 0 }))
  act(() => useEditor.getState().setParams(rom().id, { width: 8 }))
})

afterEach(() => {
  act(() => useChrome.getState().closeOverlay())
})

function rom() {
  return Object.values(useEditor.getState().doc.components).find((part) => part.type === 'rom')!
}

function opened() {
  render(<AssemblerDialog />)
  act(() => useChrome.getState().openAssembler(rom().id))
  return screen.getByRole('textbox', { name: /One instruction a line/ }) as HTMLTextAreaElement
}

describe('the assembler window', () => {
  it('assembles a program into the words of the ROM, as one edit with its program', () => {
    const field = opened()
    fireEvent.change(field, { target: { value: 'top: ADD 3\nJMP top' } })
    expect(screen.getByText(/^2 words of /)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Assemble into the memory' }))
    const part = rom()
    expect(part.params.m0).toBe(packWord([1, 1, 0, 0, 0, 0, 0, 0]))
    expect(part.params.m1).toBe(packWord([0, 0, 0, 0, 1, 0, 0, 1]))
    expect(part.program?.source).toBe('top: ADD 3\nJMP top')
    act(() => useEditor.getState().undo())
    expect(rom().program).toBeUndefined()
    expect(rom().params.m0).toBe(0)
  })

  it('names a mistake with its line and holds back the words', () => {
    const field = opened()
    fireEvent.change(field, { target: { value: 'ADD 1\nFLY 2' } })
    expect(screen.getByText('Line 2: There is no instruction "FLY".')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Assemble into the memory' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('takes an instruction of the user own', () => {
    const field = opened()
    fireEvent.click(screen.getByRole('button', { name: 'Empty table' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add an instruction' }))
    const name = screen.getByRole('textbox', { name: 'Name of instruction 1' })
    fireEvent.blur(name, { target: { value: 'HALT' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'HALT takes an operand' }))
    fireEvent.change(field, { target: { value: 'HALT' } })
    expect(screen.getByText(/^1 words of /)).toBeTruthy()
  })
})
