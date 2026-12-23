import { useEditor } from '../editor/index.ts'
import type { DocComponent } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { useChrome } from './chrome.ts'
import { inputCount, outputCount } from './parts.ts'
import { TruthTablePanel } from './TruthTablePanel.tsx'
import { InspectorSheet } from './InspectorSheet.tsx'
import { ConeCheck, ConnectButton } from './inspectorFields.tsx'
import { ChipLookPanel } from './ChipLookPanel.tsx'

/** A use of a named circuit: open it, look inside, and the look of its symbol. */
export function SubInspector({ component }: { component: DocComponent }) {
  const sub = component.sub
  if (!sub) return null
  return (
    <InspectorSheet
      label={t('{name} circuit', { name: sub.name })}
      title={sub.name}
      action={<ConnectButton id={component.id} />}
    >
      <p className="note">
        {t('{inputs}, {outputs}', { inputs: inputCount(sub.inputs.length), outputs: outputCount(sub.outputs.length) })}
      </p>
      <button
        type="button"
        className="button"
        title={t('Open this circuit. Double-clicking the part does the same')}
        onClick={() => useEditor.getState().selectCircuit(sub.circuit)}
      >
        {t('Open circuit')}
      </button>
      <button
        type="button"
        className="button"
        title={t('See the inside of this use of the circuit with the values it carries now')}
        onClick={() => useChrome.getState().openInside([component.id])}
      >
        {t('Look inside')}
      </button>
      <ChipLookPanel sub={sub} />
      <TruthTablePanel part={component} />
      <ConeCheck />
    </InspectorSheet>
  )
}
