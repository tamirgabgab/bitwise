import {
  CHIP_SHAPES,
  DEFAULT_CHIP_WIDTH,
  MAX_CHIP_WIDTH,
  MIN_CHIP_WIDTH,
  PIN_SIDES,
  useEditor,
} from '../editor/index.ts'
import type { ChipLook, ChipShape, PinSide, SubRef } from '../editor/index.ts'
import { msg, t } from '../i18n/index.ts'
import { ChoiceField } from './inspectorFields.tsx'
import { NET_COLOR_NAMES } from './netColorNames.ts'
import { Stepper } from './Stepper.tsx'

const SHAPE_NAMES: Readonly<Record<ChipShape, string>> = { box: msg('Box'), round: msg('Round corners'), notch: msg('Chip with a notch') }
const SIDE_NAMES: Readonly<Record<PinSide, string>> = { left: msg('Left'), right: msg('Right'), top: msg('Top'), bottom: msg('Bottom') }

/**
 * The symbol of a named circuit: its outline, the color of its name band,
 * its width and the side of each pin. It belongs to the circuit, so every
 * use of it changes.
 */
export function ChipLookPanel({ sub }: { sub: SubRef }) {
  const look = useEditor((state) => state.circuits[sub.circuit]?.look) ?? {}
  const set = (changes: Partial<ChipLook>): void => useEditor.getState().setChipLook(sub.circuit, { ...look, ...changes })
  const width = look.width ?? DEFAULT_CHIP_WIDTH
  const pins = [...sub.inputs.map((pin) => ({ pin, out: false })), ...sub.outputs.map((pin) => ({ pin, out: true }))]
  return (
    <details className="chip-look">
      <summary>{t('Symbol')}</summary>
      <p className="note">{t('Every use of {name} changes with it.', { name: sub.name })}</p>
      <ChoiceField
        label={msg('Outline')}
        options={CHIP_SHAPES.map((shape) => SHAPE_NAMES[shape])}
        value={CHIP_SHAPES.indexOf(look.shape ?? 'box')}
        onSet={(index) => set({ shape: CHIP_SHAPES[index] })}
      />
      <ChoiceField
        label={msg('Band color')}
        options={NET_COLOR_NAMES}
        value={look.color ?? 0}
        onSet={(color) => set({ color: color === 0 ? undefined : color })}
      />
      <Stepper
        label={t('Width')}
        value={width}
        min={MIN_CHIP_WIDTH}
        max={MAX_CHIP_WIDTH}
        // The width goes in whole steps of two, so the pins stay on the grid.
        onSet={(next) => set({ width: next === width + 1 ? width + 2 : next === width - 1 ? width - 2 : Math.round(next / 2) * 2 })}
      />
      {pins.map(({ pin, out }) => (
        <ChoiceField
          key={pin.port}
          label={pin.label || pin.port}
          options={PIN_SIDES.map((side) => SIDE_NAMES[side])}
          value={PIN_SIDES.indexOf(look.sides?.[pin.port] ?? (out ? 'right' : 'left'))}
          onSet={(index) => set({ sides: { ...look.sides, [pin.port]: PIN_SIDES[index] } })}
        />
      ))}
    </details>
  )
}
