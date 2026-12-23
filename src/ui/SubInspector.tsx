import { useEditor, usersOf } from '../editor/index.ts'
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
        onClick={() => useEditor.getState().enterCircuit(component.id)}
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
      <UsedIn circuit={sub.circuit} />
      <ChipLookPanel sub={sub} />
      <TruthTablePanel part={component} />
      <ConeCheck />
    </InspectorSheet>
  )
}

/**
 * Every circuit of the project that uses this one, each a button that opens
 * it with those uses selected, so a change to the circuit can be checked
 * where it is used.
 */
function UsedIn({ circuit }: { circuit: string }) {
  const circuits = useEditor((state) => state.circuits)
  const order = useEditor((state) => state.order)
  const users = usersOf(circuits, circuit).sort((a, b) => order.indexOf(a) - order.indexOf(b))
  const open = (user: string): void => {
    const editor = useEditor.getState()
    editor.selectCircuit(user)
    const uses = Object.values(useEditor.getState().doc.components)
      .filter((part) => part.sub?.circuit === circuit)
      .map((part) => part.id)
    useEditor.getState().setSelection(uses)
  }
  return (
    <section className="used-in" aria-label={t('Used in')}>
      <h3>{t('Used in')}</h3>
      <ul className="used-in-list">
        {users.map((user) => {
          const count = Object.values(circuits[user].doc.components).filter(
            (part) => part.sub?.circuit === circuit,
          ).length
          return (
            <li key={user}>
              <button
                type="button"
                className="used-in-link"
                title={t('Open {name} with these uses selected', { name: circuits[user].name })}
                onClick={() => open(user)}
              >
                <span className="used-in-name">{circuits[user].name}</span>
                <span className="used-in-count">{count === 1 ? t('once') : t('{count} times', { count })}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
