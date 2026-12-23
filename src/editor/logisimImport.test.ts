import { describe, expect, it } from 'vitest'
import { terminalKey } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { gateInputOffset, logisimCircuits } from './logisimImport.ts'
import type { LogisimBuilt } from './logisimImport.ts'
import type { Library } from './flatten.ts'
import { SimBridge } from './simBridge.ts'

const HALF_ADDER = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<project source="2.7.1" version="1.0">
  This file is intended to be loaded by Logisim (http://www.cburch.com/logisim/).
  <lib desc="#Wiring" name="0"/>
  <lib desc="#Gates" name="1"/>
  <lib desc="#Base" name="6"/>
  <main name="main"/>
  <circuit name="main">
    <a name="circuit" val="main"/>
    <wire from="(100,100)" to="(140,100)"/>
    <wire from="(120,100)" to="(120,180)"/>
    <wire from="(120,180)" to="(150,180)"/>
    <wire from="(100,140)" to="(140,140)"/>
    <wire from="(110,140)" to="(110,220)"/>
    <wire from="(110,220)" to="(150,220)"/>
    <wire from="(200,120)" to="(260,120)"/>
    <wire from="(200,200)" to="(260,200)"/>
    <comp lib="0" loc="(100,100)" name="Pin"><a name="label" val="A"/></comp>
    <comp lib="0" loc="(100,140)" name="Pin"><a name="label" val="B"/></comp>
    <comp lib="1" loc="(200,120)" name="XOR Gate"><a name="inputs" val="2"/></comp>
    <comp lib="1" loc="(200,200)" name="AND Gate"/>
    <comp lib="0" loc="(260,120)" name="Pin">
      <a name="facing" val="west"/><a name="output" val="true"/><a name="label" val="S"/>
    </comp>
    <comp lib="0" loc="(260,200)" name="Pin">
      <a name="facing" val="west"/><a name="output" val="true"/><a name="label" val="C"/>
    </comp>
    <comp lib="6" loc="(180,60)" name="Text"><a name="text" val="Half adder"/></comp>
  </circuit>
</project>
`

const TUNNELS = `<?xml version="1.0" encoding="UTF-8"?>
<project source="3.8.0" version="1.0">
  <lib desc="#Wiring" name="0"/>
  <lib desc="#Gates" name="1"/>
  <main name="inv"/>
  <circuit name="inv">
    <wire from="(50,100)" to="(80,100)"/>
    <wire from="(150,100)" to="(170,100)"/>
    <wire from="(200,100)" to="(240,100)"/>
    <comp lib="0" loc="(50,100)" name="Pin"><a name="label" val="A"/></comp>
    <comp lib="0" loc="(80,100)" name="Tunnel"><a name="facing" val="west"/><a name="label" val="x"/></comp>
    <comp lib="0" loc="(150,100)" name="Tunnel"><a name="label" val="x"/></comp>
    <comp lib="1" loc="(200,100)" name="NOT Gate"/>
    <comp lib="0" loc="(240,100)" name="Pin"><a name="facing" val="west"/><a name="type" val="output"/><a name="label" val="Y"/></comp>
  </circuit>
</project>
`

/** A bus of two bits from A, taken apart into Y0 and Y1. */
const SPLIT = `<?xml version="1.0" encoding="UTF-8"?>
<project source="3.8.0" version="1.0">
  <lib desc="#Wiring" name="0"/>
  <main name="main"/>
  <circuit name="main">
    <wire from="(100,100)" to="(140,100)"/>
    <wire from="(160,80)" to="(200,80)"/>
    <wire from="(160,90)" to="(220,90)"/>
    <comp lib="0" loc="(100,100)" name="Pin"><a name="label" val="A"/><a name="width" val="2"/></comp>
    <comp lib="0" loc="(140,100)" name="Splitter"><a name="incoming" val="2"/></comp>
    <comp lib="0" loc="(200,80)" name="Pin"><a name="facing" val="west"/><a name="type" val="output"/><a name="label" val="Y0"/></comp>
    <comp lib="0" loc="(220,90)" name="Pin"><a name="facing" val="west"/><a name="type" val="output"/><a name="label" val="Y1"/></comp>
  </circuit>
</project>
`

/** A and B put together into a bus of two bits, Y; the splitter faces west, its ends on the left. */
const MERGE = `<?xml version="1.0" encoding="UTF-8"?>
<project source="3.8.0" version="1.0">
  <lib desc="#Wiring" name="0"/>
  <main name="main"/>
  <circuit name="main">
    <wire from="(100,100)" to="(220,100)"/>
    <wire from="(100,130)" to="(220,130)"/>
    <wire from="(220,130)" to="(220,110)"/>
    <wire from="(240,120)" to="(240,200)"/>
    <wire from="(240,200)" to="(260,200)"/>
    <comp lib="0" loc="(100,100)" name="Pin"><a name="label" val="A"/></comp>
    <comp lib="0" loc="(100,130)" name="Pin"><a name="label" val="B"/></comp>
    <comp lib="0" loc="(240,120)" name="Splitter"><a name="facing" val="west"/><a name="appear" val="right"/></comp>
    <comp lib="0" loc="(260,200)" name="Pin"><a name="facing" val="west"/><a name="type" val="output"/><a name="label" val="Y"/><a name="width" val="2"/></comp>
  </circuit>
</project>
`

/** The half adder as "ha", used twice by "main": once facing east, once facing south. */
const USES = HALF_ADDER.replace('<main name="main"/>', `<main name="main"/>
  <circuit name="main">
    <wire from="(200,100)" to="(270,100)"/>
    <wire from="(200,110)" to="(270,110)"/>
    <wire from="(300,100)" to="(360,100)"/>
    <wire from="(300,110)" to="(380,110)"/>
    <comp lib="0" loc="(200,100)" name="Pin"><a name="label" val="X"/></comp>
    <comp lib="0" loc="(200,110)" name="Pin"><a name="label" val="Y"/></comp>
    <comp loc="(300,100)" name="ha"/>
    <comp lib="0" loc="(360,100)" name="Pin"><a name="facing" val="west"/><a name="output" val="true"/><a name="label" val="S"/></comp>
    <comp lib="0" loc="(380,110)" name="Pin"><a name="facing" val="west"/><a name="output" val="true"/><a name="label" val="C"/></comp>
    <wire from="(200,100)" to="(200,60)"/>
    <wire from="(200,60)" to="(500,60)"/>
    <wire from="(200,110)" to="(190,110)"/>
    <wire from="(190,110)" to="(190,180)"/>
    <wire from="(190,180)" to="(490,180)"/>
    <wire from="(490,180)" to="(490,200)"/>
    <wire from="(500,60)" to="(500,200)"/>
    <comp loc="(500,230)" name="ha"><a name="facing" val="south"/></comp>
    <wire from="(500,230)" to="(500,300)"/>
    <wire from="(490,230)" to="(490,320)"/>
    <comp lib="0" loc="(500,300)" name="Pin"><a name="facing" val="north"/><a name="output" val="true"/><a name="label" val="S2"/></comp>
    <comp lib="0" loc="(490,320)" name="Pin"><a name="facing" val="north"/><a name="output" val="true"/><a name="label" val="C2"/></comp>
  </circuit>`).replace('<circuit name="main">\n    <a name="circuit" val="main"/>', '<circuit name="ha">')

const libraryOf = (circuits: LogisimBuilt['circuits']): Library => Object.fromEntries(circuits.map((circuit) => [circuit.id, circuit]))

function built(text: string): LogisimBuilt {
  const result = logisimCircuits(text)
  if ('problem' in result) throw new Error(result.problem)
  return result
}

/** What the outputs read, by label, for these switch values by label. */
function run(doc: CircuitDoc, values: Record<string, number>): Record<string, number> {
  const bridge = new SimBridge()
  bridge.sync(doc, {})
  const parts = Object.values(doc.components)
  for (const [label, value] of Object.entries(values)) {
    bridge.setInput(parts.find((part) => part.type === 'input' && part.label === label)!.id, value)
  }
  bridge.sim.settle()
  const read: Record<string, number> = {}
  for (const part of parts.filter((part) => part.type === 'output')) {
    read[part.label!] = bridge.probeTerminal(terminalKey({ kind: 'pin', component: part.id, port: 'in' }))!.value[0]
  }
  return read
}

/** What the outputs read as numbers, by label, for these switch values by label. */
function readAll(doc: CircuitDoc, values: Record<string, number>, library: Library = {}): Record<string, number> {
  const bridge = new SimBridge()
  bridge.sync(doc, library)
  const parts = Object.values(doc.components)
  for (const [label, value] of Object.entries(values)) {
    const part = parts.find((part) => part.type === 'input' && part.label === label)!
    const width = Number(part.params.width ?? 1)
    bridge.setInput(part.id, width > 1 ? value.toString(2).padStart(width, '0') : value)
  }
  bridge.sim.settle()
  const read: Record<string, number> = {}
  for (const part of parts.filter((part) => part.type === 'output')) {
    const digits = bridge.probeTerminal(terminalKey({ kind: 'pin', component: part.id, port: 'in' }))!.value
    read[part.label!] = digits.reduce<number>((sum, digit, index) => sum + (typeof digit === 'number' ? digit : NaN) * 2 ** index, 0)
  }
  return read
}

describe('gate inputs where Logisim puts them', () => {
  it('matches the layouts Logisim draws', () => {
    expect([0, 1].map((index) => gateInputOffset(2, 50, index, 0))).toEqual([{ x: -50, y: -20 }, { x: -50, y: 20 }])
    expect([0, 1, 2].map((index) => gateInputOffset(3, 50, index, 0).y)).toEqual([-20, 0, 20])
    expect([0, 1, 2, 3, 4].map((index) => gateInputOffset(5, 50, index, 0).y)).toEqual([-20, -10, 0, 10, 20])
    expect(gateInputOffset(2, 50, 0, 10).x).toBe(-60)
  })
})

describe('logisimCircuits', () => {
  it('reads a half adder of Logisim 2.7 that works as one', () => {
    const { circuits, top } = built(HALF_ADDER)
    expect(circuits).toHaveLength(1)
    expect(circuits[0]).toMatchObject({ id: top, name: 'main' })
    const doc = circuits[0].doc
    const types = Object.values(doc.components).map((part) => part.type).sort()
    expect(types).toEqual(['and', 'input', 'input', 'output', 'output', 'text', 'xor'])
    // The AND gate of five inputs keeps the two that are wired.
    expect(Object.values(doc.components).find((part) => part.type === 'and')!.params.inputs).toBe(2)
    for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      expect(run(doc, { A: a, B: b })).toEqual({ S: a ^ b, C: a & b })
    }
  })

  it('reads tunnels as net labels and finds the input of a NOT gate of Logisim Evolution', () => {
    const doc = built(TUNNELS).circuits[0].doc
    expect(Object.values(doc.components).filter((part) => part.type === 'net').map((part) => part.label)).toEqual(['x', 'x'])
    expect(run(doc, { A: 0 })).toEqual({ Y: 1 })
    expect(run(doc, { A: 1 })).toEqual({ Y: 0 })
  })

  it('takes a bus apart with a splitter, and puts one together', () => {
    const apart = built(SPLIT).circuits[0].doc
    expect(Object.values(apart.components).filter((part) => part.type === 'split')).toHaveLength(1)
    for (const a of [0, 1, 2, 3]) expect(readAll(apart, { A: a })).toEqual({ Y0: a & 1, Y1: a >> 1 })

    const together = built(MERGE).circuits[0].doc
    expect(Object.values(together.components).filter((part) => part.type === 'merge')).toHaveLength(1)
    for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]]) expect(readAll(together, { A: a, B: b })).toEqual({ Y: a + 2 * b })
  })

  it('spreads bits the way the file says, even out of order', () => {
    // Bit 1 goes to end 0, bits 0 and 2 to end 1.
    const uneven = SPLIT.replace('<a name="incoming" val="2"/>', '<a name="incoming" val="3"/><a name="bit0" val="1"/><a name="bit1" val="0"/><a name="bit2" val="1"/>')
      .replace('<a name="label" val="A"/><a name="width" val="2"/>', '<a name="label" val="A"/><a name="width" val="3"/>')
      .replace('<a name="label" val="Y1"/>', '<a name="label" val="Y1"/><a name="width" val="2"/>')
    const doc = built(uneven).circuits[0].doc
    for (let a = 0; a < 8; a++) {
      const bit = (n: number): number => (a >> n) & 1
      expect(readAll(doc, { A: a })).toEqual({ Y0: bit(1), Y1: bit(0) + 2 * bit(2) })
    }
  })

  it('reads a circuit used inside another, twice and turned', () => {
    const { circuits, top } = built(USES)
    expect(circuits.map((circuit) => circuit.name)).toEqual(['main', 'ha'])
    expect(top).toBe(circuits[0].id)
    const doc = circuits[0].doc
    const uses = Object.values(doc.components).filter((part) => part.type === 'circuit')
    expect(uses).toHaveLength(2)
    expect(uses.map((part) => part.rotation).sort()).toEqual([0, 1])
    for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      expect(readAll(doc, { X: x, Y: y }, libraryOf(circuits))).toEqual({ S: x ^ y, C: x & y, S2: x ^ y, C2: x & y })
    }
  })

  it('places the pins of a circuit by a look drawn by hand', () => {
    // The look puts B above A; the use wires them so.
    const drawn = USES.replace(
      '<circuit name="ha">',
      `<circuit name="ha"><a name="appearance" val="custom"/>
      <appear>
        <circ-port dir="in" pin="100,100" x="50" y="70"/>
        <circ-port dir="in" pin="100,140" x="50" y="60"/>
        <circ-port dir="out" pin="260,120" x="80" y="60"/>
        <circ-port dir="out" pin="260,200" x="80" y="70"/>
        <circ-anchor facing="east" x="80" y="60"/>
      </appear>`,
    )
    const { circuits } = built(drawn)
    // X now reaches B and Y reaches A, which a half adder does not notice.
    for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      expect(readAll(circuits[0].doc, { X: x, Y: y }, libraryOf(circuits))).toEqual({ S: x ^ y, C: x & y, S2: x ^ y, C2: x & y })
    }
  })

  it('places the pins of a circuit in the look of Logisim Evolution', () => {
    // Inputs on the left and outputs on the right, twenty apart, the box 70 wide for names of one letter.
    const evolution = HALF_ADDER.replace('<main name="main"/>', `<main name="main"/>
  <circuit name="main">
    <wire from="(200,100)" to="(230,100)"/>
    <wire from="(200,120)" to="(230,120)"/>
    <wire from="(300,100)" to="(360,100)"/>
    <wire from="(300,120)" to="(360,120)"/>
    <comp lib="0" loc="(200,100)" name="Pin"><a name="label" val="X"/></comp>
    <comp lib="0" loc="(200,120)" name="Pin"><a name="label" val="Y"/></comp>
    <comp loc="(300,100)" name="ha"/>
    <comp lib="0" loc="(360,100)" name="Pin"><a name="facing" val="west"/><a name="output" val="true"/><a name="label" val="S"/></comp>
    <comp lib="0" loc="(360,120)" name="Pin"><a name="facing" val="west"/><a name="output" val="true"/><a name="label" val="C"/></comp>
  </circuit>`).replace('<circuit name="main">\n    <a name="circuit" val="main"/>', '<circuit name="ha"><a name="appearance" val="logisim_evolution"/>')
    const { circuits } = built(evolution)
    for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      expect(readAll(circuits[0].doc, { X: x, Y: y }, libraryOf(circuits))).toEqual({ S: x ^ y, C: x & y })
    }
  })

  it('refuses what it does not read, naming it and where', () => {
    const shifter = HALF_ADDER.replace('<comp lib="6"', '<lib desc="#Arithmetic" name="3"/><comp lib="3" loc="(300,300)" name="Shifter"/><comp lib="6"')
    expect(logisimCircuits(shifter)).toEqual({ problem: expect.stringContaining('Shifter') })
    const nested = HALF_ADDER.replace('<comp lib="6"', '<comp loc="(300,300)" name="main"/><comp lib="6"')
    expect(logisimCircuits(nested)).toEqual({ problem: expect.stringContaining('inside itself') })
    const both = MERGE.replace('<comp lib="0" loc="(100,100)" name="Pin">', '<comp lib="0" loc="(300,200)" name="Pin"><a name="width" val="2"/></comp><wire from="(240,200)" to="(300,200)"/><comp lib="0" loc="(100,100)" name="Pin">')
    expect(logisimCircuits(both)).toEqual({ problem: expect.stringContaining('both sides') })
    expect(logisimCircuits('<project><circuit name="a">')).toEqual({ problem: expect.stringContaining('line 1') })
    expect(logisimCircuits('<html/>')).toEqual({ problem: expect.stringContaining('no Logisim project') })
  })
})
