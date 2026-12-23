import { valueText } from '../editor/index.ts'
import type { ProjectSettings } from '../editor/index.ts'
import { msg } from '../i18n/index.ts'

/*
 * The numbers and choices of a built-in part the inspector shows, by
 * parameter name: for one part, and for every part of a selection that has
 * the parameter.
 */

export interface Field {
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
export const FIELDS: readonly Field[] = [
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
export const SELECT_LABELS: Readonly<Record<string, string>> = {
  alu: msg('Operation digits'),
  shifter: msg('Amount digits'),
}

/** Parameters that pick one of a few ways of working, by parameter name. */
export const CHOICES: readonly { param: string; label: string; options: readonly string[] }[] = [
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
