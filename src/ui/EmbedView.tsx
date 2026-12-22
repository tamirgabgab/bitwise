import { useEffect } from 'react'
import { canvasRuntime, restartSimulation, useSim } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { CanvasView } from './CanvasView.tsx'
import { useEmbed, wholeAppLink } from './embed.ts'
import { PauseIcon, PlayIcon, RestartIcon } from './icons.tsx'
import './App.css'

/**
 * The page another site embeds: the circuit alone, which can be run and
 * whose switches can be worked, a restart, and a link to the whole app.
 */
export function EmbedView() {
  const { name, error, ready } = useEmbed()
  const running = useSim((state) => state.running)

  // The whole circuit in sight once it is on the canvas.
  useEffect(() => {
    if (!ready) return
    const frame = requestAnimationFrame(() => canvasRuntime.current?.zoomToSelection())
    return () => cancelAnimationFrame(frame)
  }, [ready])

  return (
    <div className="app embed">
      <header className="embed-bar">
        <span className="embed-name">{name || t('Shared project')}</span>
        <button
          type="button"
          className={running ? 'run run-on' : 'run'}
          title={running ? t('Pause the simulation') : t('Run the simulation')}
          disabled={!ready}
          onClick={() => useSim.getState().setRunning(!running)}
        >
          {running ? <PauseIcon /> : <PlayIcon />}
          {running ? t('Pause') : t('Run')}
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('Restart the circuit from time 0')}
          title={t('Restart the circuit from time 0')}
          disabled={!ready}
          onClick={restartSimulation}
        >
          <RestartIcon />
        </button>
        <a className="embed-open" href={wholeAppLink()} target="_blank" rel="noopener">
          {t('Open in Bitwise')}
        </a>
      </header>
      {error !== null ? (
        <p className="embed-error" role="alert">
          {t('The shared link could not be opened')}: {error}
        </p>
      ) : (
        <div className="workspace">{ready && <CanvasView />}</div>
      )}
    </div>
  )
}
