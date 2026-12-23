// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useEditor } from '../editor/index.ts'
import { resetEditor } from '../editor/store.ts'
import { useChrome } from './chrome.ts'
import { pasteFromSystem } from './systemClipboard.ts'
import { TableDialog } from './TableDialog.tsx'

const ADDER = 'a\tb\tsum\tcarry\n0\t0\t0\t0\n0\t1\t1\t0\n1\t0\t1\t0\n1\t1\t0\t1'

beforeEach(() => resetEditor())

afterEach(() => {
  act(() => useChrome.getState().closeOverlay())
})

function opened(text: string) {
  render(<TableDialog />)
  act(() => useChrome.getState().openTable(text))
}

function heads(): string[] {
  const preview = screen.getByRole('region', { name: 'Preview' })
  return within(preview)
    .getAllByRole('columnheader')
    .map((cell) => `${cell.textContent}${cell.classList.contains('is-output') ? ' out' : ''}`)
}

describe('building a circuit from a table', () => {
  it('opens when a table is pasted, and not for other text', () => {
    expect(pasteFromSystem('just words')).toBe(false)
    expect(useChrome.getState().overlay).toBeNull()
    expect(pasteFromSystem(ADDER)).toBe(true)
    expect(useChrome.getState().overlay).toBe('table')
    expect(useChrome.getState().tableText).toBe(ADDER)
  })

  it('shows what it read, the last column the output, and moves the line between inputs and outputs', () => {
    opened(ADDER)
    expect(heads()).toEqual(['a', 'b', 'sum', 'carry out'])
    expect(screen.getByText('4 rows.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Inputs: lower' }))
    expect(heads()).toEqual(['a', 'b', 'sum out', 'carry out'])
  })

  it('builds a new circuit with a switch for each input and an output for each output, and opens it', () => {
    opened(ADDER)
    fireEvent.click(screen.getByRole('button', { name: 'Inputs: lower' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name of the circuit' }), { target: { value: 'Half adder' } })
    fireEvent.click(screen.getByRole('button', { name: 'Build circuit' }))
    const state = useEditor.getState()
    expect(state.circuits[state.active].name).toBe('Half adder')
    const parts = Object.values(state.doc.components)
    expect(parts.filter((part) => part.type === 'input').map((part) => part.label)).toEqual(['a', 'b'])
    expect(parts.filter((part) => part.type === 'output').map((part) => part.label)).toEqual(['sum', 'carry'])
    expect(useChrome.getState().overlay).toBeNull()
  })

  it('says what is wrong, and builds nothing', () => {
    opened('a,y\n0,1\n0,0')
    const before = useEditor.getState().order.length
    fireEvent.click(screen.getByRole('button', { name: 'Build circuit' }))
    expect(screen.getByText('Lines 2 and 3 give y different values for the same inputs.')).toBeTruthy()
    expect(useEditor.getState().order).toHaveLength(before)

    fireEvent.change(screen.getByRole('textbox', { name: /Table at radix 2/ }), { target: { value: 'a,y\n0,7' } })
    expect(screen.getByText('Line 2: “7” is not a digit at radix 2.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Build circuit' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('reads the first line as values when told it holds no names', () => {
    opened('0,1\n1,0')
    expect(heads()).toEqual(['A', 'Y out'])
    expect(screen.getByText('2 rows.')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'The first line names the columns' }))
    expect(heads()).toEqual(['0', '1 out'])
    expect(screen.getByText('1 row.')).toBeTruthy()
  })
})
