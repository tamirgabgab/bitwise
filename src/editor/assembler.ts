import { MAX_WORDS, MAX_WORD_WIDTH, memoryCell, packWord, unpackWord } from '../core/index.ts'
import type { Signal } from '../core/index.ts'
import { t } from '../i18n/index.ts'

/*
 * The assembler of a ROM or RAM: a program written as instructions, and the
 * instruction set that says how each one becomes a word. A word is the code
 * of its instruction in the high digits and its operand in the low
 * `operandDigits` digits, in the radix of the project, so one set serves a
 * processor at radix 2 and one at radix 3 alike.
 *
 * The program is kept on the part (`program` on `DocComponent`), saved with
 * the project; the words it makes are the part's parameters, as always.
 */

/** One instruction: its name, its code, and whether it takes an operand. */
export interface Instruction {
  readonly name: string
  readonly code: number
  readonly operand: boolean
}

export interface InstructionSet {
  /** How many low digits of a word hold the operand. */
  readonly operandDigits: number
  readonly instructions: readonly Instruction[]
}

/** What a memory part keeps of its program. */
export interface MemoryProgram {
  readonly source: string
  readonly set: InstructionSet
}

/** The longest program, in characters. */
export const MAX_PROGRAM_LENGTH = 20000
/** The most instructions a set holds. */
export const MAX_INSTRUCTIONS = 64
/** The longest name of an instruction or a label. */
export const MAX_NAME = 12
/** The largest code an instruction may have. */
export const MAX_CODE = 65535

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Whether `name` can name an instruction or a label. */
export function isAsmName(name: string): boolean {
  return name.length <= MAX_NAME && NAME.test(name)
}

/**
 * The instructions of the accumulator machine of the examples: the eight
 * operations of the ALU on the accumulator and the operand, then load,
 * jump, and jump when the accumulator is zero.
 */
export const ACCUMULATOR_INSTRUCTIONS: readonly Instruction[] = [
  { name: 'ADD', code: 0, operand: true },
  { name: 'SUB', code: 1, operand: true },
  { name: 'AND', code: 2, operand: true },
  { name: 'OR', code: 3, operand: true },
  { name: 'XOR', code: 4, operand: true },
  { name: 'NOT', code: 5, operand: false },
  { name: 'SHL', code: 6, operand: false },
  { name: 'SHR', code: 7, operand: false },
  { name: 'LDI', code: 8, operand: true },
  { name: 'JMP', code: 9, operand: true },
  { name: 'JZ', code: 10, operand: true },
]

/** The accumulator machine's set for words `width` digits wide: half of them for the operand. */
export function accumulatorSet(width: number): InstructionSet {
  return { operandDigits: Math.floor(width / 2), instructions: ACCUMULATOR_INSTRUCTIONS }
}

/** A set as a file may give it, made safe, or undefined when nothing of it can be used. */
export function cleanInstructionSet(value: unknown): InstructionSet | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  const digits = record.operandDigits
  if (typeof digits !== 'number' || !Number.isInteger(digits) || digits < 0 || digits > MAX_WORD_WIDTH) return undefined
  if (!Array.isArray(record.instructions)) return undefined
  const instructions: Instruction[] = []
  const names = new Set<string>()
  for (const item of record.instructions.slice(0, MAX_INSTRUCTIONS)) {
    if (typeof item !== 'object' || item === null) continue
    const { name, code, operand } = item as Record<string, unknown>
    if (typeof name !== 'string' || !isAsmName(name) || names.has(name.toUpperCase())) continue
    if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code > MAX_CODE) continue
    names.add(name.toUpperCase())
    instructions.push({ name, code, operand: operand === true })
  }
  return { operandDigits: digits, instructions }
}

/** A program as a file may give it, made safe, or undefined. */
export function cleanProgram(value: unknown): MemoryProgram | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  const set = cleanInstructionSet(record.set)
  if (!set || typeof record.source !== 'string') return undefined
  return { source: record.source.slice(0, MAX_PROGRAM_LENGTH), set }
}

/** A mistake in a program, on its line (from 1). */
export interface AsmError {
  readonly line: number
  readonly message: string
}

/** One word the program makes, with where it came from. */
export interface AsmWord {
  readonly address: number
  /** Its digits, the lowest first. */
  readonly digits: Signal
  /** The line it came from (from 1). */
  readonly line: number
}

export interface Assembled {
  readonly words: readonly AsmWord[]
  readonly errors: readonly AsmError[]
  /** Each label and the address it stands for. */
  readonly labels: ReadonlyMap<string, number>
}

/** What the assembler has to know about the memory it writes. */
export interface AsmTarget {
  readonly radix: number
  /** The digits of a word. */
  readonly width: number
  /** How many words the memory holds. */
  readonly words: number
}

/** The digits of `value` in the radix, `width` of them, the lowest first. */
function digitsOf(value: number, width: number, radix: number): Signal {
  const digits: number[] = []
  let rest = value
  for (let index = 0; index < width; index++) {
    digits.push(rest % radix)
    rest = Math.floor(rest / radix)
  }
  return digits
}

/**
 * A number as a program writes it: decimal, `0x` hexadecimal, `0b` binary,
 * `0t` ternary, or a character in single quotes. A minus sign before it
 * counts back from the top, as two's complement does at radix 2.
 */
function readNumber(text: string): number | undefined {
  const negative = text.startsWith('-')
  const body = negative ? text.slice(1) : text
  let value: number | undefined
  const quoted = /^'(.)'$/u.exec(body)
  if (quoted) value = quoted[1].codePointAt(0)
  else if (/^0x[0-9a-f]+$/i.test(body)) value = parseInt(body.slice(2), 16)
  else if (/^0b[01]+$/i.test(body)) value = parseInt(body.slice(2), 2)
  else if (/^0t[0-2]+$/i.test(body)) value = parseInt(body.slice(2), 3)
  else if (/^[0-9]+$/.test(body)) value = parseInt(body, 10)
  if (value === undefined || !Number.isSafeInteger(value)) return undefined
  return negative ? -value : value
}

/** A number made to fit `limit` values, counting a negative one back from the top. */
function fitted(value: number, limit: number): number | undefined {
  if (value >= limit || value < -limit) return undefined
  return value < 0 ? value + limit : value
}

interface Statement {
  readonly line: number
  readonly label?: string
  readonly name?: string
  readonly argument?: string
}

/** The lines of a program, each split into a label, an instruction and its operand. */
function statements(source: string, errors: AsmError[]): Statement[] {
  const list: Statement[] = []
  source.split(/\r?\n/).forEach((text, index) => {
    const line = index + 1
    // A comment runs from ; or # or // to the end of the line, but not inside quotes.
    const code = text.replace(/'(?:.)'|(;|#|\/\/).*$/gu, (match, mark: string | undefined) => (mark ? '' : match)).trim()
    if (code === '') return
    let rest = code
    let label: string | undefined
    const labelled = /^([^\s:]+):\s*(.*)$/u.exec(rest)
    if (labelled) {
      label = labelled[1]
      rest = labelled[2]
      if (!isAsmName(label)) {
        errors.push({ line, message: t('"{name}" cannot name a label: use letters, digits and _, at most {most}.', { name: label, most: MAX_NAME }) })
        return
      }
    }
    if (rest === '') {
      list.push({ line, label })
      return
    }
    const parts = rest.split(/[\s,]+/).filter((part) => part !== '')
    if (parts.length > 2) {
      errors.push({ line, message: t('An instruction takes at most one operand.') })
      return
    }
    list.push({ line, label, name: parts[0], argument: parts[1] })
  })
  return list
}

/**
 * Turns a program into words for a memory: `target` says the radix, the
 * width of a word and how many words there are. Every mistake is listed
 * with its line; the words are good only when there is none.
 */
export function assemble(source: string, set: InstructionSet, target: AsmTarget): Assembled {
  const { radix, width } = target
  const errors: AsmError[] = []
  const operandDigits = Math.min(set.operandDigits, width)
  const operandLimit = radix ** operandDigits
  const codeLimit = radix ** (width - operandDigits)
  const wordLimit = radix ** width
  const byName = new Map(set.instructions.map((instruction) => [instruction.name.toUpperCase(), instruction]))
  const capacity = Math.min(target.words, MAX_WORDS)

  // First pass: where each label sits.
  const list = statements(source, errors)
  const labels = new Map<string, number>()
  let address = 0
  for (const statement of list) {
    if (statement.label !== undefined) {
      const key = statement.label.toUpperCase()
      if (labels.has(key)) errors.push({ line: statement.line, message: t('The label "{name}" is given twice.', { name: statement.label }) })
      else labels.set(key, address)
    }
    if (statement.name === undefined) continue
    if (statement.name.toLowerCase() === '.org') {
      const at = statement.argument === undefined ? undefined : readNumber(statement.argument)
      if (at === undefined || at < address || at >= capacity) {
        errors.push({ line: statement.line, message: t('.org needs an address from {least} to {most}.', { least: address, most: capacity - 1 }) })
      } else {
        address = at
      }
      continue
    }
    address++
  }

  /** The value of an operand: a number or a label. */
  const valueOf = (text: string, line: number): number | undefined => {
    const label = labels.get(text.toUpperCase())
    if (label !== undefined && isAsmName(text)) return label
    const number = readNumber(text)
    if (number === undefined) {
      errors.push({ line, message: t('"{text}" is neither a number nor a label.', { text }) })
    }
    return number
  }

  // Second pass: the words.
  const words: AsmWord[] = []
  address = 0
  for (const { line, name, argument } of list) {
    if (name === undefined) continue
    const lower = name.toLowerCase()
    if (lower === '.org') {
      const at = argument === undefined ? undefined : readNumber(argument)
      if (at !== undefined && at >= address && at < capacity) address = at
      continue
    }
    if (address >= capacity) {
      errors.push({ line, message: t('The memory holds only {most} words.', { most: capacity }) })
      break
    }
    let value: number | undefined
    if (lower === '.word') {
      if (argument === undefined) {
        errors.push({ line, message: t('.word needs a value.') })
      } else {
        const raw = valueOf(argument, line)
        if (raw !== undefined) {
          value = fitted(raw, wordLimit)
          if (value === undefined) errors.push({ line, message: t('A word holds values up to {most}.', { most: wordLimit - 1 }) })
        }
      }
    } else {
      const instruction = byName.get(name.toUpperCase())
      if (!instruction) {
        errors.push({ line, message: t('There is no instruction "{name}".', { name }) })
      } else if (instruction.code >= codeLimit) {
        errors.push({ line, message: t('The code of {name} does not fit the word: codes go up to {most}.', { name: instruction.name, most: codeLimit - 1 }) })
      } else if (instruction.operand && argument === undefined) {
        errors.push({ line, message: t('{name} needs an operand.', { name: instruction.name }) })
      } else if (!instruction.operand && argument !== undefined) {
        errors.push({ line, message: t('{name} takes no operand.', { name: instruction.name }) })
      } else {
        let operand = 0
        if (argument !== undefined) {
          const raw = valueOf(argument, line)
          const fit = raw === undefined ? undefined : fitted(raw, operandLimit)
          if (raw !== undefined && fit === undefined) {
            errors.push({ line, message: t('An operand holds values up to {most}.', { most: operandLimit - 1 }) })
          }
          operand = fit ?? 0
        }
        value = instruction.code * operandLimit + operand
      }
    }
    if (value !== undefined) words.push({ address, digits: digitsOf(value, width, radix), line })
    address++
  }
  errors.sort((one, other) => one.line - other.line)
  return { words, errors, labels }
}

/**
 * The parameters that put the words into a memory: every word it holds,
 * those the program does not reach set to 0.
 */
export function wordParams(words: readonly AsmWord[], count: number): Record<string, number> {
  const params: Record<string, number> = {}
  for (let address = 0; address < Math.min(count, MAX_WORDS); address++) params[memoryCell(address)] = 0
  for (const word of words) params[memoryCell(word.address)] = packWord(word.digits)
  return params
}

/** The value of a word, as a number in the radix. */
function valueOfWord(digits: Signal, radix: number): number {
  let value = 0
  for (let index = digits.length - 1; index >= 0; index--) value = value * radix + Math.max(0, digits[index])
  return value
}

/**
 * The words a memory holds now, written as a program in `set`: what a
 * memory without a program starts its program from. Zero words at the end
 * are left out; a word no instruction makes is written as `.word`.
 */
export function disassemble(params: Readonly<Record<string, number>>, set: InstructionSet, target: AsmTarget): string {
  const { radix, width } = target
  const operandDigits = Math.min(set.operandDigits, width)
  const operandLimit = radix ** operandDigits
  const count = Math.min(target.words, MAX_WORDS)
  const values: number[] = []
  for (let address = 0; address < count; address++) {
    values.push(valueOfWord(unpackWord(params[memoryCell(address)] ?? 0, width, radix), radix))
  }
  while (values.length > 0 && values[values.length - 1] === 0) values.pop()
  const byCode = new Map(set.instructions.map((instruction) => [instruction.code, instruction]))
  return values
    .map((value) => {
      const instruction = byCode.get(Math.floor(value / operandLimit))
      const operand = value % operandLimit
      if (!instruction || (!instruction.operand && operand !== 0)) return `        .word ${value}`
      return instruction.operand ? `        ${instruction.name} ${operand}` : `        ${instruction.name}`
    })
    .join('\n')
}
