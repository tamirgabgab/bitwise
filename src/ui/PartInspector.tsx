import { builtinComponents } from '../core/index.ts'
import { MAX_DELAY, takesKey, useEditor, valueText } from '../editor/index.ts'
import type { DocComponent, ProjectSettings } from '../editor/index.ts'
import { msg, t } from '../i18n/index.ts'
import { partHint, partName } from './parts.ts'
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

interface Field {
  /** The parameter this field changes. */
  readonly param: string
  /** In English; shown through `t`. */
  readonly label: string
  /** The lowest and highest value at the current radix. */
  range(radix: number, limits: { min: number; max: number }): [number, number]
  /** How the current value is written. */
  show(value: number, settings: ProjectSettings): string
  /**
   * The value can be typed as a decimal number. Not for a digit of the
   * radix, which is written in the radix's own way (A, +1, ...).
   */
  readonly typed?: false
}

const asValue = (value: number, settings: ProjectSettings): string => valueText(value, settings)
const digitRange = (radix: number): [number, number] => [0, radix - 1]

/** The parameters the inspector lets the user change, by parameter name. */
const FIELDS: readonly Field[] = [
  {
    param: 'inputs',
    label: msg('Inputs'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'outputs',
    label: msg('Outputs'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'select',
    label: msg('Select digits'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  { param: 'value', label: msg('Value'), range: digitRange, show: asValue, typed: false },
  { param: 'match', label: msg('Matches'), range: digitRange, show: asValue, typed: false },
  {
    param: 'by',
    label: msg('Adds'),
    range: (radix) => [1, Math.max(1, radix - 1)],
    show: String,
  },
  {
    param: 'digits',
    label: msg('Digits'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'half',
    label: msg('Ticks per half'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'ticks',
    label: msg('Ticks per value'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'bits',
    label: msg('Bits'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'address',
    label: msg('Address digits'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'width',
    label: msg('Width (digits)'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  {
    param: 'each',
    label: msg('Digits per branch'),
    range: (_radix, limits) => [limits.min, limits.max],
    show: String,
  },
  { param: 'to', label: msg('Width out'), range: (_radix, limits) => [limits.min, limits.max], show: String },
  { param: 'rows', label: msg('Rows'), range: (_radix, limits) => [limits.min, limits.max], show: String },
  { param: 'cols', label: msg('Columns'), range: (_radix, limits) => [limits.min, limits.max], show: String },
  { param: 'seed', label: msg('Seed'), range: (_radix, limits) => [limits.min, limits.max], show: String },
]

/** What the select digits steer, where it is not a choice among ways. */
const SELECT_LABELS: Readonly<Record<string, string>> = {
  alu: msg('Operation digits'),
  shifter: msg('Amount digits'),
}

/** Parameters that pick one of a few ways of working, by parameter name. */
const CHOICES: readonly { param: string; label: string; options: readonly string[] }[] = [
  { param: 'left', label: msg('Direction'), options: [msg('Down (right)'), msg('Up (left)')] },
  { param: 'rotate', label: msg('Brings in'), options: [msg('Zeros'), msg('The digits pushed out')] },
  { param: 'up', label: msg('Pulls to'), options: [msg('0 (down)'), msg('The top value (up)')] },
  { param: 'sign', label: msg('Fills with'), options: [msg('Zeros'), msg('The sign')] },
  { param: 'priority', label: msg('Two inputs on'), options: [msg('Give X'), msg('The highest wins')] },
  {
    param: 'color',
    label: msg('Light'),
    options: [msg('The color of its value'), msg('Red'), msg('Green'), msg('Yellow'), msg('Blue'), msg('White')],
  },
]

/** The parts whose name becomes a pin when the circuit is used as a part. */
const NAMED: readonly string[] = ['input', 'output']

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
