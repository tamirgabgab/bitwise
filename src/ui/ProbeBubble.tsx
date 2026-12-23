import type { CSSProperties } from 'react'
import {
  SUB_TYPE,
  canvasRuntime,
  describeNode,
  signalText,
  useEditor,
  useProbe,
  useSim,
  busTextOf,
  formatAt,
  wireTrail,
} from '../editor/index.ts'
import type { ProbedPin, ProjectSettings, Terminal } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { partTitle, pinName, portLabel } from './probeText.ts'
import { chromeLength, uiZoom } from './uiSize.ts'

/** The bubble is this wide at most, so it knows when to open to the left. */
const WIDTH = 248

/**
 * The pin under the pointer, when the probe sits on one: its part, its name,
 * and the value of the pin itself, which differs from the wire's in a conflict.
 */
function PinLine({
  component,
  port,
  here,
  settings,
}: {
  component: string
  port: string
  here: ProbedPin | undefined
  settings: ProjectSettings
}) {
  const part = useEditor.getState().doc.components[component]
  if (!part) return null
  let owner = partTitle(part.type, part.label)
  let name = portLabel(port)
  let way = here ? (here.drives ? 'output' : 'input') : 'pin'
  if (part.type === SUB_TYPE && part.sub) {
    // The pin inside drives what comes in, so the way is the circuit's own.
    const input = part.sub.inputs.find((pin) => pin.port === port)
    const output = part.sub.outputs.find((pin) => pin.port === port)
    owner = part.sub.name
    name = (input ?? output)?.label ?? port
    way = input ? 'input' : output ? 'output' : 'pin'
  }
  return (
    <p className="probe-pin-line">
      <span>
        {way === 'input'
          ? t('{part}, input {pin}', { part: owner, pin: name })
          : way === 'output'
            ? t('{part}, output {pin}', { part: owner, pin: name })
            : t('{part}, pin {pin}', { part: owner, pin: name })}
      </span>
      {here && <span className="probe-pin-value">{signalText(here.signal, settings)}</span>}
    </p>
  )
}

/**
 * What the wire carried before, oldest first, each value with the tick it
 * began at. Nothing when the wire never changed.
 */
function Trail({ terminal }: { terminal: Terminal }) {
  const steps = wireTrail(terminal)
  if (steps.length < 2) return null
  const { doc, settings } = useEditor.getState()
  const format = formatAt(doc, terminal)
  const text = (value: string): string =>
    value === 'X!' ? 'X' : value.length > 1 ? busTextOf(value, settings.radix, format) : value
  return (
    <p className="probe-trail">
      <span className="probe-trail-label">{t('Lately')}</span>
      <span className="probe-trail-steps" dir="ltr">
        {steps.map((step) => (
          <span
            key={step.tick}
            className="probe-trail-step"
            title={t('From tick {tick}', { tick: step.tick })}
          >
            {text(step.text)}
            <small>@{step.tick}</small>
          </span>
        ))}
      </span>
    </p>
  )
}

/**
 * The probe: a small bubble beside the pointer that says what the wire under
 * it carries, what the wire is called and which outputs drive it. Over a pin
 * it also names the pin and gives the pin's own value.
 */
export function ProbeBubble() {
  const at = useProbe((state) => state.at)
  const settings = useEditor((state) => state.settings)
  // The simulator moving is what changes the reading.
  useSim((state) => state.revision)
  if (!at) return null

  const info = describeNode(at.terminal)
  const center = canvasRuntime.current?.screenCenter() ?? { x: 0, y: 0 }
  // The bubble is magnified with the chrome, the canvas is not: a place on
  // the canvas is divided by the zoom.
  const style: CSSProperties = {}
  if (at.x + WIDTH * uiZoom() + 24 > center.x * 2) style.right = chromeLength(center.x * 2 - at.x + 12)
  else style.left = chromeLength(at.x + 14)
  if (at.y > center.y * 1.4) style.bottom = chromeLength(center.y * 2 - at.y + 12)
  else style.top = chromeLength(at.y + 18)
  const pin = at.terminal.kind === 'pin' ? at.terminal : null
  // The pin under the pointer has a line of its own, so it is not listed again.
  const drivers = pin ? info.drivers.filter((driver) => driver !== info.here) : info.drivers

  return (
    <div className="probe" role="status" style={style}>
      {pin && (
        <PinLine component={pin.component} port={pin.port} here={info.here} settings={settings} />
      )}
      <p className="probe-head">
        <span className="probe-value">{signalText(info.signal, settings)}</span>
        <span className="probe-name">{info.name}</span>
      </p>
      <Trail terminal={at.terminal} />
      {info.conflict && <p className="probe-conflict">{t('Conflict: its outputs disagree')}</p>}
      {info.mixed && (
        <p className="probe-conflict">{t('Pins of different widths are wired together here')}</p>
      )}
      {info.drivers.length === 0 ? (
        <p className="probe-note">{t('Nothing drives this wire, so it floats.')}</p>
      ) : (
        drivers.length > 0 && (
          <ul className="probe-pins">
            {drivers.map((driver) => (
              <li key={`${driver.part}:${driver.port}`}>
                <span>{pinName(driver)}</span>
                <span className="probe-pin-value">{signalText(driver.signal, settings)}</span>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  )
}
