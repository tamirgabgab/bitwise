import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLanguage } from '../i18n/index.ts'
import { fillTestsOffline, runTestsOffline } from './offline.ts'
import { gateBuilder } from './sumOfProducts.ts'
import { parseTests } from './testTable.ts'

const pin = (component: string, port: string) => ({ component, port })

function inverter() {
  const { doc, place, connect } = gateBuilder(2)
  const a = place('input', { label: 'a' })
  const not = place('not')
  const y = place('output', { label: 'y' })
  connect(pin(a, 'out'), pin(not, 'in'))
  connect(pin(not, 'out'), pin(y, 'in'))
  return doc()
}

afterEach(() => {
  setLanguage('en')
  vi.unstubAllGlobals()
})

describe('long runs off the page', () => {
  it('run in place where there is no worker, with the same answers', async () => {
    const doc = inverter()
    expect(await fillTestsOffline(doc, {}, 2)).toBe('a | y\n0 | 1\n1 | 0\n')
    const run = await runTestsOffline(doc, {}, 2, parseTests('a | y\n0 | 1\n1 | 1\n', doc, 2))
    expect(run).toMatchObject({ kind: 'ran', passed: 1, failed: 1 })
  })

  it('answer from the worker in the language it was told', async () => {
    const sent: unknown[] = []
    const scope = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: (data: unknown) => sent.push(data) }
    vi.stubGlobal('onmessage', null)
    vi.stubGlobal('postMessage', scope.postMessage)
    await import('./offline.worker.ts')
    const handle = (globalThis as unknown as { onmessage: (event: { data: unknown }) => void }).onmessage
    handle({ data: { kind: 'language', language: 'he', dictionary: { 'Name at least one output to check.': 'שם' } } })
    const doc = inverter()
    handle({ data: { kind: 'job', id: 7, job: { kind: 'fill-tests', doc, circuits: {}, radix: 2 } } })
    expect(sent).toEqual([{ id: 7, result: 'a | y\n0 | 1\n1 | 0\n' }])
  })
})
