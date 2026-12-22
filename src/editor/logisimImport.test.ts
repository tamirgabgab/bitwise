import { describe, expect, it } from 'vitest'
import { terminalKey } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { gateInputOffset, logisimCircuits } from './logisimImport.ts'
import type { LogisimBuilt } from './logisimImport.ts'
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

  it('refuses what it does not read, naming it and where', () => {
    const splitter = HALF_ADDER.replace('<comp lib="6"', '<comp lib="0" loc="(300,300)" name="Splitter"/><comp lib="6"')
    expect(logisimCircuits(splitter)).toEqual({ problem: expect.stringContaining('Splitter') })
    const nested = HALF_ADDER.replace('<comp lib="6"', '<comp loc="(300,300)" name="main"/><comp lib="6"')
    expect(logisimCircuits(nested)).toEqual({ problem: expect.stringContaining('one circuit inside another') })
    expect(logisimCircuits('<project><circuit name="a">')).toEqual({ problem: expect.stringContaining('line 1') })
    expect(logisimCircuits('<html/>')).toEqual({ problem: expect.stringContaining('no Logisim project') })
  })
})
