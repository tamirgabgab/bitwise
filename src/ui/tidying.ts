import { useEditor } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { toast } from './toasts.ts'

/** Cleans up the open circuit in one edit (`tidy.ts`), and says what it took away. */
export function tidyUp(): void {
  const { wires, junctions } = useEditor.getState().tidyCircuit()
  if (wires + junctions === 0) {
    toast(t('The circuit is clean already: nothing to take away.'))
    return
  }
  const gone = [
    ...(wires > 0 ? [wires === 1 ? t('1 wire') : t('{count} wires', { count: wires })] : []),
    ...(junctions > 0 ? [junctions === 1 ? t('1 junction') : t('{count} junctions', { count: junctions })] : []),
  ]
  toast(
    gone.length === 2
      ? t('Cleaned up the circuit. Taken away: {first} and {second}.', { first: gone[0], second: gone[1] })
      : t('Cleaned up the circuit. Taken away: {items}.', { items: gone[0] }),
  )
}
