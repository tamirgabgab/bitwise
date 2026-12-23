import { useEffect, useLayoutEffect } from 'react'
import { canvasHooks } from '../editor/index.ts'
import { CanvasView } from './CanvasView.tsx'
import { listenForChromeKeys, useChrome } from './chrome.ts'
import { CircuitTabs } from './CircuitTabs.tsx'
import { CommandPalette } from './CommandPalette.tsx'
import { DialogHost } from './DialogHost.tsx'
import { Inspector } from './Inspector.tsx'
import { Palette } from './Palette.tsx'
import { SettingsPanel } from './SettingsPanel.tsx'
import { ProblemsPanel } from './ProblemsPanel.tsx'
import { LazyOverlays } from './LazyOverlays.tsx'
import { listenForPresentation } from './presentation.ts'
import { useOpenName } from './persistence.ts'
import { StatusBar } from './StatusBar.tsx'
import { StepsPanel } from './StepsPanel.tsx'
import { TimingPanel } from './TimingPanel.tsx'
import { ToastHost } from './ToastHost.tsx'
import { Toolbar } from './Toolbar.tsx'
import { Tour } from './Tour.tsx'
import { applyUiSize } from './uiSize.ts'
import { hasNews } from './whatsNew.ts'
import './App.css'

const closeSettings = (): void => useChrome.getState().setSettingsOpen(false)

/** Whether this page has already greeted the user with the tour or the home screen. */
let greeted = false

export function App() {
  const settingsOpen = useChrome((state) => state.settingsOpen)
  const presenting = useChrome((state) => state.presenting)
  const uiSize = useChrome((state) => state.uiSize)

  // Before the first paint, so the chrome never shows at the wrong size.
  useLayoutEffect(() => applyUiSize(uiSize), [uiSize])
  // The tab says which project it holds, so several open tabs can be told apart.
  const projectName = useOpenName()
  useEffect(() => {
    document.title = projectName ? `${projectName} · Bitwise` : 'Bitwise'
  }, [projectName])

  useEffect(() => listenForChromeKeys(), [])
  useEffect(() => listenForPresentation(), [])
  useEffect(() => {
    canvasHooks.editMachine = (part) => useChrome.getState().openMachine(part)
    return () => {
      canvasHooks.editMachine = null
    }
  }, [])
  useEffect(() => {
    // A first visit starts with the tour; every later one at the home
    // screen, or once after a new release at what it brought. Neither when something else is open already, nor when the
    // app is drawn again in another language.
    if (greeted) return
    greeted = true
    const { tourDone, seenRelease, overlay, startTour, openHome, openNews } = useChrome.getState()
    if (overlay !== null || document.querySelector('dialog[open]')) return
    if (!tourDone) startTour()
    else if (hasNews(seenRelease)) openNews()
    else openHome()
  }, [])

  return (
    <div className={presenting ? 'app presenting' : 'app'}>
      <Toolbar />
      <CircuitTabs />
      <div className="workspace">
        <Palette />
        <CanvasView />
        <Inspector />
        {settingsOpen && <SettingsPanel onClose={closeSettings} />}
      </div>
      <StepsPanel />
      <ProblemsPanel />
      <TimingPanel />
      <StatusBar />
      <ToastHost />
      <CommandPalette />
      <LazyOverlays />
      <Tour />
      <DialogHost />
    </div>
  )
}
