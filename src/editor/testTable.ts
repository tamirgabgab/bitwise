import { Z, formatSignal, parseSignal } from '../core/index.ts'
import type { Signal } from '../core/index.ts'
import { msg, t } from '../i18n/index.ts'
import { terminalKey } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { SimBridge } from './simBridge.ts'
import { interfaceOf } from './subcircuit.ts'
import type { Circuits } from './subcircuit.ts'

/*
 * A test table: rows of values for the switches of a circuit and the
 * values its outputs should then show, kept with the circuit as text and
 * run against it, each row passed or failed.
 *
 *     # a half adder
 *     a b | sum carry
 *     0 0 | 0   0
 *     1 1 | 0   1
 *
 * The first line that is not a comment names the columns: a switch or an
 * output, by its name. Each line after it is a row, its values in the
 * circuit's radix, the most significant digit first. In a switch's column
 * `C` gives a clock pulse: up to the top value and back to 0. In an
 * output's column `-` means any value. A `|` is only for the eye. The rows
 * run in order on one circuit, so a memory keeps its value from one row to
 * the next.
 */

/** The longest a test table may be, in characters. The same as the strict reader's. */
export const MAX_TESTS_LENGTH = 8000

/** The most rows a table's text is filled with from the circuit. */
export const MAX_FILLED_ROWS = 64

export interface TestColumn {
  readonly name: string
  /** The id of the switch or the output part. */
  readonly part: string
  readonly kind: 'in' | 'out'
  readonly width: number
}

export interface TestRow {
  /** The line of the text the row is on, from 1. */
  readonly line: number
  readonly cells: readonly string[]
}

export type ParsedTests =
  | { readonly kind: 'table'; readonly columns: readonly TestColumn[]; readonly rows: readonly TestRow[] }
  | { readonly kind: 'empty' }
  | { readonly kind: 'error'; readonly line: number; readonly message: string }

/** What one row did. */
export interface RowResult {
  readonly line: number
  readonly passed: boolean
  /** The outputs that showed something else: each column, what it should show and what it showed. */
  readonly misses: readonly { readonly column: string; readonly expected: string; readonly got: string }[]
}

export type TestRun =
  | { readonly kind: 'ran'; readonly rows: readonly RowResult[]; readonly passed: number; readonly failed: number }
  | { readonly kind: 'error'; readonly line: number; readonly message: string }

const NOT_SETTLED = msg('The circuit does not settle here: some of its wires keep changing. A running clock never settles; give the clock a switch instead, or use C.')

/** The words of a line, without the bars that are only for the eye. */
function wordsOf(line: string): string[] {
  return line
    .replace(/\|/g, ' ')
    .split(/\s+/)
    .filter((word) => word !== '')
}

/** The columns a circuit offers: its switches and its outputs, by name. */
export function testColumns(doc: CircuitDoc): TestColumn[] {
  const pins = interfaceOf(doc)
  const width = (part: string): number => doc.components[part]?.params.width ?? 1
  return [
    ...pins.inputs.map((pin): TestColumn => ({ name: pin.label, part: pin.port, kind: 'in', width: width(pin.port) })),
    ...pins.outputs.map((pin): TestColumn => ({ name: pin.label, part: pin.port, kind: 'out', width: width(pin.port) })),
  ]
}

/** Reads a test table against the switches and outputs of `doc`. */
export function parseTests(text: string, doc: CircuitDoc, radix: number): ParsedTests {
  const offered = testColumns(doc)
  const lines = text.split('\n')
  let columns: TestColumn[] | undefined
  const rows: TestRow[] = []
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/#.*/, '').trim()
    if (line === '') continue
    const words = wordsOf(line)
    if (!columns) {
      columns = []
      for (const word of words) {
        const column = offered.find((each) => each.name.toLowerCase() === word.toLowerCase())
        if (!column) {
          return {
            kind: 'error',
            line: index + 1,
            message: t('No switch or output is called “{name}”.', { name: word }),
          }
        }
        if (columns.includes(column)) {
          return { kind: 'error', line: index + 1, message: t('“{name}” is named twice.', { name: word }) }
        }
        columns.push(column)
      }
      if (!columns.some((column) => column.kind === 'out')) {
        return { kind: 'error', line: index + 1, message: t('Name at least one output to check.') }
      }
      continue
    }
    if (words.length !== columns.length) {
      return {
        kind: 'error',
        line: index + 1,
        message: t('This row has {got} values, and the table has {count} columns.', {
          got: words.length,
          count: columns.length,
        }),
      }
    }
    for (let cell = 0; cell < words.length; cell++) {
      const column = columns[cell]
      const word = words[cell]
      if (column.kind === 'in' && word.toUpperCase() === 'C' && column.width === 1) continue
      if (column.kind === 'out' && word === '-') continue
      if (!readsAs(word, column.width, radix)) {
        return {
          kind: 'error',
          line: index + 1,
          message: t('“{value}” is no value for {name}: it takes {width} digits of radix {radix}.', {
            value: word,
            name: column.name,
            width: column.width,
            radix,
          }),
        }
      }
    }
    rows.push({ line: index + 1, cells: words })
  }
  if (!columns) return { kind: 'empty' }
  return { kind: 'table', columns, rows }
}

/** Whether a word is `width` digits of the radix (X and Z allowed). */
function readsAs(word: string, width: number, radix: number): boolean {
  if (word.length !== width) return false
  try {
    parseSignal(word, radix)
    return true
  } catch {
    return false
  }
}

/** Runs a test table on a fresh copy of the circuit, row after row. */
export function runTests(doc: CircuitDoc, circuits: Circuits, radix: number, tests: ParsedTests): TestRun | undefined {
  if (tests.kind === 'error') return { kind: 'error', line: tests.line, message: tests.message }
  if (tests.kind === 'empty') return undefined
  const bridge = new SimBridge()
  bridge.sim.setRadix(radix)
  bridge.sync(doc, circuits)
  const top = (radix - 1).toString(16).toUpperCase()
  const settle = (): boolean => bridge.sim.settle()
  if (!settle()) return { kind: 'error', line: tests.rows[0]?.line ?? 1, message: t(NOT_SETTLED) }
  const results: RowResult[] = []
  for (const row of tests.rows) {
    const pulses: string[] = []
    tests.columns.forEach((column, index) => {
      if (column.kind !== 'in') return
      const cell = row.cells[index]
      if (cell.toUpperCase() === 'C') pulses.push(column.part)
      else bridge.setInput(column.part, cell)
    })
    if (!settle()) return { kind: 'error', line: row.line, message: t(NOT_SETTLED) }
    for (const part of pulses) {
      bridge.setInput(part, top)
      if (!settle()) return { kind: 'error', line: row.line, message: t(NOT_SETTLED) }
      bridge.setInput(part, '0')
      if (!settle()) return { kind: 'error', line: row.line, message: t(NOT_SETTLED) }
    }
    const misses: { column: string; expected: string; got: string }[] = []
    tests.columns.forEach((column, index) => {
      if (column.kind !== 'out' || row.cells[index] === '-') return
      const got = shownAt(bridge, column)
      const expected = parseSignal(row.cells[index], radix)
      if (formatSignal(got) !== formatSignal(expected)) {
        misses.push({ column: column.name, expected: formatSignal(expected), got: formatSignal(got) })
      }
    })
    results.push({ line: row.line, passed: misses.length === 0, misses })
  }
  const passed = results.filter((row) => row.passed).length
  return { kind: 'ran', rows: results, passed, failed: results.length - passed }
}

/** What an output part shows. */
function shownAt(bridge: SimBridge, column: TestColumn): Signal {
  const probe = bridge.probeTerminal(terminalKey({ kind: 'pin', component: column.part, port: 'in' }))
  return probe?.value ?? Array.from({ length: column.width }, () => Z)
}

/**
 * A table for the circuit as it behaves now: every switch and output named,
 * and a row for each value the switches can take, its outputs as the
 * circuit shows them. With too many rows, or a circuit that does not
 * settle, only the names and one row to fill in.
 */
export function fillTests(doc: CircuitDoc, circuits: Circuits, radix: number): string {
  const columns = testColumns(doc)
  const ins = columns.filter((column) => column.kind === 'in')
  const outs = columns.filter((column) => column.kind === 'out')
  const head = `${ins.map((column) => column.name).join(' ')} | ${outs.map((column) => column.name).join(' ')}`.trim()
  const digits = ins.reduce((sum, column) => sum + column.width, 0)
  const blank = `${ins.map((column) => '0'.repeat(column.width)).join(' ')} | ${outs.map(() => '-').join(' ')}`
  if (outs.length === 0 || radix ** digits > MAX_FILLED_ROWS) return `${head}\n${blank}\n`
  const bridge = new SimBridge()
  bridge.sim.setRadix(radix)
  bridge.sync(doc, circuits)
  const lines = [head]
  for (let row = 0; row < radix ** digits; row++) {
    // The first column is the most significant, as in a truth table.
    let rest = row
    const values: string[] = []
    for (let index = ins.length - 1; index >= 0; index--) {
      const value: number[] = []
      for (let i = 0; i < ins[index].width; i++) {
        value.push(rest % radix)
        rest = Math.floor(rest / radix)
      }
      values[index] = formatSignal(value)
    }
    ins.forEach((column, index) => bridge.setInput(column.part, values[index]))
    if (!bridge.sim.settle()) return `${head}\n${blank}\n`
    const shown = outs.map((column) => formatSignal(shownAt(bridge, column)))
    lines.push(`${values.join(' ')} | ${shown.join(' ')}`)
  }
  return `${lines.join('\n')}\n`
}
