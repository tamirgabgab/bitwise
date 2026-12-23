import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n/index.ts'
import { CloseIcon } from './icons.tsx'
import { dismissToast, useToasts } from './toasts.ts'
import { useOpenModals } from './useModal.ts'

/**
 * The short messages on show, stacked above the status bar. While a modal
 * window is open they are drawn inside it, the only place a click reaches,
 * so they show over it and their buttons work.
 */
export function ToastHost() {
  const toasts = useToasts((state) => state.toasts)
  const top = useOpenModals((state) => state.stack.at(-1) ?? null)
  const [layer, setLayer] = useState<HTMLElement | null>(null)

  useLayoutEffect(() => {
    if (!top) {
      setLayer(null)
      return
    }
    const box = document.createElement('div')
    box.className = 'toast-layer'
    top.append(box)
    setLayer(box)
    return () => box.remove()
  }, [top])

  const list = (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className="toast">
          <span>{item.message}</span>
          {item.offer && (
            <button
              type="button"
              className="button toast-action"
              onClick={() => {
                dismissToast(item.id)
                item.offer?.run()
              }}
            >
              {item.offer.action}
            </button>
          )}
          <button
            type="button"
            className="tool"
            aria-label={t('Dismiss this message')}
            title={t('Dismiss this message')}
            onClick={() => dismissToast(item.id)}
          >
            <CloseIcon />
          </button>
        </div>
      ))}
    </div>
  )
  return layer ? createPortal(list, layer) : list
}
