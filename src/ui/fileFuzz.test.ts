import { describe, expect, it } from 'vitest'
import { EXAMPLES, LESSONS } from '../editor/index.ts'
import { CHALLENGES } from '../editor/challenges.ts'
import { logisimCircuits } from '../editor/logisimImport.ts'
import { fromProjectData, toProjectData } from '../editor/project.ts'
import type { ProjectData } from '../editor/project.ts'
import { SimBridge } from '../editor/simBridge.ts'
import { verilogCircuits } from '../editor/verilogImport.ts'
import { XmlError, parseXml } from '../editor/xml.ts'
import { ProjectFileError, parseProject, serializeProject } from '../io/index.ts'
import { readShareFragment, unpackShared } from '../io/shareLink.ts'
import { makeBackup, parseBackup } from '../io/backup.ts'

/*
 * A file can come from anyone. These tests feed the readers thousands of
 * damaged and made-up files and hold them to their promises: the strict
 * reader refuses with a `ProjectFileError` and nothing else, the lenient one
 * never throws, what it keeps the strict one accepts again, and nothing
 * takes long. The random numbers come from a seed, so a failure repeats.
 */

/** A small, fast generator of numbers in [0, 1), the same for the same seed. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

type Rand = () => number
const pick = <T>(rand: Rand, items: readonly T[]): T => items[Math.floor(rand() * items.length)]

/** Values a hostile or careless file might hold where something else belongs. */
function oddValue(rand: Rand, depth = 0): unknown {
  const choices: (() => unknown)[] = [
    () => null,
    () => true,
    () => 0,
    () => -1,
    () => 1e308,
    () => -1e308,
    () => 2 ** 53 + 1,
    () => 0.5,
    () => Math.floor(rand() * 200) - 100,
    () => '',
    () => 'x'.repeat(Math.floor(rand() * 3) === 0 ? 100_000 : 40),
    () => '__proto__',
    () => 'constructor',
    () => '../../etc',
    () => '<script>alert(1)</script>',
    () => '\u0000\u202e',
    () => String(Math.floor(rand() * 20)),
    () => 'c1',
    () => 'and',
    () => 'rom',
    () => 'sub',
    () => [],
    () => ({}),
    () => ({ __proto__: { polluted: true } }),
    () => JSON.parse('{"__proto__": {"polluted": true}}'),
  ]
  if (depth < 3) {
    choices.push(
      () => Array.from({ length: Math.floor(rand() * 4) }, () => oddValue(rand, depth + 1)),
      () => ({ [pick(rand, ['id', 'type', 'x', 'y', 'from', 'to', 'params'])]: oddValue(rand, depth + 1) }),
    )
  }
  return pick(rand, choices)()
}

/** Every place in a value where something can be changed: its path from the top. */
function paths(value: unknown, path: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] {
  out.push(path)
  if (Array.isArray(value)) value.forEach((item, index) => paths(item, [...path, index], out))
  else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) paths((value as Record<string, unknown>)[key], [...path, key], out)
  }
  return out
}

/** A copy of the data with a few places broken: changed, removed, repeated or emptied. */
function mutate(data: unknown, rand: Rand): unknown {
  const copy = structuredClone(data) as Record<string, unknown>
  const count = 1 + Math.floor(rand() * 4)
  for (let n = 0; n < count; n++) {
    const all = paths(copy).filter((path) => path.length > 0)
    if (all.length === 0) break
    const path = pick(rand, all)
    let parent: unknown = copy
    for (const step of path.slice(0, -1)) parent = (parent as Record<string | number, unknown>)[step]
    const key = path[path.length - 1]
    const holder = parent as Record<string | number, unknown>
    const kind = rand()
    if (kind < 0.55) holder[key] = oddValue(rand)
    else if (kind < 0.75) {
      if (Array.isArray(holder)) holder.splice(Number(key), 1)
      else delete holder[key]
    } else if (kind < 0.9 && Array.isArray(holder)) {
      // The same item twice: a repeated id.
      holder.push(structuredClone(holder[Number(key)]))
    } else holder[key] = Array.isArray(holder[key]) ? [] : {}
  }
  return copy
}

/** Text damaged the way a file is damaged: cut short, a run changed, bytes thrown in. */
function damage(text: string, rand: Rand): string {
  const at = Math.floor(rand() * text.length)
  const kind = rand()
  if (kind < 0.25) return text.slice(0, at)
  if (kind < 0.5) return text.slice(0, at) + pick(rand, ['{', '}', '[', ']', '"', ',', ':', '\\', '\u0000', '1e999', 'null']) + text.slice(at)
  if (kind < 0.75) return text.slice(0, at) + text.slice(at + 1 + Math.floor(rand() * 20))
  const from = Math.floor(rand() * text.length)
  return text.slice(0, at) + text.slice(from, from + 50) + text.slice(at)
}

/** Projects to start from: every example, lesson and challenge. */
const SEEDS: ProjectData[] = [
  ...EXAMPLES.map((example) => example.build()),
  ...LESSONS.map((lesson) => lesson.build()),
  ...CHALLENGES.slice(0, 4).map((challenge) => ({
    ...EXAMPLES[0].build(),
    circuits: [{ ...EXAMPLES[0].build().circuits[0], challenge: challenge.id }],
  })),
]

/** The lenient reader must not throw, and what it keeps must be a file the strict one takes. */
function readLeniently(data: unknown): void {
  const loaded = fromProjectData(data as ProjectData)
  const again = serializeProject(toProjectData(loaded))
  expect(() => parseProject(again)).not.toThrow()
  // A drawing it keeps can be simulated.
  const library = Object.fromEntries(Object.values(loaded.circuits).map((circuit) => [circuit.id, circuit]))
  const bridge = new SimBridge()
  bridge.sync(loaded.circuits[loaded.active].doc, library)
}

function readStrictly(text: string): void {
  try {
    const data = parseProject(text)
    readLeniently(data)
  } catch (error) {
    if (!(error instanceof ProjectFileError)) throw error
  }
}

const ROUNDS = 400

describe('the project readers against damaged files', () => {
  it('refuse a damaged text with a ProjectFileError, or read it', () => {
    const rand = random(1)
    const started = performance.now()
    for (let round = 0; round < ROUNDS; round++) {
      const text = serializeProject(pick(rand, SEEDS))
      let damaged = text
      for (let n = 0, count = 1 + Math.floor(rand() * 3); n < count; n++) damaged = damage(damaged, rand)
      readStrictly(damaged)
    }
    expect(performance.now() - started).toBeLessThan(60_000)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('read data with broken values, or refuse it, and never throw anything else', () => {
    const rand = random(2)
    for (let round = 0; round < ROUNDS; round++) {
      const data = mutate(pick(rand, SEEDS), rand)
      readLeniently(data)
      readStrictly(JSON.stringify(data))
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('read anything at all without throwing in the lenient reader', () => {
    const rand = random(3)
    for (let round = 0; round < ROUNDS; round++) {
      const data = rand() < 0.5 ? oddValue(rand) : { version: oddValue(rand), circuits: oddValue(rand), settings: oddValue(rand), active: oddValue(rand) }
      readLeniently(data ?? {})
      readStrictly(JSON.stringify(data) ?? '')
    }
  })

  it('refuse text that is not JSON, or JSON of the wrong shape', () => {
    for (const text of ['', ' ', 'null', '[]', '"x"', '1', '{', '{"a":', '\u0000', '{}'.repeat(1000), '['.repeat(100_000)]) {
      readStrictly(text)
    }
  })
})

describe('the other readers against damaged input', () => {
  it('unpack a damaged share link, or refuse it with a ProjectFileError', async () => {
    const rand = random(4)
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=%&#'
    for (let round = 0; round < 200; round++) {
      const fragment = `#n=x&p=${Array.from({ length: Math.floor(rand() * 400) }, () => pick(rand, [...alphabet])).join('')}`
      try {
        const shared = readShareFragment(fragment)
        if (shared) readStrictly(await unpackShared(shared.data))
      } catch (error) {
        if (!(error instanceof ProjectFileError)) throw error
      }
    }
  })

  it('read damaged XML, or refuse it with an XmlError', () => {
    const rand = random(5)
    // A named circuit used twice, one of them turned, and a splitter between a bus and two wires.
    const xml = `<?xml version="1.0"?><project source="3.8.0"><lib desc="#Wiring" name="0"/><lib desc="#Gates" name="1"/><main name="main"/>
<circuit name="main"><wire from="(100,100)" to="(140,100)"/><wire from="(160,80)" to="(270,80)"/><wire from="(160,90)" to="(270,90)"/>
<comp lib="0" loc="(100,100)" name="Pin"><a name="label" val="A"/><a name="width" val="2"/></comp>
<comp lib="0" loc="(140,100)" name="Splitter"><a name="incoming" val="2"/><a name="bit1" val="0"/></comp>
<comp loc="(300,80)" name="inv"/><comp loc="(400,200)" name="inv"><a name="facing" val="south"/></comp>
<comp lib="0" loc="(360,80)" name="Pin"><a name="facing" val="west"/><a name="output" val="true"/></comp></circuit>
<circuit name="inv"><a name="appearance" val="logisim_evolution"/><wire from="(50,100)" to="(160,100)"/>
<comp lib="0" loc="(50,100)" name="Pin"><a name="label" val="x"/></comp><comp lib="1" loc="(200,100)" name="NOT Gate"/>
<comp lib="0" loc="(240,100)" name="Pin"><a name="facing" val="west"/><a name="type" val="output"/></comp></circuit></project>`
    expect(logisimCircuits(xml)).toHaveProperty('circuits')
    for (let round = 0; round < ROUNDS; round++) {
      let text = xml
      for (let n = 0, count = 1 + Math.floor(rand() * 3); n < count; n++) text = damage(text, rand)
      try {
        parseXml(text)
      } catch (error) {
        if (!(error instanceof XmlError)) throw error
      }
      // The Logisim reader answers with a problem; it never throws, and what it builds runs.
      const read = logisimCircuits(text)
      if ('circuits' in read) {
        const library = Object.fromEntries(read.circuits.map((circuit) => [circuit.id, circuit]))
        for (const circuit of read.circuits) new SimBridge().sync(circuit.doc, library)
      }
    }
  })

  it('read a damaged backup, or name a problem, and keep only projects the strict reader takes', () => {
    const rand = random(7)
    const backup = makeBackup(
      SEEDS.slice(0, 4).map((data, index) => ({ name: `P${index}`, saved: 1000 + index, text: serializeProject(data) })),
    )
    for (let round = 0; round < ROUNDS / 4; round++) {
      const text =
        rand() < 0.5 ? damage(backup, rand) : JSON.stringify(mutate(JSON.parse(backup) as unknown, rand))
      const read = parseBackup(text)
      if ('problem' in read) {
        expect(typeof read.problem).toBe('string')
        continue
      }
      for (const project of read.projects) {
        expect(() => parseProject(project.text)).not.toThrow()
        expect(project.name.length).toBeGreaterThan(0)
      }
    }
  })

  it('read damaged Verilog, or name a problem, and never throw', () => {
    const rand = random(6)
    const source = `module half(input a, input b, output s, output c);
  assign s = a ^ b;
  assign c = a & b;
endmodule
module count(input clk, output reg [3:0] q);
  always @(posedge clk) q <= q + 1;
endmodule`
    const gates = new Set(['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer'])
    for (let round = 0; round < ROUNDS; round++) {
      let text = source
      for (let n = 0, count = 1 + Math.floor(rand() * 3); n < count; n++) text = damage(text, rand)
      expect(() => verilogCircuits(text, { gates, circuits: {}, nextCircuit: 1 })).not.toThrow()
    }
  })
})
