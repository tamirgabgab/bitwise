// @vitest-environment jsdom
import './domTesting.ts'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useEditor } from '../editor/index.ts'
import { useKeptFile } from './keptFile.ts'
import { useStorage } from './persistence.ts'
import { StatusBar } from './StatusBar.tsx'

describe('the status bar', () => {
  beforeEach(() => {
    useEditor.getState().newProject()
    useKeptFile.setState({ name: null })
    useStorage.setState({ ok: true, savedAt: null })
  })

  it('says nothing of saving before the first save', () => {
    render(<StatusBar />)
    expect(screen.queryByText(/^Saved/)).toBeNull()
  })

  it('says when the project was last kept in the browser', () => {
    render(<StatusBar />)
    act(() => useStorage.setState({ savedAt: Date.now() }))
    expect(screen.getByText('Saved just now')).toBeTruthy()
    act(() => useStorage.setState({ savedAt: Date.now() - 5.5 * 60_000 }))
    expect(screen.getByText('Saved 5 minutes ago')).toBeTruthy()
  })

  it('says plainly that saving failed, and not when it last worked', () => {
    render(<StatusBar />)
    act(() => useStorage.setState({ ok: false, savedAt: Date.now() }))
    expect(screen.queryByText(/^Saved/)).toBeNull()
    expect(screen.getByText('Not saved in this browser')).toBeTruthy()
  })

  it('names the file instead while every change goes to one', () => {
    render(<StatusBar />)
    act(() => {
      useStorage.setState({ savedAt: Date.now() })
      useKeptFile.setState({ name: 'adder.bitwise.json' })
    })
    expect(screen.queryByText(/^Saved/)).toBeNull()
    expect(screen.getByText('Saving to adder.bitwise.json')).toBeTruthy()
  })
})
