// @vitest-environment jsdom
import './domTesting.ts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useEditor } from '../editor/index.ts'
import { resetEditor } from '../editor/store.ts'
import { fileHooks } from '../io/index.ts'
import { MemoryEditor } from './MemoryEditor.tsx'

const saved: { name: string; text: string }[] = []

beforeEach(() => {
  resetEditor()
  saved.length = 0
  act(() => useEditor.getState().addComponent('rom', { x: 0, y: 0 }))
  act(() => useEditor.getState().setParams(rom().id, { width: 8, address: 2 }))
  fileHooks.save = (name, text) => saved.push({ name, text })
})

afterEach(() => {
  fileHooks.save = null
  fileHooks.pick = null
})

function rom() {
  return Object.values(useEditor.getState().doc.components).find((part) => part.type === 'rom')!
}

function shown() {
  return render(<MemoryEditor component={rom()} />)
}

describe('the words of a memory in files', () => {
  it('loads a hex image as one edit, the words it leaves out at 0', async () => {
    act(() => useEditor.getState().setParams(rom().id, { m3: 9 }))
    fileHooks.pick = async () => ({ name: 'program.hex', text: 'v2.0 raw\n89 11 A4\n' })
    shown()
    fireEvent.click(screen.getByRole('button', { name: 'Load a file' }))
    await waitFor(() => expect(rom().params.m0).toBe(0x89))
    expect([rom().params.m1, rom().params.m2, rom().params.m3]).toEqual([0x11, 0xa4, 0])
    act(() => useEditor.getState().undo())
    expect(rom().params.m3).toBe(9)
  })

  it('names the file and what is wrong with it, and changes nothing', async () => {
    fileHooks.pick = async () => ({ name: 'broken.ihex', text: ':0200000089110E\n' })
    shown()
    fireEvent.click(screen.getByRole('button', { name: 'Load a file' }))
    expect(await screen.findByText(/“broken.ihex”: Line 1: the checksum does not match/)).toBeTruthy()
    expect(rom().params.m0).toBe(0)
  })

  it('saves the words as a hex image and as Intel HEX', () => {
    act(() => useEditor.getState().setParams(rom().id, { m0: 0x89, m1: 0x11 }))
    shown()
    fireEvent.click(screen.getByRole('button', { name: 'Save as hex' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save as Intel HEX' }))
    expect(saved[0]).toEqual({ name: 'rom.hex', text: expect.stringMatching(/^v2\.0 raw\n89 11 /) })
    expect(saved[1].name).toBe('rom.ihex')
    expect(saved[1].text.startsWith(':0400000089110000')).toBe(true)
    expect(saved[1].text.endsWith(':00000001FF\n')).toBe(true)
  })
})
