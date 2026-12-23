import { t } from '../i18n/index.ts'

/*
 * The words of a ROM or RAM in the files other tools read and write:
 *
 * - A hex image: Logisim's "v2.0 raw", one word a number in hex, apart by
 *   spaces or lines, `n*v` for n words of v and `#` to the end of a line for
 *   a comment. Without the header line it is a plain list of hex words.
 * - Intel HEX: records of bytes, each line `:` count, address, type, data
 *   and a checksum. A word takes as many whole bytes as its largest value
 *   needs (`bytesPerWord`), the most significant first, and an address in a
 *   record counts bytes.
 *
 * A word is the number the memory keeps for it (`packWord`), whatever the
 * radix, so a file says the same values at radix 3 as at radix 16.
 */

/** The longest memory file that is read: far more than 256 words of 8 hex digits need. */
export const MAX_MEMORY_FILE = 200_000

/** The words read from a file, or what is wrong with it. */
export type MemoryFileResult = { readonly words: readonly number[] } | { readonly problem: string }

/** How many bytes one word takes in Intel HEX: enough for its largest value. */
export function bytesPerWord(width: number, radix: number): number {
  const top = radix ** width - 1
  let bytes = 1
  while (256 ** bytes <= top) bytes++
  return bytes
}

const hex = (value: number, digits: number): string => value.toString(16).toUpperCase().padStart(digits, '0')

/** The words as a Logisim hex image, eight to a line, a run of four or more written once. */
export function hexImage(words: readonly number[]): string {
  const pieces: string[] = []
  for (let index = 0; index < words.length; ) {
    let run = 1
    while (index + run < words.length && words[index + run] === words[index]) run++
    pieces.push(run >= 4 ? `${run}*${hex(words[index], 1)}` : hex(words[index], 1))
    if (run < 4) run = 1
    index += run
  }
  const lines = ['v2.0 raw']
  for (let index = 0; index < pieces.length; index += 8) lines.push(pieces.slice(index, index + 8).join(' '))
  return `${lines.join('\n')}\n`
}

/** One Intel HEX record: count, address, type, data and the checksum that brings the sum to 0. */
function record(address: number, type: number, data: readonly number[]): string {
  const bytes = [data.length, (address >> 8) & 0xff, address & 0xff, type, ...data]
  const sum = bytes.reduce((total, byte) => total + byte, 0)
  return `:${bytes.map((byte) => hex(byte, 2)).join('')}${hex((256 - (sum & 0xff)) & 0xff, 2)}`
}

/** The words as Intel HEX, sixteen bytes to a record. */
export function intelHex(words: readonly number[], width: number, radix: number): string {
  const size = bytesPerWord(width, radix)
  const bytes: number[] = []
  for (const word of words) {
    for (let index = size - 1; index >= 0; index--) bytes.push(Math.floor(word / 256 ** index) % 256)
  }
  const lines: string[] = []
  for (let at = 0; at < bytes.length; at += 16) lines.push(record(at, 0, bytes.slice(at, at + 16)))
  lines.push(record(0, 1, []))
  return `${lines.join('\n')}\n`
}

/** The words a file holds, for a memory of `count` words of `width` digits; the rest are 0. */
export function readMemoryFile(text: string, width: number, radix: number, count: number): MemoryFileResult {
  if (text.length > MAX_MEMORY_FILE) {
    return { problem: t('This file is longer than {max} characters, the most that is read.', { max: MAX_MEMORY_FILE.toLocaleString('en-US') }) }
  }
  const lines = text.split(/\r?\n/)
  const intel = lines.some((line) => line.trim().startsWith(':'))
  return intel ? readIntelHex(lines, width, radix, count) : readHexImage(lines, width, radix, count)
}

function tooLarge(value: number, width: number, radix: number): boolean {
  return value > radix ** width - 1
}

function readHexImage(lines: readonly string[], width: number, radix: number, count: number): MemoryFileResult {
  const words: number[] = []
  const top = radix ** width - 1
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/#.*/, '').trim()
    if (line === '' || (words.length === 0 && /^v2\.0 raw$/i.test(line))) continue
    for (const piece of line.split(/[\s,;]+/)) {
      if (piece === '') continue
      const match = /^(?:(\d+)\*)?(?:0x)?([0-9a-f]+)$/i.exec(piece)
      if (!match || match[2].length > 12) {
        return { problem: t('Line {line}: “{word}” is not a word in hex.', { line: index + 1, word: piece.slice(0, 16) }) }
      }
      const value = Number.parseInt(match[2], 16)
      const times = match[1] === undefined ? 1 : Number(match[1])
      if (tooLarge(value, width, radix)) {
        return { problem: t('Line {line}: {word} is larger than a word of this memory can be; the largest is {top}.', { line: index + 1, word: match[2].toUpperCase(), top: hex(top, 1) }) }
      }
      if (words.length + times > count) {
        return { problem: t('This memory holds {count} words; the file has more.', { count }) }
      }
      for (let n = 0; n < times; n++) words.push(value)
    }
  }
  if (words.length === 0) return { problem: t('The file holds no words.') }
  return { words: fill(words, count) }
}

function readIntelHex(lines: readonly string[], width: number, radix: number, count: number): MemoryFileResult {
  const size = bytesPerWord(width, radix)
  const bytes = new Map<number, number>()
  let base = 0
  let ended = false
  for (let index = 0; index < lines.length && !ended; index++) {
    const line = lines[index].trim()
    if (line === '') continue
    const where = { line: index + 1 }
    if (!/^:([0-9a-f]{2})+$/i.test(line) || line.length < 11) {
      return { problem: t('Line {line} is not a record of Intel HEX.', where) }
    }
    const data = Array.from({ length: (line.length - 1) / 2 }, (_, at) => Number.parseInt(line.slice(1 + at * 2, 3 + at * 2), 16))
    if (data[0] !== data.length - 5) return { problem: t('Line {line} is not a record of Intel HEX.', where) }
    if ((data.reduce((total, byte) => total + byte, 0) & 0xff) !== 0) {
      return { problem: t('Line {line}: the checksum does not match; the file was changed or cut.', where) }
    }
    const address = data[1] * 256 + data[2]
    const payload = data.slice(4, -1)
    switch (data[3]) {
      case 0:
        for (let at = 0; at < payload.length; at++) {
          const place = base + address + at
          if (place >= count * size) {
            return { problem: t('Line {line}: the data goes past the {count} words of this memory.', { ...where, count }) }
          }
          bytes.set(place, payload[at])
        }
        break
      case 1:
        ended = true
        break
      case 2:
        base = (payload[0] * 256 + payload[1]) * 16
        break
      case 4:
        base = (payload[0] * 256 + payload[1]) * 65536
        break
      case 3:
      case 5:
        // A start address says where a processor begins; a memory has no use for it.
        break
      default:
        return { problem: t('Line {line}: a record of type {type} is not read.', { ...where, type: data[3] }) }
    }
  }
  if (bytes.size === 0) return { problem: t('The file holds no words.') }
  const words: number[] = []
  const top = radix ** width - 1
  for (let place = 0; place < count; place++) {
    let value = 0
    for (let at = 0; at < size; at++) value = value * 256 + (bytes.get(place * size + at) ?? 0)
    if (value > top) {
      return { problem: t('The word at {address} is larger than a word of this memory can be; the largest is {top}.', { address: place, top: hex(top, 1) }) }
    }
    words.push(value)
  }
  return { words }
}

function fill(words: readonly number[], count: number): number[] {
  return Array.from({ length: count }, (_, place) => words[place] ?? 0)
}
