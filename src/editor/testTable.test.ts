import { describe, expect, it } from 'vitest'
import type { CircuitDoc } from './document.ts'
import { gateBuilder } from './sumOfProducts.ts'
import { MAX_FILLED_ROWS, fillTests, parseTests, runTests } from './testTable.ts'

const pin = (component: string, port: string) => ({ component, port })

function halfAdder(): CircuitDoc {
  const { doc, place, connect } = gateBuilder(2)
  const a = place('input', { label: 'a' })
  const b = place('input', { label: 'b' })
  const xor = place('xor')
  const and = place('and')
  const sum = place('output', { label: 'sum' })
  const carry = place('output', { label: 'carry' })
  connect(pin(a, 'out'), pin(xor, 'in0'))
  connect(pin(b, 'out'), pin(xor, 'in1'))
  connect(pin(a, 'out'), pin(and, 'in0'))
  connect(pin(b, 'out'), pin(and, 'in1'))
  connect(pin(xor, 'out'), pin(sum, 'in'))
  connect(pin(and, 'out'), pin(carry, 'in'))
  return doc()
}

/** A T flip-flop toggled by a switch on its clock, its output shown. */
function toggle(): CircuitDoc {
  const { doc, place, connect } = gateBuilder(2)
  const clk = place('input', { label: 'clk' })
  const one = place('const', { params: { value: 1 } })
  const flip = place('tff')
  const q = place('output', { label: 'q' })
  connect(pin(clk, 'out'), pin(flip, 'clk'))
  connect(pin(one, 'out'), pin(flip, 't'))
  connect(pin(flip, 'q'), pin(q, 'in'))
  return doc()
}

const run = (doc: CircuitDoc, text: string) => runTests(doc, {}, 2, parseTests(text, doc, 2))

describe('test tables', () => {
  it('passes every row a circuit meets', () => {
    const result = run(halfAdder(), 'a b | sum carry\n0 0 | 0 0\n0 1 | 1 0\n1 0 | 1 0\n1 1 | 0 1\n')
    expect(result).toMatchObject({ kind: 'ran', passed: 4, failed: 0 })
  })

  it('fails a row with what the output should show and what it showed', () => {
    const result = run(halfAdder(), '# wrong on purpose\na b sum carry\n1 1 1 1\n')
    expect(result).toEqual({
      kind: 'ran',
      passed: 0,
      failed: 1,
      rows: [{ line: 3, passed: false, misses: [{ column: 'sum', expected: '1', got: '0' }] }],
    })
  })

  it('takes - as any value, and runs the rows in order so memory carries over', () => {
    expect(run(halfAdder(), 'a b sum carry\n1 1 - 1\n')).toMatchObject({ passed: 1 })
    expect(run(toggle(), 'clk q\nC 1\nC 0\n0 0\nC 1\n')).toMatchObject({ kind: 'ran', passed: 4, failed: 0 })
  })

  it('says which line is wrong and why', () => {
    const doc = halfAdder()
    expect(parseTests('a nothing\n', doc, 2)).toMatchObject({ kind: 'error', line: 1 })
    expect(parseTests('a b\n0 0\n', doc, 2)).toMatchObject({ kind: 'error', line: 1 })
    expect(parseTests('a b sum\n0 0\n', doc, 2)).toMatchObject({ kind: 'error', line: 2 })
    expect(parseTests('a b sum\n0 2 0\n', doc, 2)).toMatchObject({ kind: 'error', line: 2 })
    expect(parseTests('  \n# only a note\n', doc, 2)).toEqual({ kind: 'empty' })
  })

  it('fills a table from the circuit as it behaves now', () => {
    const doc = halfAdder()
    const text = fillTests(doc, {}, 2)
    expect(text).toBe('a b | sum carry\n0 0 | 0 0\n0 1 | 1 0\n1 0 | 1 0\n1 1 | 0 1\n')
    expect(run(doc, text)).toMatchObject({ passed: 4, failed: 0 })
  })

  it('fills only the names when there would be too many rows', () => {
    const { doc, place } = gateBuilder(2)
    place('input', { label: 'x', params: { width: 7 } })
    place('output', { label: 'y' })
    expect(2 ** 7).toBeGreaterThan(MAX_FILLED_ROWS)
    expect(fillTests(doc(), {}, 2)).toBe('x | y\n0000000 | -\n')
  })
})
