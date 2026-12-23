import { describeEdit, useEditor } from '../editor/index.ts'
import type { DocComponent, StepTaken } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { partName } from './parts.ts'
import { dismissToast, toast } from './toasts.ts'

const nameOf = (part: DocComponent): string => part.sub?.name ?? partName(part.type)

/** What an undo or a redo did, in words: "Undid: Connect wire". */
export function stepNote(step: StepTaken): string {
  // An undo takes back the edit that led from its new drawing to the old one.
  if (step.kind === 'undo') return t('Undid: {step}', { step: describeEdit(step.to, step.from, nameOf) })
  return t('Redid: {step}', { step: describeEdit(step.from, step.to, nameOf) })
}

let shown: number | undefined

/**
 * Says what each undo and redo took back or did again, in a short message,
 * and why a locked part did not move. One replaces the last, so holding the
 * keys down leaves one message, not a pile.
 */
export function watchSteps(): () => void {
  return useEditor.subscribe((state, previous) => {
    let note: string | undefined
    if (state.lastStep && state.lastStep !== previous.lastStep) note = stepNote(state.lastStep)
    // A drag, an arrow key or a turn that met a locked part: say why it stayed.
    else if (state.lockedTried > previous.lockedTried) note = t('A locked part stays in place. Unlock it from its menu.')
    if (note === undefined) return
    if (shown !== undefined) dismissToast(shown)
    shown = toast(note)
  })
}
