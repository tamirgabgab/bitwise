import { NET_TYPE, useEditor } from '../editor/index.ts'
import type { DocComponent } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { InspectorSheet } from './InspectorSheet.tsx'
import { ConeCheck, NameField } from './inspectorFields.tsx'

interface PanelProps {
  component: DocComponent
  /** The open circuit, so a field starts afresh in another one. */
  active: string
}

/** A text label: only its writing. */
export function TextInspector({ component, active }: PanelProps) {
  const text = component.text ?? ''
  return (
    <InspectorSheet label={t('Text settings')} title={t('Text')}>
      <NameField
        key={`${active}:${component.id}:${text}`}
        id={component.id}
        type={component.type}
        label={text}
        writing
      />
      <p className="note">{t('Writing on the canvas. It is not part of the circuit.')}</p>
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
