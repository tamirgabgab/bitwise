// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useChrome } from './chrome.ts'
import { WhatsNewDialog } from './WhatsNewDialog.tsx'
import { LATEST_RELEASE, RELEASES, hasNews } from './whatsNew.ts'

afterEach(() => {
  act(() => useChrome.setState({ overlay: null, seenRelease: null, tourDone: false }))
})

describe('the notes of a release', () => {
  it('are news to whoever has not seen this release', () => {
    expect(hasNews(null)).toBe(true)
    expect(hasNews('0.1.0')).toBe(true)
    expect(hasNews(LATEST_RELEASE)).toBe(false)
    // Every release has something to say, and the newest is first.
    expect(RELEASES[0].version).toBe(LATEST_RELEASE)
    for (const release of RELEASES) expect(release.items.length).toBeGreaterThan(0)
  })

  it('are noted as seen once opened, and a first visit does not get them later', () => {
    act(() => useChrome.getState().openNews())
    expect(useChrome.getState().seenRelease).toBe(LATEST_RELEASE)
    expect(JSON.parse(localStorage.getItem('cedar-logic.chrome')!).seenRelease).toBe(LATEST_RELEASE)
    act(() => useChrome.setState({ seenRelease: null }))
    act(() => useChrome.getState().startTour())
    expect(useChrome.getState().seenRelease).toBe(LATEST_RELEASE)
  })

  it('list what is new, open the challenges and go on to the home screen', () => {
    render(<WhatsNewDialog />)
    act(() => useChrome.getState().openNews())
    expect(screen.getByRole('heading', { name: `New in Bitwise ${LATEST_RELEASE}` })).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(RELEASES[0].items.length)
    fireEvent.click(screen.getByRole('button', { name: 'Open the challenges' }))
    expect(useChrome.getState().overlay).toBe('challenges')
    act(() => useChrome.getState().openNews())
    fireEvent.click(screen.getByRole('button', { name: 'Go to the home screen' }))
    expect(useChrome.getState().overlay).toBe('home')
  })
})
