import { msg, t } from '../i18n/index.ts'
import {
  addComponent,
  addJunction,
  addSubcircuit,
  addText,
  addWire,
  emptyDoc,
  setComponentProgram,
} from './document.ts'
import { accumulatorSet, assemble, wordParams } from './assembler.ts'
import type { MemoryProgram } from './assembler.ts'
import { setBusFormat } from './busFormat.ts'
import type { AddComponentOptions, Terminal } from './document.ts'
import { DEFAULT_SETTINGS, toProjectData } from './project.ts'
import type { ProjectData, ProjectSettings } from './project.ts'
import type { Step } from './steps.ts'
import { subRefOf } from './subcircuit.ts'
import type { Circuit } from './subcircuit.ts'

/*
 * Ready-made projects to open and take apart. They are built with the same
 * functions the editor uses, so they cannot drift from the file format.
 */

export interface Example {
  readonly id: string
  readonly name: string
  /** One line for the menu: what it shows. */
  readonly summary: string
  build(): ProjectData
}

/**
 * A drawing in the making. Pins are written "part.pin", e.g. "c3.in0", and
 * a bend in a wire is written as `bend` gave it.
 */
function sketch() {
  let doc = emptyDoc()
  const pin = (ref: string): Terminal => {
    if (ref.startsWith('@')) return { kind: 'junction', junction: ref.slice(1) }
    const [component, name] = ref.split('.')
    const sub = doc.components[component]?.sub
    // On a named circuit the pin is known by the label drawn on it.
    const port = sub
      ? ([...sub.inputs, ...sub.outputs].find((item) => item.label === name)?.port ?? name)
      : name
    return { kind: 'pin', component, port }
  }
  return {
    part(type: string, x: number, y: number, options: AddComponentOptions = {}): string {
      const added = addComponent(doc, type, { x, y }, options)
      doc = added.doc
      return added.id
    },
    chip(circuit: Circuit, x: number, y: number): string {
      const added = addSubcircuit(doc, subRefOf(circuit), { x, y })
      doc = added.doc
      return added.id
    },
    wire(from: string, to: string): void {
      const added = addWire(doc, pin(from), pin(to))
      if (!added) throw new Error(`Cannot wire ${from} to ${to}`)
      doc = added.doc
    },
    /** Writing on the canvas, next to the circuit. */
    note(text: string, x: number, y: number): void {
      doc = addText(doc, { x, y }, text).doc
    },
    /** A point for wires to turn or branch at. */
    bend(x: number, y: number): string {
      const added = addJunction(doc, { x, y })
      doc = added.doc
      return `@${added.id}`
    },
    /** One wire after another, from each stop to the next. */
    run(...stops: readonly string[]): void {
      for (let i = 0; i + 1 < stops.length; i++) this.wire(stops[i], stops[i + 1])
    },
    /** Writes the bus on this pin's net in decimal. */
    decimal(ref: string): void {
      doc = setBusFormat(doc, pin(ref), 'decimal')
    },
    /** Gives a ROM its program and the words assembled from it. */
    program(id: string, program: MemoryProgram, words: Readonly<Record<string, number>>): void {
      doc = setComponentProgram(doc, id, program, words)
    },
    done(id: string, name: string, steps?: readonly Step[]): Circuit {
      return steps ? { id, name, doc, steps } : { id, name, doc }
    },
  }
}

function project(
  circuits: readonly Circuit[],
  active: Circuit,
  settings: Partial<ProjectSettings>,
): ProjectData {
  return toProjectData({
    circuits: Object.fromEntries(circuits.map((circuit) => [circuit.id, circuit])),
    order: circuits.map((circuit) => circuit.id),
    active: active.id,
    settings: { ...DEFAULT_SETTINGS, ...settings },
  })
}

/** Half adder, full adder made of two of them, and a two-bit adder on top. */
function binaryAdder(): ProjectData {
  const half = sketch()
  {
    const a = half.part('input', 0, 0, { label: 'A' })
    const b = half.part('input', 0, 6, { label: 'B' })
    const xor = half.part('xor', 10, 1)
    const and = half.part('and', 10, 7)
    const sum = half.part('output', 18, 1, { label: 'S' })
    const carry = half.part('output', 18, 7, { label: 'C' })
    half.wire(`${a}.out`, `${xor}.in0`)
    half.wire(`${b}.out`, `${xor}.in1`)
    half.wire(`${a}.out`, `${and}.in0`)
    half.wire(`${b}.out`, `${and}.in1`)
    half.wire(`${xor}.out`, `${sum}.in`)
    half.wire(`${and}.out`, `${carry}.in`)
    half.note(t(msg('S is the sum, C the carry')), 9, -4)
  }
  const halfAdder = half.done('k1', t(msg('Half adder')))

  const full = sketch()
  {
    // The carry comes in on top, so that no wire has to cross another.
    const carryIn = full.part('input', 0, 0, { label: 'Cin' })
    const a = full.part('input', 0, 8, { label: 'A' })
    const b = full.part('input', 0, 12, { label: 'B' })
    const first = full.chip(halfAdder, 12, 9)
    const second = full.chip(halfAdder, 28, 1)
    const or = full.part('or', 40, 9)
    const sum = full.part('output', 48, 0, { label: 'S' })
    const carryOut = full.part('output', 48, 9, { label: 'Cout' })
    full.wire(`${a}.out`, `${first}.A`)
    full.wire(`${b}.out`, `${first}.B`)
    full.wire(`${carryIn}.out`, `${second}.A`)
    full.wire(`${first}.S`, `${second}.B`)
    full.wire(`${second}.S`, `${sum}.in`)
    full.wire(`${second}.C`, `${or}.in0`)
    full.wire(`${first}.C`, `${or}.in1`)
    full.wire(`${or}.out`, `${carryOut}.in`)
  }
  const fullAdder = full.done('k2', t(msg('Full adder')))

  const top = sketch()
  const walk: Step[] = []
  {
    const a0 = top.part('input', 0, 0, { label: 'A0' })
    const b0 = top.part('input', 0, 4, { label: 'B0' })
    const a1 = top.part('input', 0, 12, { label: 'A1' })
    const b1 = top.part('input', 0, 16, { label: 'B1' })
    const low = top.chip(halfAdder, 14, 2)
    const high = top.chip(fullAdder, 28, 14)
    const s0 = top.part('output', 40, 1, { label: 'S0' })
    const s1 = top.part('output', 40, 13, { label: 'S1' })
    const carry = top.part('output', 40, 17, { label: 'C' })
    top.wire(`${a0}.out`, `${low}.A`)
    top.wire(`${b0}.out`, `${low}.B`)
    top.wire(`${low}.S`, `${s0}.in`)
    top.wire(`${a1}.out`, `${high}.A`)
    top.wire(`${b1}.out`, `${high}.B`)
    top.wire(`${low}.C`, `${high}.Cin`)
    top.wire(`${high}.S`, `${s1}.in`)
    top.wire(`${high}.Cout`, `${carry}.in`)
    const show = (note: string, a: number, b: number): void => {
      walk.push({
        note,
        inputs: { [a0]: a & 1, [a1]: a >> 1, [b0]: b & 1, [b1]: b >> 1 },
      })
    }
    show('0 + 0 = 0. Every output is off.', 0, 0)
    show('1 + 1 = 2. The low half adder carries into the full adder.', 1, 1)
    show('2 + 1 = 3. No carry anywhere.', 2, 1)
    show('3 + 3 = 6. The sum no longer fits in two bits, so C comes on.', 3, 3)
  }
  const adder = top.done('k3', t(msg('Two-bit adder')), walk)

  return project([adder, fullAdder, halfAdder], adder, {})
}

/**
 * Gates that the Kleene + Shift kit does not have, built from the ones it
 * has, following the recipes in section 4 of the specification.
 */
function ternaryGates(): ProjectData {
  // OR is the largest input: mirror both, take the smallest, mirror back.
  const max = sketch()
  {
    const a = max.part('input', 0, 0, { label: 'A' })
    const b = max.part('input', 0, 6, { label: 'B' })
    const notA = max.part('not', 8, 0)
    const notB = max.part('not', 8, 6)
    const and = max.part('and', 17, 3)
    const not = max.part('not', 25, 3)
    const out = max.part('output', 33, 3, { label: 'Max' })
    max.wire(`${a}.out`, `${notA}.in`)
    max.wire(`${b}.out`, `${notB}.in`)
    max.wire(`${notA}.out`, `${and}.in0`)
    max.wire(`${notB}.out`, `${and}.in1`)
    max.wire(`${and}.out`, `${not}.in`)
    max.wire(`${not}.out`, `${out}.in`)
  }
  const maxGate = max.done('k1', t(msg('Max')))

  // The top value when the input is 0, otherwise 0.
  const is = sketch()
  {
    const x = is.part('input', 0, 3, { label: 'X' })
    const one = is.part('shift', 9, 0, { params: { by: 1 } })
    const two = is.part('shift', 9, 6, { params: { by: 2 } })
    const and = is.part('and', 18, 3)
    const back = is.part('shift', 26, 3, { params: { by: 2 } })
    const not = is.part('not', 34, 3)
    const out = is.part('output', 42, 3, { label: 'Is0' })
    is.wire(`${x}.out`, `${one}.in`)
    is.wire(`${x}.out`, `${two}.in`)
    is.wire(`${one}.out`, `${and}.in0`)
    is.wire(`${two}.out`, `${and}.in1`)
    is.wire(`${and}.out`, `${back}.in`)
    is.wire(`${back}.out`, `${not}.in`)
    is.wire(`${not}.out`, `${out}.in`)
  }
  const isZero = is.done('k2', t(msg('Is zero')))

  // The top value when both inputs are equal: for each value, shift it down
  // to 0 on both sides, test both for 0, and take the largest of the three.
  const eq = sketch()
  const a = eq.part('input', 0, 0, { label: 'A' })
  const b = eq.part('input', 0, 8, { label: 'B' })
  const rows: string[] = []
  for (let value = 0; value < 3; value++) {
    const y = value * 18
    let fromA = `${a}.out`
    let fromB = `${b}.out`
    if (value > 0) {
      const by = 3 - value
      const shiftA = eq.part('shift', 10, y, { params: { by } })
      const shiftB = eq.part('shift', 10, y + 8, { params: { by } })
      eq.wire(fromA, `${shiftA}.in`)
      eq.wire(fromB, `${shiftB}.in`)
      fromA = `${shiftA}.out`
      fromB = `${shiftB}.out`
    }
    const testA = eq.chip(isZero, 22, y)
    const testB = eq.chip(isZero, 22, y + 8)
    const and = eq.part('and', 36, y + 4)
    eq.wire(fromA, `${testA}.X`)
    eq.wire(fromB, `${testB}.X`)
    eq.wire(`${testA}.Is0`, `${and}.in0`)
    eq.wire(`${testB}.Is0`, `${and}.in1`)
    rows.push(`${and}.out`)
  }
  const first = eq.chip(maxGate, 50, 13)
  const second = eq.chip(maxGate, 64, 30)
  const out = eq.part('output', 76, 30, { label: 'Equal' })
  eq.wire(rows[0], `${first}.A`)
  eq.wire(rows[1], `${first}.B`)
  eq.wire(`${first}.Max`, `${second}.A`)
  eq.wire(rows[2], `${second}.B`)
  eq.wire(`${second}.Max`, `${out}.in`)
  const equal = eq.done('k3', t(msg('Equal')))

  return project([equal, isZero, maxGate], equal, {
    radix: 3,
    preset: 'kleene',
    showDigits: true,
  })
}

/**
 * A ripple counter: a row of flip-flops, each clocked by the mirrored output
 * of the one before, so it steps when that one wraps around to 0. `stage`
 * places one flip-flop and wires what makes it count.
 */
function rippleCounter(options: {
  readonly type: 'jkff' | 'tff'
  readonly stages: number
  readonly radix: number
}): Circuit {
  const { type, stages } = options
  const jk = type === 'jkff'
  const counter = sketch()
  const pitch = 18
  // The row of the clock pins, and the rows of Q and its mirror.
  const row = 14
  const qRow = row - 2
  const centre = jk ? row : row - 1
  const resetRow = centre + (jk ? 4 : 3)

  const clock = counter.part('clock', 2, row)
  const reset = counter.part('button', 2, resetRow + 4, { label: 'Reset', key: 'Digit0' })
  const display = counter.part('display', 34 + pitch * stages, row, { params: { digits: stages } })
  const displayX = 30 + pitch * stages
  const firstDigit = row - Math.floor((stages - 1) / 2)

  let previous = `${clock}.out`
  let rail = `${reset}.out`
  for (let i = 0; i < stages; i++) {
    const x = 16 + pitch * i
    const flip = counter.part(type, x, centre)
    // Constants keep every stage counting.
    if (jk) {
      const j = counter.part('const', x - 7, row - 2, { params: { value: options.radix - 1 } })
      const k = counter.part('const', x - 7, row + 2, { params: { value: options.radix - 1 } })
      counter.wire(`${j}.out`, `${flip}.j`)
      counter.wire(`${k}.out`, `${flip}.k`)
    } else {
      const t = counter.part('const', x - 7, row - 2, { params: { value: 1 } })
      counter.wire(`${t}.out`, `${flip}.t`)
    }
    counter.wire(previous, `${flip}.clk`)

    // Q goes up to a lamp, then over the top to its digit of the display.
    const lamp = counter.part('output', x + 9, qRow - 4, { label: `Q${i}` })
    const up = x + 5
    const track = 1 + i
    const column = displayX - 2 - 2 * i
    const tap = counter.bend(up, qRow - 4)
    counter.run(`${flip}.q`, counter.bend(up, qRow), tap, `${lamp}.in`)
    counter.run(
      tap,
      counter.bend(up, track),
      counter.bend(column, track),
      counter.bend(column, firstDigit + i),
      `${display}.in${i}`,
    )

    // The mirrored output clocks the next stage.
    if (i === stages - 1) {
      previous = ''
    } else if (jk) {
      const down = counter.bend(x + 8, row + 2)
      const across = counter.bend(x + 8, row)
      counter.run(`${flip}.nq`, down, across)
      previous = across
    } else {
      previous = `${flip}.nq`
    }

    const below = counter.bend(x, resetRow + 4)
    counter.wire(rail, below)
    counter.wire(below, `${flip}.reset`)
    rail = below
  }
  return counter.done('k1', t(msg('Counter')))
}

function binaryCounter(): ProjectData {
  const counter = rippleCounter({ type: 'jkff', stages: 4, radix: 2 })
  return project([counter], counter, {})
}

function ternaryCounter(): ProjectData {
  const counter = rippleCounter({ type: 'tff', stages: 2, radix: 3 })
  return project([counter], counter, { radix: 3, preset: 'kleene', showDigits: true })
}

/** Two numbers on buses into an adder and a comparator. */
function busAdder(): ProjectData {
  const sheet = sketch()
  const a = sheet.part('input', 0, 0, { label: 'A', params: { width: 4 } })
  const b = sheet.part('input', 0, 6, { label: 'B', params: { width: 4 } })
  const adder = sheet.part('adder', 16, 2)
  const compare = sheet.part('compare', 16, 13)
  const sum = sheet.part('output', 28, 2, { label: 'Sum', params: { width: 4 } })
  const carry = sheet.part('output', 27, 6, { label: 'Carry' })
  const less = sheet.part('output', 27, 12, { label: 'A<B' })
  const equal = sheet.part('output', 27, 15, { label: 'A=B' })
  const more = sheet.part('output', 27, 18, { label: 'A>B' })
  const fromA = sheet.bend(8, 0)
  const fromB = sheet.bend(6, 6)
  sheet.run(`${a}.out`, fromA, sheet.bend(8, 1), `${adder}.a`)
  sheet.run(`${b}.out`, fromB, sheet.bend(6, 2), `${adder}.b`)
  sheet.run(fromA, sheet.bend(8, 13), `${compare}.a`)
  sheet.run(fromB, sheet.bend(6, 14), `${compare}.b`)
  sheet.wire(`${adder}.sum`, `${sum}.in`)
  sheet.run(`${adder}.cout`, sheet.bend(23, 3), sheet.bend(23, 6), `${carry}.in`)
  sheet.wire(`${compare}.lt`, `${less}.in`)
  sheet.run(`${compare}.eq`, sheet.bend(22, 14), sheet.bend(22, 15), `${equal}.in`)
  sheet.run(`${compare}.gt`, sheet.bend(21, 15), sheet.bend(21, 18), `${more}.in`)
  sheet.note(t(msg('A heavy line is a bus: four wires in one')), 13, -5)
  const steps: Step[] = [
    { note: 'A and B are four bits wide. 3 + 2 = 5', inputs: { [a]: '0011', [b]: '0010' } },
    { note: '9 + 9 = 18 does not fit four bits: the carry comes on', inputs: { [a]: '1001', [b]: '1001' } },
    { note: 'Equal numbers: A=B lights up', inputs: { [a]: '0110', [b]: '0110' } },
  ]
  const circuit = sheet.done('k1', t(msg('Bus adder')), steps)
  return project([circuit], circuit, {})
}

/** A counter and a register on a bus, at radix 3. */
function busCounter(): ProjectData {
  const sheet = sketch()
  const clock = sheet.part('clock', 0, 0, { params: { half: 4 } })
  const reset = sheet.part('button', 0, 12, { label: 'Reset' })
  const keep = sheet.part('button', 0, 18, { label: 'Keep' })
  const counter = sheet.part('counter', 14, 1, { params: { width: 2 } })
  const register = sheet.part('register', 30, 13, { params: { width: 2 } })
  const count = sheet.part('output', 30, 1, { label: 'Count', params: { width: 2 } })
  const full = sheet.part('output', 29, 5, { label: 'Full' })
  const kept = sheet.part('output', 42, 13, { label: 'Kept', params: { width: 2 } })
  sheet.wire(`${clock}.out`, `${counter}.clk`)
  sheet.run(`${reset}.out`, sheet.bend(14, 12), `${counter}.reset`)
  const tap = sheet.bend(22, 1)
  sheet.run(`${counter}.q`, tap, `${count}.in`)
  sheet.run(`${counter}.co`, sheet.bend(24, 2), sheet.bend(24, 5), `${full}.in`)
  sheet.run(tap, sheet.bend(22, 12), `${register}.d`)
  sheet.run(`${keep}.out`, sheet.bend(20, 18), sheet.bend(20, 13), `${register}.clk`)
  sheet.wire(`${register}.q`, `${kept}.in`)
  sheet.note(t(msg('Press Keep to copy the count into the register')), 26, 20)
  const circuit = sheet.done('k1', t(msg('Bus counter')))
  return project([circuit], circuit, { radix: 3, preset: 'kleene', showDigits: true })
}

/** The program the small processor starts with. */
export const SMALL_PROGRAM = `; Count down from 9, then make 12 and halve it.
start:  LDI 9       ; begin at nine
loop:   SUB 1       ; one less
        JZ done     ; at zero, leave the loop
        JMP loop
done:   OR 12       ; 0 OR 12 is 12
        SHR         ; half of it: 6
        JMP start   ; and again
`

/** The program the ternary processor starts with. */
export const TERNARY_PROGRAM = `; Count down from 8, then make 2 and triple it twice.
start:  LDI 8       ; begin at eight
loop:   SUB 1       ; one less
        JZ done     ; at zero, leave the loop
        JMP loop
done:   ADD 2       ; 2
        SHL         ; a trit up is three times as much: 6
        SHL         ; 18
        JMP start   ; and again
`

/**
 * An accumulator processor at radix 2 or 3. A program counter steps through
 * a ROM whose words are an instruction (the high digits) and an operand
 * (the low digits). The eight operations of the ALU work on the
 * accumulator and the operand; LDI loads the operand; JMP loads it into
 * the program counter, and JZ does so only while the accumulator is zero,
 * which a decoder of the accumulator tells. A jump leaves the accumulator
 * as it is. The words come from a program in the ROM, which the assembler
 * opens.
 */
function accumulatorProcessor(radix: 2 | 3): ProjectData {
  const { circuit } = processorCircuit(radix, radix === 2 ? SMALL_PROGRAM : TERNARY_PROGRAM, false)
  return project([circuit], circuit, radix === 2 ? {} : { radix: 3, preset: 'kleene' })
}

/**
 * The accumulator processor running `source`. With `manual`, a switch
 * named Clock takes the place of the clock, so a lesson can step it; its
 * id is `clock`.
 */
function processorCircuit(radix: 2 | 3, source: string, manual: boolean, steps?: (clock: string) => Step[]): { circuit: Circuit; clock: string } {
  const digits = radix === 2 ? 4 : 3
  const set = accumulatorSet(2 * digits)
  const target = { radix, width: 2 * digits, words: radix ** digits }
  const { words, errors } = assemble(source, set, target)
  if (errors.length > 0) throw new Error(`The example program does not assemble: ${errors[0].message}`)
  const cpu = sketch()
  const clock = manual ? cpu.part('input', 0, 10, { label: t(msg('Clock')) }) : cpu.part('clock', 0, 10, { params: { half: 10 } })
  const pc = cpu.part('counter', 8, 8, { params: { width: digits }, label: 'PC' })
  const rom = cpu.part('rom', 22, 8, { params: { address: digits, width: 2 * digits }, label: 'Program' })
  cpu.program(rom, { source, set }, wordParams(words, target.words))
  const split = cpu.part('split', 34, 8, { params: { width: 2 * digits, each: digits } })
  const alu = cpu.part('alu', 46, 0, { params: { width: digits, select: digits } })
  const pick = cpu.part('mux', 58, 2, { params: { inputs: radix, select: 1, width: digits } })
  const acc = cpu.part('register', 70, 2, { params: { width: digits }, label: 'ACC' })
  const shown = cpu.part('output', 84, 2, { params: { width: digits }, label: 'ACC' })
  const where = cpu.part('output', 22, 22, { params: { width: digits }, label: 'PC' })
  const decode = cpu.part('decoder', 46, 14, { params: { outputs: 11, select: digits }, label: 'Instruction' })
  const zero = cpu.part('decoder', 84, 12, { params: { outputs: 2, select: digits }, label: 'Zero' })
  const notJmp = cpu.part('not', 58, 22)
  const notJz = cpu.part('not', 58, 28)
  const keep = cpu.part('and', 66, 24)
  const taken = cpu.part('and', 74, 30)
  const notTaken = cpu.part('not', 82, 30)
  const stay = cpu.part('and', 90, 24)
  const load = cpu.part('not', 98, 24)
  cpu.wire(`${clock}.out`, `${pc}.clk`)
  cpu.wire(`${clock}.out`, `${acc}.clk`)
  cpu.wire(`${pc}.q`, `${rom}.a`)
  cpu.wire(`${pc}.q`, `${where}.in`)
  cpu.wire(`${rom}.q`, `${split}.in`)
  // The operand: for the ALU, for LDI and for a jump.
  cpu.wire(`${split}.d0`, `${alu}.b`)
  for (let way = 1; way < radix; way++) cpu.wire(`${split}.d0`, `${pick}.in${way}`)
  cpu.wire(`${split}.d0`, `${pc}.d`)
  // The instruction: an operation of the ALU, or one the decoder names.
  cpu.wire(`${split}.d1`, `${alu}.op`)
  cpu.wire(`${split}.d1`, `${decode}.sel`)
  cpu.wire(`${acc}.q`, `${alu}.a`)
  cpu.wire(`${alu}.y`, `${pick}.in0`)
  cpu.wire(`${decode}.out8`, `${pick}.sel`)
  cpu.wire(`${pick}.out`, `${acc}.d`)
  cpu.wire(`${acc}.q`, `${shown}.in`)
  cpu.wire(`${acc}.q`, `${zero}.sel`)
  // The accumulator keeps its value through a jump.
  cpu.wire(`${decode}.out9`, `${notJmp}.in`)
  cpu.wire(`${decode}.out10`, `${notJz}.in`)
  cpu.wire(`${notJmp}.out`, `${keep}.in0`)
  cpu.wire(`${notJz}.out`, `${keep}.in1`)
  cpu.wire(`${keep}.out`, `${acc}.en`)
  // The counter loads on JMP, and on JZ while the accumulator is zero.
  cpu.wire(`${decode}.out10`, `${taken}.in0`)
  cpu.wire(`${zero}.out0`, `${taken}.in1`)
  cpu.wire(`${taken}.out`, `${notTaken}.in`)
  cpu.wire(`${notJmp}.out`, `${stay}.in0`)
  cpu.wire(`${notTaken}.out`, `${stay}.in1`)
  cpu.wire(`${stay}.out`, `${load}.in`)
  cpu.wire(`${load}.out`, `${pc}.load`)
  if (manual) for (const ref of [`${acc}.q`, `${pc}.q`]) cpu.decimal(ref)
  const circuit = cpu.done('k1', manual ? t(msg('A processor, step by step')) : t(msg('Processor')), steps?.(clock))
  return { circuit, clock }
}

/*
 * Lessons: small circuits whose presentation steps explain them one step at
 * a time. They are built when opened, so their notes are in the language of
 * the interface.
 */

const GATES_NOTES = [
  msg('Both switches are off. AND gives 1 only when both inputs are 1, OR when either is, XOR when they differ.'),
  msg('A is on. OR and XOR come on; AND waits for B as well.'),
  msg('Only B is on. A gate does not care which input is which.'),
  msg('Both are on. AND and OR give 1, and XOR goes off: the inputs no longer differ.'),
]

function gatesLesson(): ProjectData {
  const sheet = sketch()
  const a = sheet.part('input', 0, 0, { label: 'A' })
  const b = sheet.part('input', 0, 8, { label: 'B' })
  const and = sheet.part('and', 12, 0)
  const or = sheet.part('or', 12, 6)
  const xor = sheet.part('xor', 12, 12)
  const outs = ['AND', 'OR', 'XOR'].map((label, index) => sheet.part('output', 22, index * 6, { label }))
  ;[and, or, xor].forEach((gate, index) => {
    sheet.wire(`${a}.out`, `${gate}.in0`)
    sheet.wire(`${b}.out`, `${gate}.in1`)
    sheet.wire(`${gate}.out`, `${outs[index]}.in`)
  })
  const steps: Step[] = GATES_NOTES.map((note, index) => ({
    note: t(note),
    inputs: { [a]: index & 1, [b]: index >> 1 },
  }))
  const circuit = sheet.done('k1', t(msg('Three gates')), steps)
  return project([circuit], circuit, {})
}

const LATCH_NOTES = [
  msg('Two NOR gates feed each other. Turn S on to set the latch: Q comes on.'),
  msg('S is off again, and Q stays on. The loop remembers: this is one bit of memory.'),
  msg('Turn R on to reset it: Q goes off.'),
  msg('R is off again, and Q stays off until the next S.'),
]

function latchLesson(): ProjectData {
  const sheet = sketch()
  const set = sheet.part('input', 0, 0, { label: 'S' })
  const reset = sheet.part('input', 0, 10, { label: 'R' })
  const top = sheet.part('nor', 12, 1)
  const bottom = sheet.part('nor', 12, 9)
  const q = sheet.part('output', 24, 9, { label: 'Q' })
  const nq = sheet.part('output', 24, 1, { label: 'Q̄' })
  sheet.wire(`${set}.out`, `${top}.in0`)
  sheet.wire(`${reset}.out`, `${bottom}.in1`)
  sheet.wire(`${bottom}.out`, `${top}.in1`)
  sheet.wire(`${top}.out`, `${bottom}.in0`)
  sheet.wire(`${bottom}.out`, `${q}.in`)
  sheet.wire(`${top}.out`, `${nq}.in`)
  const values = [
    [1, 0],
    [0, 0],
    [0, 1],
    [0, 0],
  ]
  const steps: Step[] = LATCH_NOTES.map((note, index) => ({
    note: t(note),
    inputs: { [set]: values[index][0], [reset]: values[index][1] },
  }))
  const circuit = sheet.done('k1', t(msg('A latch')), steps)
  return project([circuit], circuit, {})
}

const HAZARD_NOTES = [
  msg('Y is A AND NOT A, which should always be 0. Open the timing diagram and turn on Find glitches.'),
  msg('A came on. For one tick NOT A was still 1, so Y flashed on: a glitch, ringed in the timing diagram.'),
  msg('A went off. NOT A comes on after A is already off, so nothing flashes this way round.'),
]

function hazardLesson(): ProjectData {
  const sheet = sketch()
  const a = sheet.part('input', 0, 4, { label: 'A' })
  const not = sheet.part('not', 10, 8)
  const and = sheet.part('and', 20, 4)
  const y = sheet.part('output', 30, 4, { label: 'Y' })
  sheet.wire(`${a}.out`, `${and}.in0`)
  sheet.wire(`${a}.out`, `${not}.in`)
  sheet.wire(`${not}.out`, `${and}.in1`)
  sheet.wire(`${and}.out`, `${y}.in`)
  const steps: Step[] = HAZARD_NOTES.map((note, index) => ({ note: t(note), inputs: { [a]: index === 1 ? 1 : 0 } }))
  const circuit = sheet.done('k1', t(msg('A glitch')), steps)
  return project([circuit], circuit, {})
}

/** The program of the processor lesson: short enough to follow one clock at a time. */
const LESSON_PROGRAM = `; Load 5, add 2, and go back to the start.
start:  LDI 5
        ADD 2
        JMP start
`

const PROCESSOR_NOTES = [
  msg('The program counter PC is 0, so the ROM gives its first word: LDI 5. Nothing moves until the clock rises.'),
  msg('The clock rose. The accumulator ACC took 5, which LDI loads, and PC counted on to 1.'),
  msg('The clock fell, and nothing moved. The ROM now gives ADD 2, and the ALU already has 5 + 2 waiting for ACC.'),
  msg('ACC is 7 and PC is 2, where the word is JMP start. The decoder of the instruction tells the counter to load.'),
  msg('On the next rise PC loads the operand, 0, in place of counting, and ACC keeps 7 through the jump.'),
  msg('PC is back at 0 and the loop goes on. Select the ROM and choose Edit the program to write your own.'),
]

/** The small processor with a switch for its clock, one rise or fall a step. */
function processorLesson(): ProjectData {
  const { circuit } = processorCircuit(2, LESSON_PROGRAM, true, (clock) =>
    PROCESSOR_NOTES.map((note, index) => ({ note: t(note), inputs: { [clock]: index % 2 } })),
  )
  return project([circuit], circuit, {})
}

/** The program of the assembler lesson. */
const ASSEMBLER_PROGRAM = `; Words for a ROM, one line each.
start:  LDI 4       ; load 4
        ADD 3       ; add 3
        JMP start   ; back to the label start
`

/** A ROM holding an assembled program, read one address at a time: each word cut into its instruction and its operand. */
function assemblerLesson(): ProjectData {
  const set = accumulatorSet(8)
  const target = { radix: 2, width: 8, words: 16 }
  const { words, errors } = assemble(ASSEMBLER_PROGRAM, set, target)
  if (errors.length > 0) throw new Error(`The lesson program does not assemble: ${errors[0].message}`)
  const sheet = sketch()
  const address = sheet.part('input', 0, 4, { params: { width: 4 }, label: t(msg('Address')) })
  const rom = sheet.part('rom', 12, 2, { params: { address: 4, width: 8 }, label: 'ROM' })
  sheet.program(rom, { source: ASSEMBLER_PROGRAM, set }, wordParams(words, target.words))
  const split = sheet.part('split', 24, 2, { params: { width: 8, each: 4 } })
  const operand = sheet.part('output', 34, 0, { params: { width: 4 }, label: t(msg('Operand')) })
  const instruction = sheet.part('output', 34, 8, { params: { width: 4 }, label: t(msg('Instruction')) })
  sheet.wire(`${address}.out`, `${rom}.a`)
  sheet.wire(`${rom}.q`, `${split}.in`)
  sheet.wire(`${split}.d0`, `${operand}.in`)
  sheet.wire(`${split}.d1`, `${instruction}.in`)
  for (const ref of [`${address}.out`, `${split}.d0`, `${split}.d1`]) sheet.decimal(ref)
  const code = (name: string): number => set.instructions.find((item) => item.name === name)!.code
  const notes = [
    t(msg('Word 0 is the line LDI 4. The high digits hold the code of LDI, {code}, and the low digits the operand, 4.'), { code: code('LDI') }),
    t(msg('Word 1 is ADD 3: the code of ADD, {code}, and the operand 3. A comment after ; becomes nothing.'), { code: code('ADD') }),
    t(msg('Word 2 is JMP start. The label start names address 0, so the operand is 0, and JMP is code {code}.'), { code: code('JMP') }),
    t(msg('Word 3 has no line, so it is 0. Select the ROM and choose Edit the program: change a line, and Assemble into the memory writes the words.')),
  ]
  const steps: Step[] = notes.map((note, index) => ({ note, inputs: { [address]: index.toString(2).padStart(4, '0') } }))
  const circuit = sheet.done('k1', t(msg('The assembler')), steps)
  return project([circuit], circuit, {})
}

/** The lessons, in the order to take them. Each opens with its steps on screen. */
export const LESSONS: readonly Example[] = [
  { id: 'lesson-gates', name: msg('Three gates'), summary: msg('What AND, OR and XOR do, one input at a time'), build: gatesLesson },
  { id: 'lesson-latch', name: msg('A latch'), summary: msg('Two NOR gates that remember one bit'), build: latchLesson },
  { id: 'lesson-glitch', name: msg('A glitch'), summary: msg('Why A AND NOT A can flash, seen in the timing diagram'), build: hazardLesson },
  { id: 'lesson-assembler', name: msg('The assembler'), summary: msg('How each line of a program becomes a word of a ROM'), build: assemblerLesson },
  {
    id: 'lesson-processor',
    name: msg('A processor, step by step'),
    summary: msg('Work the clock by hand and follow a program through PC, ROM and ACC'),
    build: processorLesson,
  },
]

export const EXAMPLES: readonly Example[] = [
  {
    id: 'binary-adder',
    name: msg('Two-bit adder'),
    summary: msg('Radix 2. A half adder, used in a full adder, used in an adder'),
    build: binaryAdder,
  },
  {
    id: 'ternary-gates',
    name: msg('Ternary gates'),
    summary: msg('Radix 3. Max, Is zero and Equal, built from NOT, AND and Shift'),
    build: ternaryGates,
  },
  {
    id: 'binary-counter',
    name: msg('Four-bit counter'),
    summary: msg('Radix 2. Four JK flip-flops and a clock count from 0 to 15'),
    build: binaryCounter,
  },
  {
    id: 'ternary-counter',
    name: msg('Ternary counter'),
    summary: msg('Radix 3. Two T flip-flops count from 0 to 8, one ternary digit each'),
    build: ternaryCounter,
  },
  {
    id: 'bus-adder',
    name: msg('Adder on a bus'),
    summary: msg('Radix 2. Two four-bit numbers, an adder and a comparator'),
    build: busAdder,
  },
  {
    id: 'bus-counter',
    name: msg('Ternary bus counter'),
    summary: msg('Radix 3. A counter counts from 00 to 22, and a register keeps a copy'),
    build: busCounter,
  },
  {
    id: 'small-processor',
    name: msg('Small processor'),
    summary: msg('Radix 2. An assembled program runs an ALU on an accumulator, with jumps, one instruction a clock'),
    build: () => accumulatorProcessor(2),
  },
  {
    id: 'ternary-processor',
    name: msg('Ternary processor'),
    summary: msg('Radix 3. The same processor in trits: 27 words of program and numbers up to 26'),
    build: () => accumulatorProcessor(3),
  },
]
