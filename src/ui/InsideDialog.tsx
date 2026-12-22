import { useEffect, useState } from 'react'
import { lookInside, useEditor, useSim } from '../editor/index.ts'
import type { InsideLook } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { CloseIcon } from './icons.tsx'
import { useModal } from './useModal.ts'

/** How often the picture is drawn again while the circuit runs, at most, in milliseconds. */
const REDRAW = 120

/**
 * The inside of one use of a named circuit, with the values that use
 * carries as the circuit runs. The named circuits inside can be looked
 * into in turn, and the path leads back out.
 */
export function InsideDialog() {
  const open = useChrome((state) => state.overlay === 'inside')
  const path = useChrome((state) => state.insidePath)
  const close = useChrome.getState().closeOverlay
  const modal = useModal(open, close)
  const [look, setLook] = useState<{ view: InsideLook; url: string } | null>(null)

  useEffect(() => {
    if (!open) return
    let last = 0
    let timer = 0
    let url = ''
    const draw = (): void => {
      timer = 0
      last = performance.now()
      const view = lookInside(path)
      if (url) URL.revokeObjectURL(url)
      url = view ? URL.createObjectURL(new Blob([view.svg], { type: 'image/svg+xml' })) : ''
      setLook(view ? { view, url } : null)
    }
    const request = (): void => {
      if (timer !== 0) return
      timer = window.setTimeout(draw, Math.max(0, REDRAW - (performance.now() - last)))
    }
    draw()
    const stops = [
      useSim.subscribe((state, previous) => {
        if (state.revision !== previous.revision) request()
      }),
      useEditor.subscribe((state, previous) => {
        if (state.circuits !== previous.circuits || state.doc !== previous.doc) request()
      }),
    ]
    return () => {
      for (const stop of stops) stop()
      clearTimeout(timer)
      if (url) URL.revokeObjectURL(url)
    }
  }, [open, path])

  const go = (next: readonly string[]): void => useChrome.getState().openInside(next)
  const names = look?.view.names ?? []

  return (
    <dialog {...modal} className="dialog inside" aria-labelledby="inside-title">
      {open && (
        <div>
          <header className="overlay-head">
            <h2 id="inside-title">{t('Inside {name}', { name: names.at(-1) ?? '' })}</h2>
            <button type="button" className="tool" aria-label={t('Close the view inside')} title={t('Close (Esc)')} onClick={close}>
              <CloseIcon />
            </button>
          </header>
          <div className="inside-body">
            {names.length > 1 && (
              <nav className="inside-path" aria-label={t('Path')}>
                {names.slice(0, -1).map((name, index) => (
                  <button key={index} type="button" className="empty-link" onClick={() => go(path.slice(0, index + 1))}>
                    {name}
                  </button>
                ))}
                <span>{names.at(-1)}</span>
              </nav>
            )}
            <p className="note">
              {t('The values of this use of the circuit as it runs. Its own tab shows the circuit alone.')}
            </p>
            {look ? (
              <img className="inside-picture" src={look.url} alt={t('The inside of {name}', { name: names.at(-1) ?? '' })} />
            ) : (
              <p className="note">{t('This use of the circuit is gone.')}</p>
            )}
            {look && look.view.inner.length > 0 && (
              <div className="inside-inner">
                {look.view.inner.map((use) => (
                  <button key={use.id} type="button" className="button" onClick={() => go([...path, use.id])}>
                    {t('Look inside {name}', { name: use.name })}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}
