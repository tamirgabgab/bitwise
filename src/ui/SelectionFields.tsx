import { builtinComponents } from '../core/index.ts'
import { MAX_DELAY, useEditor } from '../editor/index.ts'
import type { DocComponent } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { ChoiceField } from './inspectorFields.tsx'
import { CHOICES, FIELDS, SELECT_LABELS } from './partFields.ts'
import { Stepper } from './Stepper.tsx'

/** A number every chosen part has, with the range all of them allow and whether they agree. */
interface Shared {
  readonly value: number
  readonly min: number
  readonly max: number
  readonly mixed: boolean
}

/** The values of one parameter over several parts; undefined when one lacks it or no value suits all. */
function shared(parts: readonly DocComponent[], param: string, range: (part: DocComponent) => [number, number]): Shared | undefined {
  let min = -Infinity
  let max = Infinity
  const values: number[] = []
  for (const part of parts) {
    if (!Object.hasOwn(part.params, param)) return undefined
    const [low, high] = range(part)
    min = Math.max(min, low)
    max = Math.min(max, high)
    values.push(part.params[param])
  }
  if (parts.length === 0 || min > max) return undefined
  return { value: Math.min(...values), min, max, mixed: values.some((value) => value !== values[0]) }
}

/** Whether a part turns inputs into outputs, so its delay means something. */
function timed(part: DocComponent): boolean {
  const ports = builtinComponents.get(part.type).ports(part.params)
  return ports.some((port) => port.direction === 'in') && ports.some((port) => port.direction === 'out')
}

/**
 * The numbers and choices that the selected built-in parts all have, such
 * as their width, their inputs or their delay: a value set here goes to
 * every one of them as one edit. A state machine keeps its numbers in its
 * machine and is left out.
 */
export function SelectionFields() {
  const doc = useEditor((state) => state.doc)
  const selection = useEditor((state) => state.selection)
  const settings = useEditor((state) => state.settings)
  const parts = [...selection]
    .filter((id) => Object.hasOwn(doc.components, id))
    .map((id) => doc.components[id])
    .filter((part) => !part.machine && builtinComponents.has(part.type))
  if (parts.length < 2) return null
  const ids = parts.map((part) => part.id)
  const oneType = parts.every((part) => part.type === parts[0].type)
  const { setParamsOf, setDelayOf } = useEditor.getState()
  const key = ids.join(',')

  const numbers = FIELDS.flatMap((field) => {
    const values = shared(parts, field.param, (part) =>
      field.range(settings.radix, builtinComponents.get(part.type).params[field.param]),
    )
    return values ? [{ field, values }] : []
  })
  const choices = CHOICES.flatMap((choice) => {
    const values = shared(parts, choice.param, () => [0, choice.options.length - 1])
    return values ? [{ choice, values }] : []
  })
  const clocked = parts.filter(timed)
  const delays = clocked.map((part) => part.delay)
  const delayMixed = delays.some((each) => each !== delays[0])
  if (numbers.length + choices.length === 0 && clocked.length === 0) return null

  return (
    <div className="selection-fields" role="group" aria-label={t('Every selected part')}>
      <p className="note">{t('A value set here goes to every selected part that has it.')}</p>
      {numbers.map(({ field, values }) => (
        <Stepper
          key={`${key}:${field.param}`}
          label={t((field.param === 'select' && oneType && SELECT_LABELS[parts[0].type]) || field.label)}
          value={values.value}
          min={values.min}
          max={values.max}
          mixed={values.mixed}
          shown={field.typed === false ? field.show(values.value, settings) : undefined}
          onSet={(next) => setParamsOf(ids, { [field.param]: next })}
        />
      ))}
      {choices.map(({ choice, values }) => (
        <ChoiceField
          key={`${key}:${choice.param}`}
          label={choice.label}
          options={choice.options}
          value={values.value}
          mixed={values.mixed}
          onSet={(next) => setParamsOf(ids, { [choice.param]: next })}
        />
      ))}
      {clocked.length > 0 && (
        <Stepper
          key={`${key}:delay`}
          label={t('Delay')}
          title={t('How many ticks the part takes to answer')}
          value={Math.min(...delays)}
          min={1}
          max={MAX_DELAY}
          mixed={delayMixed}
          onSet={(next) => setDelayOf(clocked.map((part) => part.id), next)}
        />
      )}
    </div>
  )
}
