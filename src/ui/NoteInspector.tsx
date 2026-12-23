import { useId } from 'react'
import { NET_TYPE, TEXT_ALIGNS, textStyleOf, useEditor } from '../editor/index.ts'
import type { DocComponent } from '../editor/index.ts'
import { msg, t } from '../i18n/index.ts'
import { InspectorSheet } from './InspectorSheet.tsx'
import { ChoiceField, ConeCheck, NameField } from './inspectorFields.tsx'
import { NET_COLOR_NAMES } from './netColorNames.ts'

interface PanelProps {
  component: DocComponent
  /** The open circuit, so a field starts afresh in another one. */
  active: string
}

/** The sizes a text label can be written in, as `TEXT_SIZES` orders them. */
const SIZE_NAMES = [msg('Small'), msg('Normal'), msg('Large'), msg('Heading')] as const

/** Where the writing sits on its point, as `TEXT_ALIGNS` orders them. */
const ALIGN_NAMES = [msg('Around its point'), msg('From its point to the right'), msg('Ending on its point')] as const

/** The colors of a text label: the ink, then the lamps' colors, as a net's are named. */
const TEXT_COLOR_NAMES = [msg('Ink'), ...NET_COLOR_NAMES.slice(1)]

/** A text label: its writing, its size, whether it is bold, where it sits and its color. */
export function TextInspector({ component, active }: PanelProps) {
  const text = component.text ?? ''
  const { size, bold, align, color } = textStyleOf(component.params)
  const sizeId = useId()
  return (
    <InspectorSheet label={t('Text settings')} title={t('Text')}>
      <NameField
        key={`${active}:${component.id}:${text}`}
        id={component.id}
        type={component.type}
        label={text}
        writing
      />
      <div className="field">
        <label htmlFor={sizeId}>{t('Size')}</label>
        <select
          id={sizeId}
          value={size}
          onChange={(event) => useEditor.getState().setTextStyle(component.id, { size: Number(event.target.value) })}
        >
          {SIZE_NAMES.map((name, index) => (
            <option key={index} value={index}>
              {t(name)}
            </option>
          ))}
        </select>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={bold}
          onChange={(event) => useEditor.getState().setTextStyle(component.id, { bold: event.target.checked })}
        />
        {t('Bold')}
      </label>
      <ChoiceField
        label={msg('Alignment')}
        options={ALIGN_NAMES}
        value={TEXT_ALIGNS.indexOf(align)}
        onSet={(index) => useEditor.getState().setTextStyle(component.id, { align: TEXT_ALIGNS[index] })}
      />
      <ChoiceField
        label={msg('Color')}
        options={TEXT_COLOR_NAMES}
        value={color}
        onSet={(next) => useEditor.getState().setTextStyle(component.id, { color: next })}
      />
      <p className="note">{t('Writing on the canvas. It is not part of the circuit. Double-click it to write in place.')}</p>
    </InspectorSheet>
  )
}

/** A frame: its title, and how it holds what lies inside. */
export function FrameInspector({ component, active }: PanelProps) {
  const title = component.text ?? ''
  return (
    <InspectorSheet label={t('Frame settings')} title={t('Frame')}>
      <NameField
        key={`${active}:${component.id}:${title}`}
        id={component.id}
        type={component.type}
        label={title}
        writing
        caption={t('Title')}
      />
      <p className="note">
        {t('Not part of the circuit.')} {t('Whatever lies wholly inside moves with it.')}{' '}
        {t('Drag its lower right corner to resize it.')}
      </p>
    </InspectorSheet>
  )
}

/** A net label: its name, and which other labels it joins. */
export function NetLabelInspector({ component, active }: PanelProps) {
  const doc = useEditor((state) => state.doc)
  const name = component.label ?? ''
  const others = Object.values(doc.components).filter(
    (part) => part.type === NET_TYPE && part.id !== component.id && part.label === name,
  ).length
  return (
    <InspectorSheet label={t('Net label settings')} title={t('Net label')}>
      <NameField
        key={`${active}:${component.id}:${name}`}
        id={component.id}
        type={component.type}
        label={name}
        caption={t('Net name')}
      />
      <p className="note">
        {others === 0
          ? `${t('No other label is named {name} yet.', { name })} ${t('Give one the same name to connect them.')}`
          : others === 1
            ? t('Connected to 1 other label named {name}, as if a wire ran between them.', { name })
            : t('Connected to {count} other labels named {name}, as if a wire ran between them.', {
                count: others,
                name,
              })}
      </p>
      <ConeCheck />
    </InspectorSheet>
  )
}
