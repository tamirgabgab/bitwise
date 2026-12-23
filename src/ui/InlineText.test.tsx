// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { TEXT_TYPE, canvasHooks, useEditor } from '../editor/index.ts'
import { InlineText } from './InlineText.tsx'
import { TextInspector } from './NoteInspector.tsx'

beforeEach(() => useEditor.getState().newProject())

/** Adds a text label and returns its id. */
function textLabel(): string {
  useEditor.getState().addComponent(TEXT_TYPE, { x: 4, y: 4 })
  return Object.values(useEditor.getState().doc.components).find((part) => part.type === TEXT_TYPE)!.id
}

describe('writing a text label in place', () => {
  it('keeps what was typed on Enter, as one edit', () => {
    const id = textLabel()
    render(<InlineText />)
    act(() => canvasHooks.editText?.(id))
    const field = screen.getByRole('textbox', { name: 'Text' })
    expect(document.activeElement).toBe(field)
    fireEvent.change(field, { target: { value: 'Carry chain' } })
    fireEvent.keyDown(field, { code: 'Enter' })
    expect(useEditor.getState().doc.components[id].text).toBe('Carry chain')
    expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull()
    act(() => useEditor.getState().undo())
    expect(useEditor.getState().doc.components[id].text).not.toBe('Carry chain')
  })

  it('puts the writing back on Escape', () => {
    const id = textLabel()
    const before = useEditor.getState().doc.components[id].text
    render(<InlineText />)
    act(() => canvasHooks.editText?.(id))
    const field = screen.getByRole('textbox', { name: 'Text' })
    fireEvent.change(field, { target: { value: 'Gone' } })
    fireEvent.keyDown(field, { code: 'Escape' })
    expect(useEditor.getState().doc.components[id].text).toBe(before)
    expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull()
  })
})

describe('the inspector of a text label', () => {
  it('sets its size and makes it bold', () => {
    const id = textLabel()
    const part = () => useEditor.getState().doc.components[id]
    const { rerender } = render(<TextInspector component={part()} active="a" />)
    fireEvent.change(screen.getByLabelText('Size'), { target: { value: '3' } })
    expect(part().params).toEqual({ size: 3 })
    rerender(<TextInspector component={part()} active="a" />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bold' }))
    expect(part().params).toEqual({ size: 3, bold: 1 })
    rerender(<TextInspector component={part()} active="a" />)
    // Back to the normal size, plain: nothing is left in its parameters.
    fireEvent.change(screen.getByLabelText('Size'), { target: { value: '1' } })
    rerender(<TextInspector component={part()} active="a" />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bold' }))
    expect(part().params).toEqual({})
  })
})

describe('the inspector beside writing changed elsewhere', () => {
  it('keeps writing changed on the canvas, and an undo of it', () => {
    const id = textLabel()
    const part = () => useEditor.getState().doc.components[id]
    const view = () => <TextInspector key={`a:${id}:${part().text}`} component={part()} active="a" />
    const { rerender } = render(view())
    act(() => useEditor.getState().setText(id, 'Written in place'))
    rerender(view())
    expect(part().text).toBe('Written in place')
    act(() => useEditor.getState().undo())
    rerender(view())
    expect(part().text).not.toBe('Written in place')
  })
})
