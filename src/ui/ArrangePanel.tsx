import { extractable, useEditor } from '../editor/index.ts'
import type { AlignEdge } from '../editor/index.ts'
import {
  AlignBottomIcon,
  AlignCenterXIcon,
  AlignCenterYIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignTopIcon,
  SpreadXIcon,
  SpreadYIcon,
} from './icons.tsx'
import { msg, t } from '../i18n/index.ts'
import { InspectorSheet } from './InspectorSheet.tsx'
import { ConeCheck } from './inspectorFields.tsx'
import { SelectionFields } from './SelectionFields.tsx'

const ALIGNMENTS: readonly {
  readonly edge: AlignEdge
  /** In English; shown through `t`. */
  readonly label: string
  readonly icon: () => React.JSX.Element
}[] = [
  { edge: 'left', label: msg('Line up the left edges'), icon: AlignLeftIcon },
  { edge: 'centerX', label: msg('Line up the middles, left to right'), icon: AlignCenterXIcon },
  { edge: 'right', label: msg('Line up the right edges'), icon: AlignRightIcon },
  { edge: 'top', label: msg('Line up the top edges'), icon: AlignTopIcon },
  { edge: 'centerY', label: msg('Line up the middles, top to bottom'), icon: AlignCenterYIcon },
  { edge: 'bottom', label: msg('Line up the bottom edges'), icon: AlignBottomIcon },
]

/** What can be done with several selected parts at once. */
export function ArrangePanel() {
  const doc = useEditor((state) => state.doc)
  const selection = useEditor((state) => state.selection)
  let parts = 0
  for (const id of selection) {
    if (id in doc.components) parts++
  }
  const movable = extractable(doc, selection).length
  if (parts === 0) return null
  const { alignSelection, distributeSelection, selectionToCircuit, frameSelection } = useEditor.getState()

  return (
    <InspectorSheet label={t('Selected parts')} title={parts === 1 ? t('1 part') : t('{count} parts', { count: parts })}>
      <SelectionFields />
      <div className="arrange" role="group" aria-label={t('Line up')}>
        {ALIGNMENTS.map(({ edge, label, icon: AlignIcon }) => (
          <button
            key={edge}
            type="button"
            className="tool"
            aria-label={t(label)}
            title={t(label)}
            disabled={parts < 2}
            onClick={() => alignSelection(edge)}
          >
            <AlignIcon />
          </button>
        ))}
      </div>
      <div className="arrange" role="group" aria-label={t('Space evenly')}>
        <button
          type="button"
          className="tool"
          aria-label={t('Space evenly, left to right')}
          title={t('Space evenly, left to right. Needs three parts')}
          disabled={parts < 3}
          onClick={() => distributeSelection('x')}
        >
          <SpreadXIcon />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('Space evenly, top to bottom')}
          title={t('Space evenly, top to bottom. Needs three parts')}
          disabled={parts < 3}
          onClick={() => distributeSelection('y')}
        >
          <SpreadYIcon />
        </button>
      </div>
      <button
        type="button"
        className="button"
        title={t(
          'Move these parts into a circuit of their own and put one part in their place (Ctrl+G). Switches and outputs stay here',
        )}
        disabled={movable === 0}
        onClick={() => selectionToCircuit()}
      >
        {t('Make a circuit')}
      </button>
      <button
        type="button"
        className="button"
        title={t('Draw a titled frame around these parts. What lies inside moves with it')}
        onClick={frameSelection}
      >
        {t('Add a frame')}
      </button>
      <ConeCheck />
    </InspectorSheet>
  )
}
