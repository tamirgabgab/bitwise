import { SUB_TYPE } from './document.ts'
import type { CircuitDoc } from './document.ts'
import { readLiveValues } from './liveValues.ts'
import { valuesInside } from './session.ts'
import { useEditor } from './store.ts'
import { circuitSvg } from './svgExport.ts'
import { readCanvasTheme } from './theme.ts'
import { makeValueStyle } from './valueStyle.ts'

/*
 * Looking into one use of a named circuit: the circuit's drawing with the
 * values that use of it carries in the running circuit, not those of the
 * circuit's own tab.
 */

/** A use of a named circuit one level further in. */
export interface InnerUse {
  readonly id: string
  readonly name: string
}

/** What a look inside shows. */
export interface InsideLook {
  /** The name of each circuit along the path, outermost first. */
  readonly names: readonly string[]
  readonly svg: string
  /** The named circuits used inside, to look into next. */
  readonly inner: readonly InnerUse[]
}

/** The drawing the path leads to from the open circuit, and the names on the way. */
function follow(path: readonly string[]): { doc: CircuitDoc; names: string[] } | null {
  const { doc: top, circuits } = useEditor.getState()
  let doc = top
  const names: string[] = []
  for (const id of path) {
    const part = doc.components[id]
    const circuit = part?.type === SUB_TYPE ? part.sub?.circuit : undefined
    if (circuit === undefined || !Object.hasOwn(circuits, circuit)) return null
    names.push(circuits[circuit].name)
    doc = circuits[circuit].doc
  }
  return { doc, names }
}

/** A picture of the inside of the use at `path`, with its live values; null when the path no longer leads anywhere. */
export function lookInside(path: readonly string[]): InsideLook | null {
  const found = follow(path)
  if (!found || path.length === 0) return null
  const { settings, gateStyle } = useEditor.getState()
  const theme = readCanvasTheme(document.documentElement)
  const svg = circuitSvg(found.doc, theme, makeValueStyle(settings, theme), readLiveValues(found.doc, valuesInside(path)), gateStyle)
  const inner = Object.values(found.doc.components)
    .filter((part) => part.type === SUB_TYPE && part.sub)
    .map((part) => ({ id: part.id, name: part.label ?? part.sub!.name }))
  return { names: found.names, svg, inner }
}
