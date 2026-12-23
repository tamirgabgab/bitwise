import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditor } from '../editor/index.ts'
import { watchSteps } from './stepNotes.ts'
import { useToasts } from './toasts.ts'

const messages = (): string[] => useToasts.getState().toasts.map((item) => item.message)

describe('the notes of undo and redo', () => {
  let stop: () => void
  beforeEach(() => {
    vi.useFakeTimers()
    useToasts.setState({ toasts: [] })
    useEditor.getState().newProject()
    stop = watchSteps()
  })
  afterEach(() => {
    stop()
    vi.useRealTimers()
  })

  it('names the step an undo took back, and the one a redo did again', () => {
    useEditor.getState().addComponent('and', { x: 0, y: 0 })
    expect(messages()).toEqual([])
    useEditor.getState().undo()
    expect(messages()).toEqual(['Undid: Add AND'])
    useEditor.getState().redo()
    expect(messages()).toEqual(['Redid: Add AND'])
  })

  it('leaves one note however many steps are taken', () => {
    useEditor.getState().addComponent('and', { x: 0, y: 0 })
    useEditor.getState().addComponent('or', { x: 8, y: 0 })
    useEditor.getState().undo()
    useEditor.getState().undo()
    expect(messages()).toEqual(['Undid: Add AND'])
  })

  it('says nothing when there is no step to take', () => {
    useEditor.getState().undo()
    useEditor.getState().redo()
    expect(messages()).toEqual([])
  })
})
