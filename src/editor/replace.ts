import { builtinComponents, resolveParams } from '../core/index.ts'
import { deleteItems, takesKey } from './document.ts'
import type { CircuitDoc, DocComponent } from './document.ts'
import { MACHINE_TYPE, compileMachine, defaultMachine } from './machine.ts'
import { placementParams } from './placement.ts'
import { FRAME_TYPE, NET_TYPE, SUB_TYPE, TEXT_TYPE, symbolOf } from './symbols.ts'

/*
 * Making a part another type in place, as "Replace with" does: an AND
 * becomes an OR, a D flip-flop a JK, without taking it out and wiring it
 * again. Which types are offered is the palette's business; this only
 * makes the change.
 */

/** Types that are not parts with pins of their own, so nothing turns into them or out of them. */
const NOT_REPLACEABLE: ReadonlySet<string> = new Set([SUB_TYPE, TEXT_TYPE, FRAME_TYPE, NET_TYPE])

/** Whether a part of type `type` can be made another type, or another made into it. */
export function replaceable(type: string): boolean {
  return !NOT_REPLACEABLE.has(type) && builtinComponents.has(type)
}

/** What a replacement did: the new drawing, and how many wires had no pin to stay on. */
export interface Replaced {
  readonly doc: CircuitDoc
  readonly dropped: number
}

/**
 * Part `id` made type `type`. Its place, turn, mirror, name and delay stay;
 * each parameter the new type also has keeps its value when the new type
 * allows it, the rest start as a part of that type starts. A wire stays
 * where the new type has a pin of the same name, and goes where it has
 * none. Undefined when nothing would change or the change cannot be made.
 */
export function replacePart(doc: CircuitDoc, id: string, type: string, radix: number): Replaced | undefined {
  const part = Object.hasOwn(doc.components, id) ? doc.components[id] : undefined
  if (!part || part.type === type || !replaceable(part.type) || !replaceable(type)) return undefined
  const def = builtinComponents.get(type)
  const machine = type === MACHINE_TYPE ? defaultMachine() : undefined
  let params: Readonly<Record<string, number>>
  if (machine) {
    params = resolveParams(def, compileMachine(machine))
  } else {
    const carried: Record<string, number> = { ...placementParams(type, radix) }
    for (const [name, spec] of Object.entries(def.params)) {
      const value = part.params[name]
      if (Object.hasOwn(part.params, name) && Number.isInteger(value) && value >= spec.min && value <= spec.max) {
        carried[name] = value
      }
    }
    params = resolveParams(def, carried)
  }

  const { machine: _machine, program, key, ...kept } = part
  const memory = type === 'rom' || type === 'ram'
  const next: DocComponent = {
    ...kept,
    type,
    params,
    ...(machine ? { machine } : {}),
    ...(program && memory ? { program } : {}),
    ...(key && takesKey(type) ? { key } : {}),
  }
  const pins = new Set(symbolOf(next).pins.map((pin) => pin.name))
  const lost = Object.values(doc.wires)
    .filter((wire) =>
      [wire.from, wire.to].some((end) => end.kind === 'pin' && end.component === id && !pins.has(end.port)),
    )
    .map((wire) => wire.id)
  const replaced: CircuitDoc = { ...doc, components: { ...doc.components, [id]: next } }
  return { doc: deleteItems(replaced, lost), dropped: lost.length }
}
