/*
 * A table pasted from a spreadsheet, a CSV file or a Markdown table: rows
 * of digits, with an optional first row of names. The first columns are
 * inputs and the rest outputs; `tableCircuit` builds it from gates as a sum
 * of products, like an expression. A cell of `-`, `X` or nothing is any
 * value: in an input it stands for every value, in an output it does not
 * matter. Inputs a table leaves out do not matter either. `tableGateParams`
 * puts a table of one or two inputs and one output into a table gate.
 */

import { X, tableCell } from '../core/index.ts'
import { t } from '../i18n/index.ts'
import { MAX_LABEL } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { MAX_EXPRESSION_ROWS } from './expression.ts'
import { autoLayout } from './layout.ts'
import { gateBuilder } from './sumOfProducts.ts'

/** The longest text read as a table. */
export const MAX_TABLE_TEXT = 100_000
/** The most columns of a table, inputs and outputs together. */
export const MAX_TABLE_COLUMNS = 24
/** How many input rows the wildcards of a whole table may stand for, before it is refused. */
const MAX_EXPANDED_ROWS = 65_536

/** A cell: a digit, or undefined for any value. */
export type Cell = number | undefined

export interface PastedTable {
  /** The name of each column from the first line, or undefined where it gives none or has no names. */
  readonly names: readonly (string | undefined)[]
  /** Whether the first line was read as names. */
  readonly header: boolean
  readonly rows: readonly (readonly Cell[])[]
  /** The line of each row in the text, counted from 1. */
  readonly lines: readonly number[]
}

export interface TableProblem {
  readonly problem: string
}

export function isTableProblem(value: object): value is TableProblem {
  return 'problem' in value
}

type Separator = '\t' | '|' | ',' | ';' | ' '

function separatorOf(lines: readonly string[]): Separator {
  if (lines.some((line) => line.includes('\t'))) return '\t'
  if (lines.every((line) => line.trim().startsWith('|'))) return '|'
  if (lines.every((line) => line.includes(','))) return ','
  if (lines.every((line) => line.includes(';'))) return ';'
  return ' '
}

function cellsOf(line: string, separator: Separator): string[] {
  if (separator === ' ') return line.trim().split(/\s+/)
  let text = line.trim()
  if (separator === '|') text = text.replace(/^\|/, '').replace(/\|$/, '')
  return text.split(separator).map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').trim())
}

/** A line of a Markdown table that only draws the rule under its head. */
function isRule(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line)
}

const ANY = new Set(['', '-', 'x', 'X', '*', '?'])

/** The digit of a cell at `radix`, undefined for any value, or null if it is neither. */
function cellValue(text: string, radix: number): Cell | null {
  if (ANY.has(text)) return undefined
  if (!/^[0-9A-Fa-f]$/.test(text)) return null
  const value = Number.parseInt(text, 16)
  return value < radix ? value : null
}

/** The non-empty lines of a text, each with its number from 1. */
function linesOf(text: string): { readonly text: string; readonly line: number }[] {
  return text
    .split(/\r?\n/)
    .map((line, index) => ({ text: line, line: index + 1 }))
    .filter((entry) => entry.text.trim() !== '' && !isRule(entry.text))
}

/**
 * Whether a pasted text looks like a table at all: two lines or more, each
 * cut into the same number of cells, at least two, by tabs, commas,
 * semicolons or the bars of Markdown. Spaces alone are not enough here.
 */
export function looksLikeTable(text: string): boolean {
  if (text.length > MAX_TABLE_TEXT) return false
  const lines = linesOf(text).map((entry) => entry.text)
  if (lines.length < 2) return false
  const separator = separatorOf(lines)
  if (separator === ' ') return false
  const width = cellsOf(lines[0], separator).length
  return width >= 2 && lines.every((line) => cellsOf(line, separator).length === width)
}

/**
 * Reads a table at `radix`. Its first line is names when `header` says so,
 * or, when it is left out, when any cell of it is not a value.
 */
export function parseTable(text: string, radix: number, header?: boolean): PastedTable | TableProblem {
  if (text.length > MAX_TABLE_TEXT) {
    return { problem: t('The table is longer than {most} characters.', { most: MAX_TABLE_TEXT }) }
  }
  const lines = linesOf(text)
  if (lines.length === 0) return { problem: t('There is no table to read.') }
  const separator = separatorOf(lines.map((entry) => entry.text))
  const cells = lines.map((entry) => cellsOf(entry.text, separator))
  const width = cells[0].length
  if (width < 2) return { problem: t('A table needs two columns or more: inputs, then outputs.') }
  if (width > MAX_TABLE_COLUMNS) {
    return { problem: t('The table has {count} columns; at most {most} are read.', { count: width, most: MAX_TABLE_COLUMNS }) }
  }
  for (let index = 1; index < cells.length; index++) {
    if (cells[index].length !== width) {
      return {
        problem: t('Line {line} has {count} cells, not {width} like the first.', {
          line: lines[index].line,
          count: cells[index].length,
          width,
        }),
      }
    }
  }
  const named = header ?? cells[0].some((cell) => cellValue(cell, radix) === null)
  const names = cells[0].map((cell) => (named && cell !== '' ? cell : undefined))
  const rows: Cell[][] = []
  const numbers: number[] = []
  for (let index = named ? 1 : 0; index < cells.length; index++) {
    const row: Cell[] = []
    for (const cell of cells[index]) {
      const value = cellValue(cell, radix)
      if (value === null) {
        return {
          problem: t('Line {line}: “{cell}” is not a digit at radix {radix}.', {
            line: lines[index].line,
            cell: cell.slice(0, 12),
            radix,
          }),
        }
      }
      row.push(value)
    }
    rows.push(row)
    numbers.push(lines[index].line)
  }
  if (rows.length === 0) return { problem: t('The table has names but no rows of values.') }
  return { names, header: named, rows, lines: numbers }
}

/** A letter for column `index`: A, B, C ... */
function letter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : `A${index}`
}

/**
 * The name of each column when the first `inputs` are inputs: its own from
 * the first line, or A, B, C ... for an input and Y, or Y1, Y2 ... for an
 * output. Each is at most `MAX_LABEL` long, and no two are the same.
 */
export function columnNames(table: PastedTable, inputs: number): string[] {
  const outputs = table.names.length - inputs
  const used = new Set<string>()
  return table.names.map((own, index) => {
    const fallback = index < inputs ? letter(index) : outputs === 1 ? 'Y' : `Y${index - inputs + 1}`
    const base = (own ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) || fallback
    let name = base
    for (let number = 2; used.has(name); number++) name = `${base.slice(0, MAX_LABEL - String(number).length)}${number}`
    used.add(name)
    return name
  })
}

/** Every input row a row of the table stands for, its wildcards spread out, as numbers in base `radix`. */
function keysOf(cells: readonly Cell[], radix: number): number[] {
  let keys = [0]
  for (const cell of cells) {
    const values = cell === undefined ? Array.from({ length: radix }, (_, value) => value) : [cell]
    keys = keys.flatMap((key) => values.map((value) => key * radix + value))
  }
  return keys
}

/** For each output, what it gives on each input row it is told, and the line that told it. */
type Answers = Map<number, { readonly value: number; readonly line: number }>[]

/**
 * What each output of a table gives on each input row, the rows a wildcard
 * stands for spread out. Refused when two rows disagree.
 */
function answersOf(table: PastedTable, inputs: number, radix: number, names: readonly string[]): Answers | TableProblem {
  const answers: Answers = Array.from({ length: table.names.length - inputs }, () => new Map())
  let spread = 0
  for (let index = 0; index < table.rows.length; index++) {
    const row = table.rows[index]
    const line = table.lines[index]
    const keys = keysOf(row.slice(0, inputs), radix)
    spread += keys.length
    if (spread > MAX_EXPANDED_ROWS) return { problem: t('The table stands for too many rows to build.') }
    for (let output = 0; output < answers.length; output++) {
      const value = row[inputs + output]
      if (value === undefined) continue
      for (const key of keys) {
        const known = answers[output].get(key)
        if (known === undefined) answers[output].set(key, { value, line })
        else if (known.value !== value) {
          return {
            problem: t('Lines {first} and {second} give {name} different values for the same inputs.', {
              first: known.line,
              second: line,
              name: names[inputs + output],
            }),
          }
        }
      }
    }
  }
  return answers
}

/**
 * The answers of a table gate of `inputs` inputs (1 or 2) from a table with
 * as many input columns and one output, as its parameters: every cell of
 * the radix, the ones the table leaves out X.
 */
export function tableGateParams(table: PastedTable, inputs: 1 | 2, radix: number): Record<string, number> | TableProblem {
  if (table.names.length !== inputs + 1) {
    return {
      problem:
        inputs === 1
          ? t('A table gate of one input takes two columns: the input, then the answer.')
          : t('A table gate of two inputs takes three columns: the inputs, then the answer.'),
    }
  }
  const answers = answersOf(table, inputs, radix, columnNames(table, inputs))
  if (isTableProblem(answers)) return answers
  const params: Record<string, number> = {}
  for (let a = 0; a < radix; a++) {
    if (inputs === 1) params[tableCell(1, a)] = answers[0].get(a)?.value ?? X
    else for (let b = 0; b < radix; b++) params[tableCell(2, a, b)] = answers[0].get(a * radix + b)?.value ?? X
  }
  return params
}

/**
 * The circuit of a table whose first `inputs` columns are inputs: a switch
 * for each input and an output part for each output, named after their
 * columns, and gates for each output as a sum of products. Refused when two
 * rows give one output different values for the same inputs.
 */
export function tableCircuit(table: PastedTable, inputs: number, radix: number): CircuitDoc | TableProblem {
  const width = table.names.length
  if (!Number.isInteger(inputs) || inputs < 1 || inputs >= width) {
    return { problem: t('Choose between 1 and {most} inputs.', { most: width - 1 }) }
  }
  if (radix ** inputs > MAX_EXPRESSION_ROWS) {
    return {
      problem: t('{count} inputs at radix {radix} make {rows} rows; at most {most} are built.', {
        count: inputs,
        radix,
        rows: radix ** inputs,
        most: MAX_EXPRESSION_ROWS,
      }),
    }
  }
  const names = columnNames(table, inputs)
  const answers = answersOf(table, inputs, radix, names)
  if (isTableProblem(answers)) return answers
  const builder = gateBuilder(radix)
  const switches = names.slice(0, inputs).map((label) => ({
    pin: { component: builder.place('input', { label }), port: 'out' },
  }))
  answers.forEach((answer, output) => {
    const result = builder.build(switches, (row) =>
      answer.get(row.reduce((key, value) => key * radix + value, 0))?.value,
    )
    const sink = builder.place('output', { label: names[inputs + output] })
    builder.connect(result, { component: sink, port: 'in' })
  })
  return autoLayout(builder.doc())
}
