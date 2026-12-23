import { useId } from 'react'
import { builtinComponents } from '../core/index.ts'
import { MAX_DELAY, takesKey, useEditor } from '../editor/index.ts'
import type { DocComponent } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { replacementsFor } from './paletteModel.ts'
import { CHOICES, FIELDS, SELECT_LABELS } from './partFields.ts'
import { partHint, partName } from './parts.ts'
import { replacePartWith } from './replacing.ts'
import { TableEditor } from './TableEditor.tsx'
import { MemoryEditor } from './MemoryEditor.tsx'
import { MachineSummary } from './MachineSummary.tsx'
import { TruthTablePanel } from './TruthTablePanel.tsx'
import { InspectorSheet } from './InspectorSheet.tsx'
import {
  ChoiceField,
  NameField,
  KeyField,
  BusValueField,
  PartValues,
  ConeCheck,
  ConnectButton,
} from './inspectorFields.tsx'
import { Stepper } from './Stepper.tsx'

/** The parts whose name becomes a pin when the circuit is used as a part. */
const NAMED: readonly string[] = ['input', 'output']

/** The type of a part, to make it another of its family in place. */
function TypeField({ id, type }: { id: string; type: string }) {
  const settings = useEditor((state) => state.settings)
  const field = useId()
  const others = replacementsFor(type, settings)
  if (others.length === 0) return null
  return (
    <div className="field">
      <label htmlFor={field}>{t('Type')}</label>
      <select id={field} value={type} onChange={(event) => replacePartWith(id, event.target.value)}>
        {[type, ...others].map((each) => (
          <option key={each} value={each}>
            {partName(each)}
          </option>
        ))}
      </select>
    </div>
  )
}

/** A built-in part: its name, its numbers and choices, its delay and its contents. */
export function PartInspector({ component, active }: { component: DocComponent; active: string }) {
  const settings = useEditor((state) => state.settings)
  const def = builtinComponents.get(component.type)
  const specs = def.params
  // A state machine's numbers all come from its machine, drawn in its own editor.
  const fields = component.machine ? [] : FIELDS.filter((field) => field.param in specs)
  const named = NAMED.includes(component.type)
  const keyed = takesKey(component.type)
  // Only a part that turns inputs into outputs has a delay worth setting.
  const ports = def.ports(component.params)
  const timed =
    ports.some((port) => port.direction === 'in') && ports.some((port) => port.direction === 'out')
  const { setParams, setDelay } = useEditor.getState()

  return (
    <InspectorSheet
      label={t('{name} settings', { name: partName(component.type) })}
      title={partName(component.type)}
      action={<ConnectButton id={component.id} />}
    >
      <p className="note part-hint">{partHint(component.type, settings.radix)}</p>
      <NameField
        // A new field for another part, and after undo changed the name.
        key={`${active}:${component.id}:${component.label ?? ''}`}
        id={component.id}
        type={component.type}
        label={component.label ?? ''}
      />
      {named && <p className="note">{t('Shown on the pin when this circuit is used as a part.')}</p>}
      <TypeField key={`${active}:${component.id}:type`} id={component.id} type={component.type} />
      {keyed && (
        <KeyField key={`${active}:${component.id}`} id={component.id} code={component.key} />
      )}
      {component.type === 'input' && component.params.width > 1 && (
        <BusValueField
          key={`${active}:${component.id}:value`}
          id={component.id}
          width={component.params.width}
        />
      )}
      {component.type === 'clock' && (
        <label className="check" title={t('A stopped clock gives 0 and lets the circuit settle')}>
          <input
            type="checkbox"
            checked={component.params.on !== 0}
            onChange={(event) => setParams(component.id, { on: event.target.checked ? 1 : 0 })}
          />
          {t('Running')}
        </label>
      )}
      {fields.map((field) => {
        const [min, max] = field.range(settings.radix, specs[field.param])
        return (
          <Stepper
            // A fresh field for another part, so nothing typed carries over.
            key={`${active}:${component.id}:${field.param}`}
            label={t((field.param === 'select' && SELECT_LABELS[component.type]) || field.label)}
            value={component.params[field.param]}
            min={min}
            max={max}
            shown={field.typed === false ? field.show(component.params[field.param], settings) : undefined}
            onSet={(next) => setParams(component.id, { [field.param]: next })}
          />
        )
      })}
      {CHOICES.filter((choice) => choice.param in specs).map((choice) => (
        <ChoiceField
          key={`${active}:${component.id}:${choice.param}`}
          label={choice.label}
          options={choice.options}
          value={component.params[choice.param]}
          onSet={(next) => setParams(component.id, { [choice.param]: next })}
        />
      ))}
      {timed && (
        <Stepper
          key={`${active}:${component.id}:delay`}
          label={t('Delay')}
          title={t('How many ticks the part takes to answer')}
          value={component.delay}
          min={1}
          max={MAX_DELAY}
          onSet={(next) => setDelay(component.id, next)}
        />
      )}
      {component.type === 'table' && <TableEditor component={component} />}
      {(component.type === 'rom' || component.type === 'ram') && <MemoryEditor component={component} />}
      {component.machine && <MachineSummary id={component.id} machine={component.machine} />}
      <PartValues id={component.id} />
      {/* The words of a memory already are its table. */}
      {component.type !== 'rom' && component.type !== 'ram' && <TruthTablePanel part={component} />}
      <ConeCheck />
    </InspectorSheet>
  )
}
