import { describe, expect, it } from 'vitest'
import { gridHtml, gridMarkdown, gridTsv } from './truthTableText.ts'

const grid = [
  ['a', 'b|c', 'out'],
  ['0', '01', '1'],
  ['1', '10', '0'],
]

describe('a truth table taken out', () => {
  it('splits columns by tabs and rows by line ends for a spreadsheet', () => {
    expect(gridTsv(grid)).toBe('a\tb|c\tout\n0\t01\t1\n1\t10\t0')
  })

  it('writes a Markdown table, escaping a bar in a name', () => {
    expect(gridMarkdown(grid)).toBe(
      ['| a | b\\|c | out |', '| --- | --- | --- |', '| 0 | 01 | 1 |', '| 1 | 10 | 0 |'].join('\n'),
    )
  })

  it('writes an HTML table that keeps the values as text and escapes names', () => {
    const html = gridHtml([['<x>', 'y'], ['01', '1']])
    expect(html).toContain('<th>&lt;x&gt;</th>')
    expect(html).toContain('mso-number-format')
    expect(html).toContain('>01</td>')
  })
})
