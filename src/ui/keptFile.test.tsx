// @vitest-environment jsdom
import './domTesting.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileHooks } from '../io/index.ts'
import { canKeepFile, keepFile, releaseKeptFile, stopKeepingFile, useKeptFile, writeKeptFile } from './keptFile.ts'
import { useToasts } from './toasts.ts'

/** What the stand-in file holds after each write, and whether writing it fails. */
let writes: string[] = []
let failing = false

function picker(name = 'adder.bitwise.json') {
  return vi.fn(async () => ({
    name,
    createWritable: async () => {
      let data = ''
      return {
        write: async (text: string) => {
          if (failing) throw new DOMException('Gone', 'NotAllowedError')
          data = text
        },
        close: async () => {
          writes.push(data)
        },
      }
    },
  }))
}

beforeEach(() => {
  writes = []
  failing = false
})

afterEach(() => {
  stopKeepingFile()
  vi.unstubAllGlobals()
  fileHooks.save = null
  useToasts.setState({ toasts: [] })
})

const messages = (): string[] => useToasts.getState().toasts.map((each) => each.message)

describe('keeping the project in a file', () => {
  it('is offered only where the browser lets the page write a picked file, never in the desktop app', () => {
    expect(canKeepFile()).toBe(false)
    vi.stubGlobal('showSaveFilePicker', picker())
    expect(canKeepFile()).toBe(true)
    fileHooks.save = () => {}
    expect(canKeepFile()).toBe(false)
  })

  it('writes the project at once and after each change, the latest last', async () => {
    vi.stubGlobal('showSaveFilePicker', picker())
    await keepFile('adder.bitwise.json', () => 'first')
    expect(useKeptFile.getState().name).toBe('adder.bitwise.json')
    expect(writes).toEqual(['first'])
    expect(messages()).toEqual(['Every change now goes to adder.bitwise.json, until this tab closes.'])
    void writeKeptFile('second')
    void writeKeptFile('third')
    await writeKeptFile('fourth')
    // Texts that come while a write is under way wait; only the latest of them is written.
    expect(writes).toEqual(['first', 'second', 'fourth'])
  })

  it('does nothing when the dialog is closed', async () => {
    vi.stubGlobal(
      'showSaveFilePicker',
      vi.fn(async () => {
        throw new DOMException('Closed', 'AbortError')
      }),
    )
    await keepFile('adder.bitwise.json', () => 'text')
    expect(useKeptFile.getState().name).toBeNull()
    expect(messages()).toEqual([])
  })

  it('stops and says so when the file can no longer be written', async () => {
    vi.stubGlobal('showSaveFilePicker', picker())
    await keepFile('adder.bitwise.json', () => 'first')
    failing = true
    await writeKeptFile('second')
    expect(useKeptFile.getState().name).toBeNull()
    expect(messages().at(-1)).toMatch(/^Stopped saving to adder\.bitwise\.json: the file could not be written/)
    await writeKeptFile('third')
    expect(writes).toEqual(['first'])
  })

  it('lets go of the file when another project opens', async () => {
    vi.stubGlobal('showSaveFilePicker', picker())
    await keepFile('adder.bitwise.json', () => 'first')
    releaseKeptFile()
    expect(useKeptFile.getState().name).toBeNull()
    expect(messages().at(-1)).toBe('Stopped saving to adder.bitwise.json: another project is open now.')
  })
})
