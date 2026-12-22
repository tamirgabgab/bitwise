import { msg, t } from '../i18n/index.ts'
import { addComponent } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { FRAME_TYPE, NET_TYPE, SUB_TYPE, TEXT_TYPE } from './symbols.ts'
import type { Circuits } from './subcircuit.ts'
import { parseTests, runTests } from './testTable.ts'
import type { RowResult } from './testTable.ts'

/*
 * Challenges: levels with a goal, checked by a test table and scored by
 * the number of gates, each one opening the next. A level starts as a
 * circuit with its switches and outputs in place and its test table set;
 * the circuit remembers the level (`challenge`), and the progress is kept
 * by the browser (`src/ui/challengeProgress.ts`), never in the project.
 */

export interface Challenge {
  readonly id: string
  /** What the level is called. */
  readonly title: string
  /** What to build, in a sentence or two. */
  readonly goal: string
  /** The switches, by name, from the top. */
  readonly inputs: readonly string[]
  /** The outputs, by name, from the top. */
  readonly outputs: readonly string[]
  /** The part types the level allows, besides switches and outputs. */
  readonly parts: readonly string[]
  /** The test table the circuit has to pass. */
  readonly tests: string
  /** The fewest gates a solution is known to need. */
  readonly best: number
}

const GATES = ['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor']

export const CHALLENGES: readonly Challenge[] = [
  {
    id: 'not-from-nand',
    title: msg('NOT from NAND'),
    goal: msg('Make y the opposite of a, using only NAND gates.'),
    inputs: ['a'],
    outputs: ['y'],
    parts: ['nand'],
    tests: 'a | y\n0 | 1\n1 | 0\n',
    best: 1,
  },
  {
    id: 'and-from-nand',
    title: msg('AND from NAND'),
    goal: msg('Make y 1 only when a and b are both 1, using only NAND gates.'),
    inputs: ['a', 'b'],
    outputs: ['y'],
    parts: ['nand'],
    tests: 'a b | y\n0 0 | 0\n0 1 | 0\n1 0 | 0\n1 1 | 1\n',
    best: 2,
  },
  {
    id: 'or-from-nand',
    title: msg('OR from NAND'),
    goal: msg('Make y 1 when a or b is 1, using only NAND gates.'),
    inputs: ['a', 'b'],
    outputs: ['y'],
    parts: ['nand'],
    tests: 'a b | y\n0 0 | 0\n0 1 | 1\n1 0 | 1\n1 1 | 1\n',
    best: 3,
  },
  {
    id: 'xor-from-nand',
    title: msg('XOR from NAND'),
    goal: msg('Make y 1 when a and b differ, using only NAND gates.'),
    inputs: ['a', 'b'],
    outputs: ['y'],
    parts: ['nand'],
    tests: 'a b | y\n0 0 | 0\n0 1 | 1\n1 0 | 1\n1 1 | 0\n',
    best: 4,
  },
  {
    id: 'half-adder',
    title: msg('Half adder'),
    goal: msg('Add a and b: s is the sum digit and c the carry.'),
    inputs: ['a', 'b'],
    outputs: ['s', 'c'],
    parts: GATES,
    tests: 'a b | s c\n0 0 | 0 0\n0 1 | 1 0\n1 0 | 1 0\n1 1 | 0 1\n',
    best: 2,
  },
  {
    id: 'mux',
    title: msg('Multiplexer'),
    goal: msg('Make y follow a while s is 0 and b while s is 1.'),
    inputs: ['a', 'b', 's'],
    outputs: ['y'],
    parts: GATES,
    tests:
      'a b s | y\n0 0 0 | 0\n0 1 0 | 0\n1 0 0 | 1\n1 1 0 | 1\n0 0 1 | 0\n0 1 1 | 1\n1 0 1 | 0\n1 1 1 | 1\n',
    best: 4,
  },
  {
    id: 'majority',
    title: msg('Majority vote'),
    goal: msg('Make y 1 when at least two of a, b and c are 1.'),
    inputs: ['a', 'b', 'c'],
    outputs: ['y'],
    parts: GATES,
    tests:
      'a b c | y\n0 0 0 | 0\n0 0 1 | 0\n0 1 0 | 0\n0 1 1 | 1\n1 0 0 | 0\n1 0 1 | 1\n1 1 0 | 1\n1 1 1 | 1\n',
    best: 4,
  },
  {
    id: 'full-adder',
    title: msg('Full adder'),
    goal: msg('Add a, b and the carry in ci: s is the sum digit and co the carry out.'),
    inputs: ['a', 'b', 'ci'],
    outputs: ['s', 'co'],
    parts: GATES,
    tests:
      'a b ci | s co\n0 0 0 | 0 0\n0 0 1 | 1 0\n0 1 0 | 1 0\n0 1 1 | 0 1\n1 0 0 | 1 0\n1 0 1 | 0 1\n1 1 0 | 0 1\n1 1 1 | 1 1\n',
    best: 5,
  },
  {
    id: 'toggle',
    title: msg('Toggle'),
    goal: msg('Make q change on each clock pulse while t is 1 and hold while t is 0, from a D flip-flop and gates.'),
    inputs: ['t', 'clk'],
    outputs: ['q'],
    parts: [...GATES, 'dff'],
    tests: 't clk | q\n0 C | 0\n1 C | 1\n1 C | 0\n0 C | 0\n1 C | 1\n0 C | 1\n',
    best: 2,
  },
]

/** The level with an id, if there is one. */
export function challengeById(id: string | undefined): Challenge | undefined {
  return CHALLENGES.find((challenge) => challenge.id === id)
}

/** The drawing a level starts from: its switches on the left and its outputs on the right. */
export function challengeDoc(challenge: Challenge): CircuitDoc {
  let doc: CircuitDoc = { components: {}, junctions: {}, wires: {}, nextId: 1 }
  challenge.inputs.forEach((label, index) => {
    doc = addComponent(doc, 'input', { x: 0, y: index * 6 }, { label }).doc
  })
  challenge.outputs.forEach((label, index) => {
    doc = addComponent(doc, 'output', { x: 28, y: index * 6 }, { label }).doc
  })
  return doc
}

/** Parts that are no gate: what a circuit is given, and what only marks it up. */
const NOT_COUNTED = new Set(['input', 'output', TEXT_TYPE, FRAME_TYPE, NET_TYPE])

/** The gates of a circuit, counting the gates inside every named circuit it uses. */
export function gateCount(doc: CircuitDoc, circuits: Circuits, seen: ReadonlySet<string> = new Set()): number {
  let count = 0
  for (const part of Object.values(doc.components)) {
    if (NOT_COUNTED.has(part.type)) continue
    if (part.type === SUB_TYPE && part.sub) {
      const inner = Object.hasOwn(circuits, part.sub.circuit) ? circuits[part.sub.circuit] : undefined
      if (inner && !seen.has(inner.id)) count += gateCount(inner.doc, circuits, new Set([...seen, inner.id]))
    } else count += 1
  }
  return count
}

/** The part types a circuit uses that a level does not allow, named circuits looked into. */
function forbidden(doc: CircuitDoc, circuits: Circuits, allowed: ReadonlySet<string>, found: Set<string>, seen: Set<string>): void {
  for (const part of Object.values(doc.components)) {
    if (NOT_COUNTED.has(part.type)) continue
    if (part.type === SUB_TYPE && part.sub) {
      const inner = Object.hasOwn(circuits, part.sub.circuit) ? circuits[part.sub.circuit] : undefined
      if (inner && !seen.has(inner.id)) {
        seen.add(inner.id)
        forbidden(inner.doc, circuits, allowed, found, seen)
      }
    } else if (!allowed.has(part.type)) found.add(part.type)
  }
}

export type ChallengeResult =
  | { readonly kind: 'solved'; readonly gates: number; readonly best: number }
  | { readonly kind: 'failed'; readonly row: RowResult; readonly when: string }
  | { readonly kind: 'forbidden'; readonly types: readonly string[] }
  | { readonly kind: 'error'; readonly message: string }

/** Checks a circuit against a level: the parts it allows, then its test table. */
export function checkChallenge(challenge: Challenge, doc: CircuitDoc, circuits: Circuits): ChallengeResult {
  const found = new Set<string>()
  forbidden(doc, circuits, new Set(challenge.parts), found, new Set())
  if (found.size > 0) return { kind: 'forbidden', types: [...found].sort() }
  const tests = parseTests(challenge.tests, doc, 2)
  const run = runTests(doc, circuits, 2, tests)
  if (!run || tests.kind !== 'table') return { kind: 'error', message: t('The level has no test table.') }
  if (run.kind === 'error') return { kind: 'error', message: run.message }
  const miss = run.rows.find((row) => !row.passed)
  if (miss) {
    // The switches of the row that failed, as "a=1 b=0".
    const cells = tests.rows.find((row) => row.line === miss.line)?.cells ?? []
    const when = tests.columns
      .flatMap((column, index) => (column.kind === 'in' ? [`${column.name}=${cells[index]}`] : []))
      .join(' ')
    return { kind: 'failed', row: miss, when }
  }
  return { kind: 'solved', gates: gateCount(doc, circuits), best: challenge.best }
}

/** Which levels can be played: the first, and each one after a level solved. */
export function openLevels(solved: ReadonlySet<string>): Set<string> {
  const open = new Set<string>()
  CHALLENGES.forEach((challenge, index) => {
    if (index === 0 || solved.has(CHALLENGES[index - 1].id)) open.add(challenge.id)
  })
  return open
}
