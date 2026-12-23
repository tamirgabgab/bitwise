import { useEffect } from 'react'
import { SUB_TYPE, FRAME_TYPE, NET_TYPE, TEXT_TYPE, useEditor } from '../editor/index.ts'
import { useSheet } from './sheet.ts'
import { WirePanel } from './WireInspector.tsx'
import { ArrangePanel } from './ArrangePanel.tsx'
import { FrameInspector, NetLabelInspector, TextInspector } from './NoteInspector.tsx'
import { SubInspector } from './SubInspector.tsx'
import { PartInspector } from './PartInspector.tsx'

/**
 * The settings of the one selected thing: a gate's number of inputs and its
 * delay, the value a constant gives, the name and the key of a switch, the
 * breakpoint of a wire. Hidden when there is nothing to set.
 */
export function Inspector() {
  const selected = useEditor((state) => {
    if (state.selection.size !== 1) return null
    const [id] = state.selection
    return id
  })
  const several = useEditor((state) => state.selection.size > 1)
  const nothing = useEditor((state) => state.selection.size === 0)
  // With nothing selected the sheet goes away; the next selection brings it up low again.
  useEffect(() => {
    if (nothing) useSheet.getState().setOpen(false)
  }, [nothing])
  const doc = useEditor((state) => state.doc)
  const active = useEditor((state) => state.active)
  if (several) return <ArrangePanel />
  if (selected === null) return null

  const wire = doc.wires[selected]
  if (wire) return <WirePanel key={selected} terminal={wire.from} wire={selected} />
  if (doc.junctions[selected]) {
    return <WirePanel key={selected} terminal={{ kind: 'junction', junction: selected }} />
  }
  const component = doc.components[selected]
  if (!component) return null

  switch (component.type) {
    case TEXT_TYPE:
      return <TextInspector component={component} active={active} />
    case FRAME_TYPE:
      return <FrameInspector component={component} active={active} />
    case NET_TYPE:
      return <NetLabelInspector component={component} active={active} />
    case SUB_TYPE:
      return <SubInspector component={component} />
    default:
      return <PartInspector component={component} active={active} />
  }
}
