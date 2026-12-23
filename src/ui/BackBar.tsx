import { useEditor, useTapConnect } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { PreviousIcon } from './icons.tsx'

/**
 * After a named circuit is opened from one of its uses (a double-click, or
 * Open circuit in the inspector), a button over the canvas goes back to the
 * circuit it was opened from, with its view as it was and that use selected.
 */
export function BackBar() {
  const back = useEditor((state) => {
    const last = state.trail.at(-1)
    if (!last || last.to !== state.active) return undefined
    return state.circuits[last.from]?.name
  })
  // The bar of a connection made by taps takes the top of the canvas.
  const tapping = useTapConnect((state) => state.armed !== null || state.choices !== null)
  if (back === undefined || tapping) return null
  return (
    <div className="back-bar">
      <button
        type="button"
        className="button back-button"
        title={t('Back to the circuit this one was opened from')}
        onClick={() => useEditor.getState().goBack()}
      >
        <PreviousIcon />
        {t('Back to {name}', { name: back })}
      </button>
    </div>
  )
}
