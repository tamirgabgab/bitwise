import { describe, expect, it } from 'vitest'
import { addComponent, addWire } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { CHALLENGES, challengeDoc, checkChallenge, gateCount, openLevels } from './challenges.ts'
import type { Challenge } from './challenges.ts'

/**
 * Builds a solution on the level's own drawing: `gates` are placed in order
 * and `wires` join "part.pin" ends, where a part is a switch or an output
 * by its name, or a gate by its number in `gates`.
 */
function solve(challenge: Challenge, gates: readonly string[], wires: readonly [string, string][]): CircuitDoc {
  let doc = challengeDoc(challenge)
  const ids = new Map<string, string>()
  for (const part of Object.values(doc.components)) ids.set(part.label!, part.id)
  gates.forEach((spec, index) => {
    // "or:3" is an OR gate of three inputs.
    const [type, inputs] = spec.split(':')
    const options = inputs ? { params: { inputs: Number(inputs) } } : {}
    const added = addComponent(doc, type, { x: 8 + 4 * index, y: 20 + 4 * index }, options)
    doc = added.doc
    ids.set(String(index), added.id)
  })
  const end = (ref: string): Terminal => {
    const [name, port] = ref.split('.')
    return { kind: 'pin', component: ids.get(name)!, port }
  }
  for (const [from, to] of wires) {
    const added = addWire(doc, end(from), end(to))
    if (!added) throw new Error(`cannot wire ${from} to ${to}`)
    doc = added.doc
  }
  return doc
}

const level = (id: string): Challenge => CHALLENGES.find((challenge) => challenge.id === id)!

/** A solution of each level in as many gates as the level says is best. */
const SOLUTIONS: Record<string, [readonly string[], readonly [string, string][]]> = {
  'not-from-nand': [['nand'], [['a.out', '0.in0'], ['a.out', '0.in1'], ['0.out', 'y.in']]],
  'and-from-nand': [
    ['nand', 'nand'],
    [['a.out', '0.in0'], ['b.out', '0.in1'], ['0.out', '1.in0'], ['0.out', '1.in1'], ['1.out', 'y.in']],
  ],
  'or-from-nand': [
    ['nand', 'nand', 'nand'],
    [
      ['a.out', '0.in0'], ['a.out', '0.in1'], ['b.out', '1.in0'], ['b.out', '1.in1'],
      ['0.out', '2.in0'], ['1.out', '2.in1'], ['2.out', 'y.in'],
    ],
  ],
  'xor-from-nand': [
    ['nand', 'nand', 'nand', 'nand'],
    [
      ['a.out', '0.in0'], ['b.out', '0.in1'], ['a.out', '1.in0'], ['0.out', '1.in1'],
      ['b.out', '2.in0'], ['0.out', '2.in1'], ['1.out', '3.in0'], ['2.out', '3.in1'], ['3.out', 'y.in'],
    ],
  ],
  'half-adder': [
    ['xor', 'and'],
    [['a.out', '0.in0'], ['b.out', '0.in1'], ['a.out', '1.in0'], ['b.out', '1.in1'], ['0.out', 's.in'], ['1.out', 'c.in']],
  ],
  mux: [
    ['not', 'and', 'and', 'or'],
    [
      ['s.out', '0.in'], ['a.out', '1.in0'], ['0.out', '1.in1'], ['b.out', '2.in0'], ['s.out', '2.in1'],
      ['1.out', '3.in0'], ['2.out', '3.in1'], ['3.out', 'y.in'],
    ],
  ],
  majority: [
    ['and', 'and', 'and', 'or:3'],
    [
      ['a.out', '0.in0'], ['b.out', '0.in1'], ['a.out', '1.in0'], ['c.out', '1.in1'], ['b.out', '2.in0'],
      ['c.out', '2.in1'], ['0.out', '3.in0'], ['1.out', '3.in1'], ['2.out', '3.in2'], ['3.out', 'y.in'],
    ],
  ],
  'full-adder': [
    ['xor', 'xor', 'and', 'and', 'or'],
    [
      ['a.out', '0.in0'], ['b.out', '0.in1'], ['0.out', '1.in0'], ['ci.out', '1.in1'], ['1.out', 's.in'],
      ['a.out', '2.in0'], ['b.out', '2.in1'], ['0.out', '3.in0'], ['ci.out', '3.in1'],
      ['2.out', '4.in0'], ['3.out', '4.in1'], ['4.out', 'co.in'],
    ],
  ],
  toggle: [
    ['xor', 'dff'],
    [['t.out', '0.in0'], ['1.q', '0.in1'], ['0.out', '1.d'], ['clk.out', '1.clk'], ['1.q', 'q.in']],
  ],
}

describe('challenges', () => {
  it('can each be solved in as many gates as they say is best', () => {
    expect(Object.keys(SOLUTIONS).sort()).toEqual(CHALLENGES.map((challenge) => challenge.id).sort())
    for (const challenge of CHALLENGES) {
      const [gates, wires] = SOLUTIONS[challenge.id]
      const doc = solve(challenge, gates, wires)
      expect(checkChallenge(challenge, doc, {}), challenge.id).toEqual({
        kind: 'solved',
        gates: challenge.best,
        best: challenge.best,
      })
    }
  })

  it('fails a circuit that is wrong, and names a part the level does not allow', () => {
    const challenge = level('and-from-nand')
    const wrong = solve(challenge, ['nand'], [['a.out', '0.in0'], ['b.out', '0.in1'], ['0.out', 'y.in']])
    expect(checkChallenge(challenge, wrong, {})).toMatchObject({ kind: 'failed', row: { passed: false }, when: 'a=0 b=0' })
    const cheat = solve(challenge, ['and'], [['a.out', '0.in0'], ['b.out', '0.in1'], ['0.out', 'y.in']])
    expect(checkChallenge(challenge, cheat, {})).toEqual({ kind: 'forbidden', types: ['and'] })
  })

  it('counts only gates, and opens each level after the one before is solved', () => {
    expect(gateCount(challengeDoc(level('full-adder')), {})).toBe(0)
    expect([...openLevels(new Set())]).toEqual([CHALLENGES[0].id])
    expect(openLevels(new Set([CHALLENGES[0].id])).has(CHALLENGES[1].id)).toBe(true)
    expect(openLevels(new Set([CHALLENGES[0].id])).has(CHALLENGES[2].id)).toBe(false)
  })
})
