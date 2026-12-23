import { useEditor } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { partName } from './parts.ts'
import { toast } from './toasts.ts'

/** Makes a part another type in place, and says so when some of its wires had to go. */
export function replacePartWith(id: string, type: string): void {
  const dropped = useEditor.getState().replacePart(id, type)
  if (dropped === undefined || dropped === 0) return
  const part = partName(type)
  toast(
    dropped === 1
      ? t('One wire had no pin on {part} to stay on and was taken away.', { part })
      : t('{count} wires had no pin on {part} to stay on and were taken away.', { count: dropped, part }),
  )
}
