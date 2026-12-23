// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetEditor } from '../editor/store.ts'
import { useChrome } from './chrome.ts'
import { Palette } from './Palette.tsx'
import { PartPicker } from './PartPicker.tsx'

beforeEach(() => {
  resetEditor()
  useChrome.setState({ favorites: [], recent: [], collapsed: [] })
})

afterEach(() => {
  act(() => useChrome.getState().closeOverlay())
  useChrome.setState({ favorites: [] })
})

/** The names of the parts in one section of the palette. */
function partsIn(id: string): string[] {
  const grid = document.getElementById(`palette-${id}`)
  if (!grid) return []
  return [...grid.querySelectorAll('.part')].map((part) => part.textContent ?? '')
}

describe('favorites', () => {
  it('a star marks a part, which then leads the palette in a section of its own', () => {
    render(<Palette />)
    expect(partsIn('favorites')).toEqual([])
    const star = screen.getAllByRole('button', { name: 'Add Counter to favorites' })[0]
    // Out of the keyboard's way: the part's menu does the same.
    expect(star.tabIndex).toBe(-1)
    fireEvent.click(star)
    expect(useChrome.getState().favorites).toEqual(['counter'])
    expect(partsIn('favorites')).toEqual(['Counter'])
    const sections = [...document.querySelectorAll('.palette-grid')].map((grid) => grid.id)
    expect(sections[0]).toBe('palette-favorites')

    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Counter from favorites' })[0])
    expect(partsIn('favorites')).toEqual([])
  })

  it('the menu of a part adds it to the favorites and takes it away', () => {
    render(<Palette />)
    const and = within(document.getElementById('palette-gates')!).getByRole('button', { name: 'AND' })
    fireEvent.contextMenu(and, { clientX: 40, clientY: 50 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to favorites' }))
    expect(useChrome.getState().favorites).toEqual(['and'])
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.contextMenu(and, { clientX: 40, clientY: 50 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from favorites' }))
    expect(useChrome.getState().favorites).toEqual([])
  })

  it('the window of every part has a star by each part and lists the favorites first', () => {
    render(<PartPicker />)
    act(() => useChrome.getState().openParts())
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Add RAM to favorites' })[0])
    expect(useChrome.getState().favorites).toEqual(['ram'])
    expect(within(dialog).getAllByRole('heading', { level: 3 })[0].textContent).toBe('Favorites')
    expect(within(dialog).getAllByRole('button', { name: 'Remove RAM from favorites' })[0].getAttribute('aria-pressed')).toBe('true')
  })
})
