// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { tableCell } from '../core/index.ts'
import { useEditor } from '../editor/index.ts'
import { resetEditor } from '../editor/store.ts'
import { TableEditor } from './TableEditor.tsx'
import { useToasts } from './toasts.ts'

beforeEach(() => {
  resetEditor()
  useToasts.setState({ toasts: [] })
  act(() => useEditor.getState().addComponent('table', { x: 0, y: 0 }))
})

function gate() {
  return Object.values(useEditor.getState().doc.components).find((part) => part.type === 'table')!
}

function paste(text: string): void {
  render(<TableEditor component={gate()} />)
  const cell = screen.getByRole('button', { name: /^in0 0, in1 0/ })
  fireEvent.paste(cell, { clipboardData: { getData: () => text } })
}

describe('pasting into a table gate', () => {
  it('fills the answers from rows of in0, in1 and the answer, as one edit', () => {
    const before = useEditor.getState().past.length
    paste('in0\tin1\tout\n0\t0\t0\n0\t1\t1\n1\t0\t1\n1\t1\t0')
    const params = gate().params
    expect([tableCell(2, 0, 0), tableCell(2, 0, 1), tableCell(2, 1, 0), tableCell(2, 1, 1)].map((key) => params[key])).toEqual([0, 1, 1, 0])
    expect(useEditor.getState().past.length).toBe(before + 1)
    expect(useToasts.getState().toasts.map((toast) => toast.message)).toEqual(['Filled the table from the pasted rows'])
  })

  it('says why a table of another shape does not fit, and changes nothing', () => {
    const before = gate().params
    paste('a,y\n0,1')
    expect(gate().params).toEqual(before)
    expect(useToasts.getState().toasts.map((toast) => toast.message)).toEqual([
      'A table gate of two inputs takes three columns: the inputs, then the answer.',
    ])
  })
})
