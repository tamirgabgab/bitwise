import { describe, expect, it } from 'vitest'
import { packWord } from '../core/index.ts'
import { accumulatorSet, assemble, disassemble, wordParams } from './assembler.ts'

const binary = { radix: 2, width: 8, words: 16 }
const set = accumulatorSet(8)

describe('the assembler', () => {
  it('puts the code in the high digits and the operand in the low ones', () => {
    const { words, errors } = assemble('ADD 3\nSUB 0b10\nNOT\nLDI 0xF', set, binary)
    expect(errors).toEqual([])
    // ADD 3 is 0000 0011, the lowest digit first.
    expect(words[0]).toEqual({ address: 0, digits: [1, 1, 0, 0, 0, 0, 0, 0], line: 1 })
    expect(words[1].digits).toEqual([0, 1, 0, 0, 1, 0, 0, 0])
    expect(words[2].digits).toEqual([0, 0, 0, 0, 1, 0, 1, 0])
    expect(words[3].digits).toEqual([1, 1, 1, 1, 0, 0, 0, 1])
  })

  it('knows labels before and after they are given, and skips comments and blank lines', () => {
    const source = '; count down\nstart: LDI 5\nloop:  SUB 1   # one less\n  JZ done\n  JMP loop // again\ndone:\n  JMP done'
    const { words, errors, labels } = assemble(source, set, binary)
    expect(errors).toEqual([])
    expect(labels.get('LOOP')).toBe(1)
    expect(labels.get('DONE')).toBe(4)
    expect(words.map((word) => word.line)).toEqual([2, 3, 4, 5, 7])
    // JZ done: code 10, operand 4.
    expect(words[2].digits).toEqual([0, 0, 1, 0, 0, 1, 0, 1])
    expect(words[4].digits).toEqual([0, 0, 1, 0, 1, 0, 0, 1])
  })

  it('writes words in the radix of the project', () => {
    const ternary = { radix: 3, width: 4, words: 9 }
    const { words, errors } = assemble('SUB 4', accumulatorSet(4), ternary)
    expect(errors).toEqual([])
    // SUB is code 1 and 4 is 11 in base 3: the word is 0 1 1 1 from the top.
    expect(words[0].digits).toEqual([1, 1, 1, 0])
    // JMP is code 9, 100 in base 3, which does not fit two digits.
    const wide = assemble('JMP 0', accumulatorSet(4), ternary)
    expect(wide.errors[0].message).toMatch(/does not fit/)
  })

  it('takes .org, .word, negative numbers and characters', () => {
    const { words, errors } = assemble(".word 'A'\n.org 4\nADD -1\n.word -1", set, binary)
    expect(errors).toEqual([])
    expect(words.map((word) => word.address)).toEqual([0, 4, 5])
    expect(words[0].digits).toEqual([1, 0, 0, 0, 0, 0, 1, 0])
    expect(words[1].digits).toEqual([1, 1, 1, 1, 0, 0, 0, 0])
    expect(words[2].digits).toEqual([1, 1, 1, 1, 1, 1, 1, 1])
  })

  it('names every mistake with its line', () => {
    const source = 'FOO 1\nADD\nNOT 3\nADD 99\nJMP nowhere\nx: ADD 1\nx: ADD 2\n1x: ADD 1\nADD 1, 2'
    const { errors } = assemble(source, set, binary)
    expect(errors.map((error) => error.line)).toEqual([1, 2, 3, 4, 5, 7, 8, 9])
    expect(errors[0].message).toContain('FOO')
  })

  it('stops when the memory is full', () => {
    const source = Array.from({ length: 17 }, () => 'NOT').join('\n')
    const { errors, words } = assemble(source, set, binary)
    expect(words).toHaveLength(16)
    expect(errors).toEqual([{ line: 17, message: expect.stringMatching(/16 words/) }])
  })

  it('fills every word of the memory, and reads its words back as a program', () => {
    const { words } = assemble('ADD 3\nJMP 0', set, binary)
    const params = wordParams(words, 16)
    expect(Object.keys(params)).toHaveLength(16)
    expect(params.m0).toBe(packWord([1, 1, 0, 0, 0, 0, 0, 0]))
    expect(params.m1).toBe(packWord([0, 0, 0, 0, 1, 0, 0, 1]))
    expect(params.m5).toBe(0)
    const text = disassemble({ ...params, m2: packWord([1, 0, 0, 0, 1, 1, 1, 1]) }, set, binary)
    expect(text.split('\n').map((line) => line.trim())).toEqual(['ADD 3', 'JMP 0', '.word 241'])
    expect(assemble(text, set, binary).words.map((word) => word.digits)).toEqual(
      assemble('ADD 3\nJMP 0\n.word 241', set, binary).words.map((word) => word.digits),
    )
  })
})
