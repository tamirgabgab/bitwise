// @vitest-environment jsdom
import './domTesting.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canvasRuntime, useEditor } from '../editor/index.ts'
import { copyCircuitPicture } from './persistence.ts'
import { useToasts } from './toasts.ts'

const png = vi.fn<(selection?: boolean) => Promise<Blob | null>>()
const written: unknown[] = []

/** A canvas that draws a picture, and a clipboard that keeps what it is given. */
beforeEach(() => {
  png.mockReset()
  png.mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
  written.length = 0
  canvasRuntime.current = { png } as unknown as typeof canvasRuntime.current
  vi.stubGlobal(
    'ClipboardItem',
    class {
      readonly items: Record<string, Promise<Blob>>
      constructor(items: Record<string, Promise<Blob>>) {
        this.items = items
      }
    },
  )
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      write: async (items: { items: Record<string, Promise<Blob>> }[]) => {
        for (const item of items) written.push(await item.items['image/png'])
      },
    },
  })
  useEditor.getState().newProject()
})

afterEach(() => {
  canvasRuntime.current = null
  vi.unstubAllGlobals()
  useToasts.setState({ toasts: [] })
})

const messages = (): string[] => useToasts.getState().toasts.map((each) => each.message)

describe('copying a picture', () => {
  it('puts a PNG of the selection on the clipboard', async () => {
    useEditor.getState().addComponent('and', { x: 0, y: 0 })
    useEditor.getState().selectAll()
    await copyCircuitPicture()
    expect(png).toHaveBeenCalledWith(true)
    expect(written).toHaveLength(1)
    expect(messages()).toEqual(['Copied a picture of the selection.'])
  })

  it('names the whole circuit when nothing is selected', async () => {
    await copyCircuitPicture()
    expect(messages()).toEqual(['Copied a picture of the circuit.'])
  })

  it('says so when the browser keeps pictures off the clipboard', async () => {
    vi.stubGlobal('ClipboardItem', undefined)
    await copyCircuitPicture()
    expect(written).toHaveLength(0)
    expect(messages()[0]).toMatch(/^This browser does not let the page put a picture on the clipboard/)
  })

  it('says so when no picture could be drawn', async () => {
    png.mockResolvedValue(null)
    await copyCircuitPicture()
    expect(messages()[0]).toMatch(/^This browser does not let/)
  })
})
