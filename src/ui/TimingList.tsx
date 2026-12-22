import { useEffect, useRef } from 'react'
import { busTextOf, currentScope, listLines, useEditor, useSim, valueText } from '../editor/index.ts'
import type { ScopeValue } from '../editor/index.ts'
import { t } from '../i18n/index.ts'

/**
 * The timing diagram as a logic analyzer lists it: a line for every tick at
 * which a row changed, the latest at the bottom, and in bold the values
 * that changed on that line.
 */
export function TimingList({ end }: { end: number | null }) {
  useSim((state) => state.revision)
  const settings = useEditor((state) => state.settings)
  const bodyRef = useRef<HTMLDivElement>(null)
  const scene = currentScope()
  const to = end ?? scene.time
  const lines = listLines(scene.signals, scene.recorder, 0, to)

  // While it follows the run, the newest line stays in sight.
  useEffect(() => {
    const body = bodyRef.current
    if (body && end === null) body.scrollTop = body.scrollHeight
  })

  const text = (value: ScopeValue | undefined, index: number): string => {
    if (value === undefined) return ''
    if (typeof value === 'string') return busTextOf(value, scene.radix, scene.signals[index].format)
    return valueText(value, settings)
  }

  if (lines.length === 0) return <p className="timing-empty">{t('Nothing has changed yet.')}</p>
  return (
    <div ref={bodyRef} className="timing-list">
      <table>
        <thead>
          <tr>
            <th scope="col">{t('Tick')}</th>
            {scene.signals.map((signal) => (
              <th key={signal.key} scope="col">
                {signal.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.tick}>
              <th scope="row">{line.tick}</th>
              {line.values.map((value, index) => (
                <td key={scene.signals[index].key} className={line.changed[index] ? 'changed' : undefined}>
                  {text(value, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
