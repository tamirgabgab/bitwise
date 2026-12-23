// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { EXAMPLES } from '../editor/index.ts'
import { useChrome } from './chrome.ts'
import { HomeScreen } from './HomeScreen.tsx'
import { useStorage } from './persistence.ts'

afterEach(() => {
  act(() => useChrome.getState().closeOverlay())
  useChrome.getState().setProjectOrder('saved')
  useStorage.setState({ ok: true, library: { open: null, projects: [], trash: [] } })
})

function home(projects: readonly { id: string; name: string; saved: number; pinned?: true }[] = []) {
  useStorage.setState({ ok: true, library: { open: null, projects, trash: [] } })
  render(<HomeScreen />)
  act(() => useChrome.getState().openHome())
}

describe('the home screen', () => {
  it('shows every example, and says when the browser keeps no project yet', () => {
    home()
    const examples = screen.getByRole('region', { name: /Examples/ })
    expect(within(examples).getAllByRole('listitem')).toHaveLength(EXAMPLES.length)
    expect(screen.getByText(/Nothing is kept yet/)).toBeTruthy()
  })

  it('lists the projects, the latest first', () => {
    home([
      { id: 'p1', name: 'Adder', saved: 1000 },
      { id: 'p2', name: 'Counter', saved: 2000 },
    ])
    const projects = screen.getByRole('region', { name: /Projects in this browser/ })
    const names = within(projects)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('.home-name')?.textContent)
    expect(names).toEqual(['Counter', 'Adder'])
  })

  it('lists pinned projects first, under a heading of their own, found like the rest', () => {
    home([
      { id: 'p1', name: 'Adder', saved: 1000, pinned: true },
      { id: 'p2', name: 'Counter', saved: 2000 },
      { id: 'p3', name: 'Clock', saved: 3000 },
    ])
    const list = (name: string) =>
      within(screen.getByRole('list', { name }))
        .getAllByRole('listitem')
        .map((item) => item.querySelector('.home-name')?.textContent)
    expect(list('Pinned 1')).toEqual(['Adder'])
    expect(list('Other projects 2')).toEqual(['Clock', 'Counter'])
    expect(screen.getByRole('button', { name: 'Unpin Adder' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Pin Counter' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find' }), { target: { value: 'c' } })
    expect(screen.queryByRole('list', { name: /Pinned/ })).toBeNull()
    expect(screen.queryByRole('heading', { name: /Other projects/ })).toBeNull()
  })

  it('finds a project by name, orders by name, and clears a search that finds nothing', () => {
    home([
      { id: 'p1', name: 'Ripple adder', saved: 3000 },
      { id: 'p2', name: 'Counter', saved: 2000 },
      { id: 'p3', name: 'Adder', saved: 1000 },
    ])
    const projects = screen.getByRole('region', { name: /Projects in this browser/ })
    const names = (): (string | null | undefined)[] =>
      within(projects)
        .queryAllByRole('listitem')
        .map((item) => item.querySelector('.home-name')?.textContent)
    fireEvent.change(screen.getByRole('combobox', { name: 'Order' }), { target: { value: 'name' } })
    expect(names()).toEqual(['Adder', 'Counter', 'Ripple adder'])
    expect(useChrome.getState().projectOrder).toBe('name')
    const find = screen.getByRole('searchbox', { name: 'Find' })
    fireEvent.change(find, { target: { value: 'ADD' } })
    expect(names()).toEqual(['Adder', 'Ripple adder'])
    fireEvent.change(find, { target: { value: 'clock' } })
    expect(names()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }))
    expect(names()).toHaveLength(3)
  })

  it('shows the trash only when something is in it', () => {
    home([{ id: 'p1', name: 'Adder', saved: 1000 }])
    expect(screen.queryByRole('heading', { name: /Trash/ })).toBeNull()
  })

  it('asks in place before the trash is emptied or one project deleted for good, and keeps them on no', () => {
    useStorage.setState({
      ok: true,
      library: {
        open: null,
        projects: [],
        trash: [
          { id: 'p1', name: 'Adder', saved: 1000, deleted: 2000 },
          { id: 'p2', name: 'Counter', saved: 1000, deleted: 3000 },
        ],
      },
    })
    render(<HomeScreen />)
    act(() => useChrome.getState().openHome())
    const trash = screen.getByRole('region', { name: /Trash/ })
    // The latest deleted first.
    expect([...trash.querySelectorAll('.home-name')].map((name) => name.textContent)).toEqual(['Counter', 'Adder'])

    fireEvent.click(within(trash).getByRole('button', { name: 'Empty the trash' }))
    const question = within(trash).getByRole('group', { name: 'Empty the trash' })
    expect(question.textContent).toMatch(/Delete all 2 projects in the trash for good/)
    // No second window opens over this one.
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.click(within(question).getByRole('button', { name: 'Keep them' }))
    expect(within(trash).queryByRole('group', { name: 'Empty the trash' })).toBeNull()

    fireEvent.click(within(trash).getByRole('button', { name: 'Delete Adder for good' }))
    const one = within(trash).getByRole('group', { name: 'Delete Adder for good' })
    expect(one.textContent).toMatch(/Delete “Adder” for good\? It cannot be brought back/)
    fireEvent.click(within(one).getByRole('button', { name: 'Keep it' }))
    expect(useStorage.getState().library.trash).toHaveLength(2)
    expect(within(trash).getByRole('button', { name: 'Bring back Adder' })).toBeTruthy()
  })

  it('warns when the browser is not keeping projects', () => {
    useStorage.setState({ ok: false })
    render(<HomeScreen />)
    act(() => useChrome.getState().openHome())
    expect(screen.getByText(/not keeping your projects/)).toBeTruthy()
  })
})
