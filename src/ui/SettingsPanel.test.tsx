// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useEditor } from '../editor/index.ts'
import { language, t } from '../i18n/index.ts'
import { speak } from './language.ts'
import { useChrome } from './chrome.ts'
import { SettingsPanel } from './SettingsPanel.tsx'
import { applyUiSize, chromeLength, uiZoom } from './uiSize.ts'

afterEach(async () => {
  await act(() => speak('en'))
  localStorage.clear()
})

describe('the choice of language in the settings', () => {
  it('names each language in itself', () => {
    render(<SettingsPanel onClose={() => {}} />)
    const field = screen.getByRole('combobox', { name: 'Language' })
    const names = [...field.querySelectorAll('option')].map((option) => [option.lang, option.textContent])
    expect(names).toEqual([
      ['en', 'English'],
      ['he', 'עברית'],
    ])
  })

  it('speaks Hebrew once it is chosen: right to left, and remembered', async () => {
    render(<SettingsPanel onClose={() => {}} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'he' } })
    await waitFor(() => expect(document.documentElement.dir).toBe('rtl'))
    expect(document.documentElement.lang).toBe('he')
    expect(language()).toBe('he')
    expect(t('Language')).toBe('שפה')
    expect(localStorage.getItem('cedar-logic.language')).toBe('he')
  })
})

describe('the colors safe for color blindness', () => {
  it('are an app preference, remembered, and stand in for the project\'s own colors', () => {
    useEditor.getState().newProject()
    useEditor.getState().setRadix(3)
    render(<SettingsPanel onClose={() => {}} />)
    expect(screen.getAllByLabelText(/Color of value/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Colors safe for color blindness' }))
    expect(useEditor.getState().valueColors).toBe('safe')
    expect(localStorage.getItem('cedar-logic.value-colors')).toBe('safe')
    // The project's colors cannot be edited while the safe ones are shown.
    expect(screen.queryAllByLabelText(/Color of value/)).toHaveLength(0)
    expect(screen.getByText(/Shown in the colors safe for color blindness/)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Colors safe for color blindness' }))
    expect(useEditor.getState().valueColors).toBe('standard')
    expect(localStorage.getItem('cedar-logic.value-colors')).toBeNull()
  })
})

describe('the interface size', () => {
  it('is kept with the chrome and put on the page, where the CSS magnifies the chrome', () => {
    render(<SettingsPanel onClose={() => {}} />)
    const field = screen.getByRole('combobox', { name: 'Interface size' })
    expect([...field.querySelectorAll('option')].map((option) => option.textContent)).toEqual([
      'Small',
      'Normal',
      'Large',
      'Larger',
    ])
    fireEvent.change(field, { target: { value: 'larger' } })
    expect(useChrome.getState().uiSize).toBe('larger')
    expect(JSON.parse(localStorage.getItem('cedar-logic.chrome') ?? '{}').uiSize).toBe('larger')
    applyUiSize(useChrome.getState().uiSize)
    expect(document.documentElement.dataset.uiSize).toBe('larger')
    expect(uiZoom()).toBe(1.3)
    // A place on the screen, as a length inside the magnified chrome.
    expect(chromeLength(130)).toBeCloseTo(100)
    useChrome.getState().setUiSize('normal')
    applyUiSize('normal')
    expect(document.documentElement.dataset.uiSize).toBeUndefined()
    expect(uiZoom()).toBe(1)
  })
})
