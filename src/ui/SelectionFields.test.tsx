// @vitest-environment jsdom
import './domTesting.ts'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useEditor } from '../editor/index.ts'
import { SelectionFields } from './SelectionFields.tsx'

let ids: string[] = []

/** A new project with an AND of two inputs, an AND of three and a switch, all selected. */
beforeEach(() => {
  const editor = useEditor.getState()
  editor.newProject()
  editor.addComponent('and', { x: 0, y: 0 })
  editor.addComponent('and', { x: 0, y: 6 })
  editor.addComponent('input', { x: -8, y: 0 })
  ids = Object.keys(useEditor.getState().doc.components)
  useEditor.getState().setParams(ids[1], { inputs: 3 })
  useEditor.getState().setSelection(ids)
})

describe('the fields of several selected parts', () => {
  it('shows only what every part has, empty where they differ', () => {
    render(<SelectionFields />)
    expect(screen.getByRole('textbox', { name: 'Width (digits)' })).toHaveProperty('value', '1')
    expect(screen.queryByRole('textbox', { name: 'Inputs' })).toBeNull()
    // The switch has no delay worth setting, the two gates have the same.
    expect(screen.getByRole('textbox', { name: 'Delay' })).toHaveProperty('value', '1')
  })

  it('gives a value to every part as one step of undo', () => {
    render(<SelectionFields />)
    const width = screen.getByRole('textbox', { name: 'Width (digits)' })
    const steps = useEditor.getState().past.length
    fireEvent.change(width, { target: { value: '4' } })
    fireEvent.keyDown(width, { code: 'Enter' })
    const { doc, past } = useEditor.getState()
    expect(ids.map((id) => doc.components[id].params.width)).toEqual([4, 4, 4])
    expect(past.length).toBe(steps + 1)
  })

  it('leaves a number the parts differ on empty, and sets it for all', () => {
    useEditor.getState().setSelection(ids.slice(0, 2))
    render(<SelectionFields />)
    const inputs = screen.getByRole('textbox', { name: 'Inputs' })
    expect(inputs).toHaveProperty('value', '')
    expect(inputs.getAttribute('placeholder')).toBe('Mixed')
    fireEvent.click(screen.getByRole('button', { name: 'Inputs: higher' }))
    const { doc } = useEditor.getState()
    expect(doc.components[ids[0]].params.inputs).toBe(3)
    expect(doc.components[ids[1]].params.inputs).toBe(3)
  })
})
