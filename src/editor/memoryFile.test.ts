import { describe, expect, it } from 'vitest'
import { bytesPerWord, hexImage, intelHex, readMemoryFile } from './memoryFile.ts'

const words = (result: ReturnType<typeof readMemoryFile>): readonly number[] => {
  if ('problem' in result) throw new Error(result.problem)
  return result.words
}

describe('memory files', () => {
  it('give a word the whole bytes its largest value needs', () => {
    expect(bytesPerWord(2, 16)).toBe(1)
    expect(bytesPerWord(3, 16)).toBe(2)
    expect(bytesPerWord(8, 16)).toBe(4)
    expect(bytesPerWord(8, 2)).toBe(1)
    expect(bytesPerWord(9, 2)).toBe(2)
    // 3^5 - 1 = 242 fits in a byte; 3^6 - 1 = 728 does not.
    expect(bytesPerWord(5, 3)).toBe(1)
    expect(bytesPerWord(6, 3)).toBe(2)
  })

  it('write a hex image the way Logisim writes one, a long run once', () => {
    expect(hexImage([0x89, 0x11, 0xa4, 0, 0, 0, 0, 0, 5])).toBe('v2.0 raw\n89 11 A4 5*0 5\n')
    expect(hexImage([1, 1, 1, 2])).toBe('v2.0 raw\n1 1 1 2\n')
    expect(hexImage(Array.from({ length: 10 }, (_, index) => index))).toBe('v2.0 raw\n0 1 2 3 4 5 6 7\n8 9\n')
  })

  it('read a hex image back, with runs, comments and the rest filled with 0', () => {
    expect(words(readMemoryFile('v2.0 raw\n89 11 A4 5*0 5\n', 8, 2, 16))).toEqual([0x89, 0x11, 0xa4, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0])
    expect(words(readMemoryFile('# a program\n0x0f, 3 # the end\n', 2, 16, 4))).toEqual([15, 3, 0, 0])
  })

  it('names what is wrong in a hex image', () => {
    expect(readMemoryFile('12 G4', 2, 16, 4)).toEqual({ problem: expect.stringContaining('Line 1: “G4”') })
    expect(readMemoryFile('100', 2, 16, 4)).toEqual({ problem: expect.stringContaining('the largest is FF') })
    expect(readMemoryFile('5*1', 2, 16, 4)).toEqual({ problem: expect.stringContaining('holds 4 words') })
    expect(readMemoryFile('v2.0 raw\n', 2, 16, 4)).toEqual({ problem: expect.stringContaining('no words') })
  })

  it('write Intel HEX with a checksum on every record and an end record', () => {
    expect(intelHex([0x89, 0x11], 2, 16)).toBe(':02000000891164\n:00000001FF\n')
    // Two bytes a word, the most significant first.
    expect(intelHex([0x1234], 4, 16)).toBe(':020000001234B8\n:00000001FF\n')
  })

  it('read Intel HEX back into words, whatever the radix', () => {
    const program = Array.from({ length: 40 }, (_, index) => (index * 37) % 256)
    expect(words(readMemoryFile(intelHex(program, 8, 2), 8, 2, 40))).toEqual(program)
    const wide = [0, 0xffffffff, 0x01020304]
    expect(words(readMemoryFile(intelHex(wide, 8, 16), 8, 16, 3))).toEqual(wide)
    // At radix 3 a word of 6 trits takes two bytes.
    const trits = [0, 728, 364]
    expect(words(readMemoryFile(intelHex(trits, 6, 3), 6, 3, 9))).toEqual([...trits, 0, 0, 0, 0, 0, 0])
  })

  it('follow extended addresses and leave out start addresses', () => {
    const text = [':020000040000FA', ':0400000300001000E9', ':0100020007F6', ':00000001FF'].join('\n')
    expect(words(readMemoryFile(text, 2, 16, 4))).toEqual([0, 0, 7, 0])
    // An extended segment of 1 moves the data 16 bytes on.
    const moved = [':020000020001FB', ':0100000042BD', ':00000001FF'].join('\n')
    expect(words(readMemoryFile(moved, 2, 16, 32))[16]).toBe(0x42)
  })

  it('names what is wrong in Intel HEX', () => {
    expect(readMemoryFile(':0200000089110E\n', 2, 16, 4)).toEqual({ problem: expect.stringContaining('checksum') })
    expect(readMemoryFile(':02000000891\n', 2, 16, 4)).toEqual({ problem: expect.stringContaining('Line 1 is not a record') })
    expect(readMemoryFile(':0100040007F4\n', 2, 16, 4)).toEqual({ problem: expect.stringContaining('past the 4 words') })
    expect(readMemoryFile(':00000006FA\n', 2, 16, 4)).toEqual({ problem: expect.stringContaining('type 6') })
    expect(readMemoryFile(':0100000003FC\n', 1, 2, 4)).toEqual({ problem: expect.stringContaining('the largest is 1') })
  })

  it('refuse a file longer than it reads', () => {
    expect(readMemoryFile('0 '.repeat(200_000), 2, 16, 4)).toEqual({ problem: expect.stringContaining('longer than') })
  })
})
