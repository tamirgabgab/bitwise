import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WireEnd } from '../editor/document.ts'
import { pokeInput, setSwitch, stepSimulation } from '../editor/session.ts'
import { resetEditor, useEditor } from '../editor/store.ts'
import { useChrome } from './chrome.ts'
import { CHIME_GAP, watchSounds } from './sounds.ts'
import type { Cue } from './sounds.ts'

const editor = () => useEditor.getState()
const at = (component: string, port: string): WireEnd => ({
  kind: 'terminal',
  terminal: { kind: 'pin', component, port },
})

/** Switch c1 into NOT c2 into lamp c4: the lamp is lit while the switch is 0. */
function inverter(): void {
  editor().addComponent('input', { x: 0, y: 0 })
  editor().addComponent('not', { x: 10, y: 0 })
  editor().connect(at('c1', 'out'), at('c2', 'in'))
  editor().addComponent('output', { x: 20, y: 0 })
  editor().connect(at('c2', 'out'), at('c4', 'in'))
}

const settle = (): void => {
  for (let i = 0; i < 20; i++) stepSimulation()
}

let heard: Cue[] = []
let clock = 0
let stop = (): void => undefined

beforeEach(() => {
  resetEditor()
  useChrome.getState().setSounds(false)
  heard = []
  clock = 1000
  stop = watchSounds(
    (cue) => heard.push(cue),
    () => clock,
  )
})

afterEach(() => stop())

describe('soft sounds', () => {
  it('stays quiet until the sounds are turned on', () => {
    inverter()
    pokeInput('c1', 1)
    settle()
    expect(heard).toEqual([])
  })

  it('clicks when a switch is worked by hand', () => {
    inverter()
    useChrome.getState().setSounds(true)
    pokeInput('c1', 1)
    expect(heard).toEqual(['switch'])
  })

  it('chimes when a lamp lights, but not for one already lit when the sounds came on', () => {
    inverter()
    settle()
    useChrome.getState().setSounds(true)
    settle()
    expect(heard).toEqual([])
    setSwitch('c1', 1)
    settle()
    clock += CHIME_GAP
    setSwitch('c1', 0)
    settle()
    expect(heard).toEqual(['switch', 'switch', 'lamp'])
  })

  it('rings at most once in a short while', () => {
    inverter()
    setSwitch('c1', 1)
    settle()
    useChrome.getState().setSounds(true)
    setSwitch('c1', 0)
    settle()
    setSwitch('c1', 1)
    settle()
    setSwitch('c1', 0)
    settle()
    expect(heard.filter((cue) => cue === 'lamp')).toEqual(['lamp'])
  })

  it('rings nothing for the lamps of a circuit that opens', () => {
    const first = editor().active
    const second = editor().addCircuit()
    inverter()
    settle()
    useChrome.getState().setSounds(true)
    editor().selectCircuit(first)
    settle()
    editor().selectCircuit(second)
    settle()
    expect(heard).toEqual([])
  })
})
