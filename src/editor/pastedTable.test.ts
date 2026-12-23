import { describe, expect, it } from 'vitest'
import { Simulator, X, formatSignal, tableCell } from '../core/index.ts'
import type { ComponentId } from '../core/index.ts'
import type { CircuitDoc } from './document.ts'
import { isTableProblem, looksLikeTable, parseTable, tableCircuit, tableGateParams } from './pastedTable.ts'
import type { PastedTable } from './pastedTable.ts'
import { SimBridge } from './simBridge.ts'

function table(text: string, radix = 2, header?: boolean): PastedTable {
  const read = parseTable(text, radix, header)
  if (isTableProblem(read)) throw new Error(read.problem)
  return read
}

function circuit(read: PastedTable, inputs: number, radix = 2): CircuitDoc {
  const built = tableCircuit(read, inputs, radix)
  if (isTableProblem(built)) throw new Error(built.problem)
  return built
}

/** What each output of a built circuit gives for each input row, read through the simulator. */
function behaves(doc: CircuitDoc, inputs: readonly string[], outputs: readonly string[], rows: readonly number[][], radix = 2) {
  const bridge = new SimBridge(new Simulator(undefined, radix))
  bridge.sync(doc)
  const find = (type: string, label: string): ComponentId => {
    const part = Object.values(doc.components).find((component) => component.type === type && component.label === label)
    expect(part, `${type} ${label}`).toBeDefined()
    return bridge.simComponent(part!.id)!
  }
  return rows.map((row) => {
    inputs.forEach((name, index) => bridge.sim.setState(find('input', name), [row[index]]))
    bridge.sim.settle()
    return outputs.map((name) => Number.parseInt(formatSignal(bridge.sim.readPin({ component: find('output', name), port: 'in' })), 16))
  })
}

describe('reading a pasted table', () => {
  it('tells a table from other text', () => {
    expect(looksLikeTable('A\tB\tY\n0\t0\t0\n0\t1\t1')).toBe(true)
    expect(looksLikeTable('a,b,y\n0,0,1\n1,1,0\n')).toBe(true)
    expect(looksLikeTable('| a | y |\n| --- | --- |\n| 0 | 1 |')).toBe(true)
    expect(looksLikeTable('just a line, with a comma')).toBe(false)
    expect(looksLikeTable('two lines\nof words')).toBe(false)
    expect(looksLikeTable('a,b\n1,2,3')).toBe(false)
  })

  it('reads names from the first line when they are not values, and the cells after', () => {
    const read = table('A\tB\tSum\n0\t0\t0\n0\t1\t1\n')
    expect(read.header).toBe(true)
    expect(read.names).toEqual(['A', 'B', 'Sum'])
    expect(read.rows).toEqual([
      [0, 0, 0],
      [0, 1, 1],
    ])
    expect(read.lines).toEqual([2, 3])
    // Only values: no names, and the first line is a row.
    expect(table('0,1\n1,0').header).toBe(false)
    expect(table('0,1\n1,0').rows).toHaveLength(2)
    // Told otherwise, the first line is names after all.
    expect(table('0,1\n1,0', 2, true).names).toEqual(['0', '1'])
  })

  it('reads its own truth table back, from a spreadsheet and from Markdown', () => {
    // As the truth table copies out (src/ui/truthTableText.ts).
    const tsv = 'a\tb\tout\n0\t0\t0\n0\t1\t1\n1\t0\t1\n1\t1\t0'
    const markdown = '| a | b | out |\n| --- | --- | --- |\n| 0 | 0 | 0 |\n| 0 | 1 | 1 |\n| 1 | 0 | 1 |\n| 1 | 1 | 0 |'
    for (const text of [tsv, markdown]) {
      const read = table(text)
      expect(read.names).toEqual(['a', 'b', 'out'])
      expect(read.rows.map((row) => row[2])).toEqual([0, 1, 1, 0])
    }
  })

  it('reads -, X and an empty cell as any value, and hex digits above radix 10', () => {
    expect(table('a;y\n-;1\nX;0\n;1').rows.map((row) => row[0])).toEqual([undefined, undefined, undefined])
    expect(table('a b y\nf 0 1', 16).rows).toEqual([[15, 0, 1]])
  })

  it('names what it cannot read, with its line', () => {
    expect(parseTable('a,b\n0,1\n0,2', 2)).toEqual({ problem: 'Line 3: “2” is not a digit at radix 2.' })
    expect(parseTable('a,b,y\n0,1\n0,1,1', 2)).toEqual({ problem: 'Line 2 has 2 cells, not 3 like the first.' })
    expect(parseTable('a\n0\n1', 2)).toEqual({ problem: 'A table needs two columns or more: inputs, then outputs.' })
    expect(parseTable('a,y\n', 2)).toEqual({ problem: 'The table has names but no rows of values.' })
    expect(parseTable('x'.repeat(100_001), 2)).toEqual({ problem: 'The table is longer than 100000 characters.' })
  })
})

describe('building a circuit from a table', () => {
  it('builds every output from the inputs, named after the columns', () => {
    const read = table('a\tb\tsum\tcarry\n0\t0\t0\t0\n0\t1\t1\t0\n1\t0\t1\t0\n1\t1\t0\t1')
    const doc = circuit(read, 2)
    const types = Object.values(doc.components).map((part) => part.type)
    expect(types.filter((type) => type === 'input')).toHaveLength(2)
    expect(types.filter((type) => type === 'output')).toHaveLength(2)
    expect(behaves(doc, ['a', 'b'], ['sum', 'carry'], [[0, 0], [0, 1], [1, 0], [1, 1]])).toEqual([
      [0, 0],
      [1, 0],
      [1, 0],
      [0, 1],
    ])
  })

  it('spreads a wildcard in an input over every value, and names columns that have no name', () => {
    // A three-input OR written short.
    const read = table('1,-,-,1\n-,1,-,1\n-,-,1,1\n0,0,0,0')
    const doc = circuit(read, 3)
    const rows = [[0, 0, 0], [1, 0, 0], [0, 1, 1], [1, 1, 1]]
    expect(behaves(doc, ['A', 'B', 'C'], ['Y'], rows)).toEqual([[0], [1], [1], [1]])
  })

  it('builds at radix 3', () => {
    // The larger of two digits.
    const lines = ['a,b,m']
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) lines.push(`${a},${b},${Math.max(a, b)}`)
    const doc = circuit(table(lines.join('\n'), 3), 2, 3)
    const rows = [[0, 2], [1, 1], [2, 0], [1, 0]]
    expect(behaves(doc, ['a', 'b'], ['m'], rows, 3)).toEqual([[2], [1], [2], [1]])
  })

  it('refuses two rows that disagree, and more inputs than it builds', () => {
    const read = table('a,y\n0,1\n-,0')
    expect(tableCircuit(read, 1, 2)).toEqual({ problem: 'Lines 2 and 3 give y different values for the same inputs.' })
    const wide = table(`${Array.from({ length: 14 }, () => '0').join(',')}`)
    expect(tableCircuit(wide, 13, 2)).toEqual({ problem: '13 inputs at radix 2 make 8192 rows; at most 4096 are built.' })
    expect(tableCircuit(wide, 0, 2)).toEqual({ problem: 'Choose between 1 and 13 inputs.' })
  })

  it('gives each column a different name', () => {
    const doc = circuit(table('x,x,x\n0,0,0'), 2)
    const labels = Object.values(doc.components).map((part) => part.label).filter(Boolean)
    expect(new Set(labels).size).toBe(3)
  })
})

describe('pasting a table into a table gate', () => {
  it('fills every cell of the radix from a table of two inputs, leaving out X', () => {
    const params = tableGateParams(table('a,b,y\n0,0,1\n0,1,0\n1,-,1'), 2, 2)
    expect(params).toEqual({
      [tableCell(2, 0, 0)]: 1,
      [tableCell(2, 0, 1)]: 0,
      [tableCell(2, 1, 0)]: 1,
      [tableCell(2, 1, 1)]: 1,
    })
    expect(tableGateParams(table('a\ty\n0\t2', 3), 1, 3)).toEqual({
      [tableCell(1, 0)]: 2,
      [tableCell(1, 1)]: X,
      [tableCell(1, 2)]: X,
    })
  })

  it('refuses a table of another shape, and rows that disagree', () => {
    expect(tableGateParams(table('a,b,y\n0,0,1'), 1, 2)).toEqual({
      problem: 'A table gate of one input takes two columns: the input, then the answer.',
    })
    expect(tableGateParams(table('a,y\n0,1'), 2, 2)).toEqual({
      problem: 'A table gate of two inputs takes three columns: the inputs, then the answer.',
    })
    expect(tableGateParams(table('a,y\n0,1\n0,0'), 1, 2)).toEqual({
      problem: 'Lines 2 and 3 give y different values for the same inputs.',
    })
  })
})
