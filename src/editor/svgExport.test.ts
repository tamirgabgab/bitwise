import { describe, expect, it } from 'vitest'
import { addComponent, addText, addWire, emptyDoc, setTextStyle } from './document.ts'
import type { CircuitDoc, Terminal } from './document.ts'
import { readLiveValues } from './liveValues.ts'
import { DEFAULT_SETTINGS } from './project.ts'
import { SimBridge } from './simBridge.ts'
import { SvgContext, escapeXml } from './svgContext.ts'
import { EXAMPLES } from './examples.ts'
import { fromProjectData } from './project.ts'
import { renderScene } from './render.ts'
import { circuitSvg, pictureOf, projectSvg } from './svgExport.ts'
import type { GateStyle } from './symbols.ts'
import type { CanvasTheme } from './theme.ts'
import { makeValueStyle } from './valueStyle.ts'

const pin = (component: string, port: string): Terminal => ({ kind: 'pin', component, port })

const THEME: CanvasTheme = {
  background: '#ffffff',
  gridDot: '#dddddd',
  ink: '#222222',
  partFill: '#fafafa',
  wire: '#555555',
  accent: '#d48806',
  accentSoft: '#fff1d6',
  signalLow: '#2f6f4f',
  signalHigh: '#3b82f6',
  signalHiz: '#999999',
  signalUnknown: '#cc3333',
  signalSafeHigh: '#c45500',
  lamps: ['#e00', '#0a0', '#ec0', '#36f', '#eee'],
}

/** Switch c1 "A" into NOT c2 into output c3, with a note beside them. */
function sample(): CircuitDoc {
  let doc = emptyDoc()
  doc = addComponent(doc, 'input', { x: 0, y: 0 }, { label: 'A' }).doc
  doc = addComponent(doc, 'not', { x: 10, y: 0 }).doc
  doc = addComponent(doc, 'output', { x: 20, y: 0 }).doc
  doc = addWire(doc, pin('c1', 'out'), pin('c2', 'in'))!.doc
  doc = addWire(doc, pin('c2', 'out'), pin('c3', 'in'))!.doc
  return addText(doc, { x: 10, y: -5 }, 'Turns A <around> & back').doc
}

function picture(doc: CircuitDoc, gates?: GateStyle): string {
  const bridge = new SimBridge()
  bridge.sync(doc, {})
  bridge.sim.settle()
  return circuitSvg(
    doc,
    THEME,
    makeValueStyle(DEFAULT_SETTINGS, THEME),
    readLiveValues(doc, bridge),
    gates,
  )
}

describe('circuitSvg', () => {
  it('writes a whole SVG picture, sized to the drawing', () => {
    const svg = picture(sample())
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true)
    const [, width, height] = /width="(\d+)" height="(\d+)"/.exec(svg)!
    expect(Number(width)).toBeGreaterThan(Number(height))
    expect(svg).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('draws the parts, the wires, the names and the notes', () => {
    const svg = picture(sample())
    expect(svg.match(/<path /g)!.length).toBeGreaterThan(8)
    expect(svg).toContain('>A</text>')
    expect(svg).toContain('Turns A &lt;around&gt; &amp; back')
  })

  it('writes Hebrew right to left, so Latin letters in it keep their place', () => {
    const doc = addText(sample(), { x: 10, y: 8 }, 'S הוא הסכום').doc
    const svg = picture(doc)
    expect(svg).toMatch(/direction="rtl"[^>]*>S הוא הסכום<\/text>/)
    expect(svg).not.toMatch(/direction="rtl"[^>]*>Turns A/)
  })

  it('writes a text label in its size, and a bold one heavier', () => {
    const plain = addText(emptyDoc(), { x: 0, y: 0 }, 'Title').doc
    const big = setTextStyle(plain, 'c1', { size: 3, bold: true })
    const sizeOf = (svg: string): number => Number(/font-size="([\d.]+)"[^>]*>Title</.exec(svg)![1])
    const plainSvg = picture(plain)
    const bigSvg = picture(big)
    expect(sizeOf(bigSvg)).toBeGreaterThan(sizeOf(plainSvg) * 1.5)
    // Bold is the writing drawn once more as an outline of its own color.
    const times = (svg: string): number => svg.split('>Title</text>').length - 1
    expect(times(plainSvg)).toBe(1)
    expect(times(bigSvg)).toBe(2)
  })

  it('draws gates in the style it is given', () => {
    const doc = addComponent(sample(), 'and', { x: 10, y: 8 }).doc
    expect(picture(doc)).not.toContain('>&amp;</text>')
    const iec = picture(doc, 'iec')
    expect(iec).toContain('>&amp;</text>')
    expect(iec).toContain('>1</text>')
  })

  it('leaves out the grid and anything that belongs to editing', () => {
    const svg = picture(sample())
    expect(svg).not.toContain(THEME.gridDot)
    expect(svg).not.toContain(THEME.accent)
  })

  it('keeps everything inside the picture', () => {
    const svg = picture(sample())
    const [, width, height] = /width="(\d+)" height="(\d+)"/.exec(svg)!
    for (const [, x, y] of svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"/g)) {
      expect(Number(x)).toBeGreaterThan(0)
      expect(Number(x)).toBeLessThan(Number(width))
      expect(Number(y)).toBeGreaterThan(0)
      expect(Number(y)).toBeLessThan(Number(height))
    }
  })

  it('makes a small picture of an empty drawing', () => {
    expect(picture(emptyDoc())).toContain('<svg')
  })
})

describe('SvgContext', () => {
  it('writes points through the transform in effect', () => {
    const ctx = new SvgContext()
    ctx.setTransform(2, 0, 0, 2, 10, 20)
    ctx.translate(1, 1)
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(3, 0)
    ctx.lineWidth = 0.5
    ctx.strokeStyle = '#123456'
    ctx.stroke()
    expect(ctx.body).toContain('d="M12 22L18 22"')
    expect(ctx.body).toContain('stroke-width="1"')
    expect(ctx.body).toContain('stroke="#123456"')
  })

  it('turns with rotate and comes back with restore', () => {
    const ctx = new SvgContext()
    ctx.save()
    ctx.rotate(Math.PI / 2)
    ctx.beginPath()
    ctx.moveTo(1, 0)
    ctx.lineTo(2, 0)
    ctx.stroke()
    ctx.restore()
    ctx.beginPath()
    ctx.moveTo(1, 0)
    ctx.lineTo(2, 0)
    ctx.stroke()
    const [turned, plain] = ctx.body.split('\n')
    expect(turned).toContain('d="M0 1L0 2"')
    expect(plain).toContain('d="M1 0L2 0"')
  })

  it('draws a full circle as two arcs and a rounded corner as one', () => {
    const ctx = new SvgContext()
    ctx.beginPath()
    ctx.arc(5, 5, 2, 0, Math.PI * 2)
    ctx.fill()
    expect(ctx.body.match(/A2 2 0 0 1/g)).toHaveLength(2)
    const corner = new SvgContext()
    corner.beginPath()
    corner.moveTo(0, 0)
    corner.arcTo(10, 0, 10, 10, 2)
    corner.lineTo(10, 10)
    corner.stroke()
    expect(corner.body).toContain('M0 0L8 0A2 2 0 0 1 10 2L10 10')
  })

  it('scales dashes and keeps the path through fillRect', () => {
    const ctx = new SvgContext()
    ctx.setTransform(4, 0, 0, 4, 0, 0)
    ctx.setLineDash([1, 2])
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.fillRect(0, 0, 1, 1)
    ctx.lineTo(1, 1)
    ctx.stroke()
    expect(ctx.body).toContain('stroke-dasharray="4 8"')
    expect(ctx.body).toContain('d="M0 0L4 4"')
  })
})

describe('projectSvg', () => {
  it('draws the open circuit of every example, settled', () => {
    for (const example of EXAMPLES) {
      const project = fromProjectData(example.build())
      const svg = projectSvg(project, THEME)
      expect(svg.startsWith('<svg'), example.name).toBe(true)
      expect(svg, example.name).not.toMatch(/NaN|undefined|Infinity/)
    }
  })

  it('draws a small picture to its box, with heavier lines and no writing too small to read', () => {
    const example = EXAMPLES.find((item) => item.id === 'small-processor')!
    const project = fromProjectData(example.build())
    const fit = { width: 320, height: 200 }
    const small = projectSvg(project, THEME, undefined, fit)
    const [, width, height] = /width="(\d+)" height="(\d+)"/.exec(small)!.map(Number)
    expect(width).toBeLessThanOrEqual(fit.width + 1)
    expect(height).toBeLessThanOrEqual(fit.height + 1)
    // The processor is large: its names and values are too small for the box and left out.
    expect(projectSvg(project, THEME)).toContain('<text')
    expect(small).not.toContain('<text')
    // Its outlines come out at about the weight the box needs, heavier than its scale would make them.
    const widths = [...small.matchAll(/stroke-width="([\d.]+)"/g)].map((match) => Number(match[1]))
    expect(Math.max(...widths)).toBeGreaterThan(1.4)
  })

  it('never draws a circuit larger than its natural size to fill the box', () => {
    const doc = addComponent(emptyDoc(), 'not', { x: 0, y: 0 }).doc
    const bridge = new SimBridge()
    bridge.sync(doc, {})
    const draw = (fit?: { width: number; height: number }): string =>
      circuitSvg(doc, THEME, makeValueStyle(DEFAULT_SETTINGS, THEME), readLiveValues(doc, bridge), undefined, fit)
    const size = (svg: string): string => /width="\d+" height="\d+"/.exec(svg)![0]
    expect(size(draw({ width: 3200, height: 2000 }))).toBe(size(draw()))
  })
})

describe('text from a file in a picture', () => {
  it('is escaped, and loses the characters XML does not allow', () => {
    expect(escapeXml('a<b>&"c"')).toBe('a&lt;b&gt;&amp;&quot;c&quot;')
    expect(escapeXml('x\u0001y\u001Fz￿')).toBe('xyz')
    // Half of a surrogate pair goes; a whole pair (an emoji) stays.
    expect(escapeXml('a\uD800b\uDC00c')).toBe('abc')
    expect(escapeXml('ok \u{1F600}')).toBe('ok \u{1F600}')
    expect(escapeXml('tab\tline\n')).toBe('tab\tline\n')
  })

  it('cannot close the text it is written in', () => {
    const doc = addText(emptyDoc(), { x: 0, y: 0 }, '</text><script>alert(1)</script>\u0001\uD800').doc
    const svg = picture(doc)
    expect(svg).not.toContain('<script')
    expect(svg).toContain('&lt;/text&gt;&lt;script&gt;')
    expect(svg).not.toContain('\u0001')
    expect(svg).not.toContain('\uD800')
    // The picture can be put in a data URL, as the home screen does.
    expect(() => encodeURIComponent(svg)).not.toThrow()
  })
})

describe('wire values', () => {
  /** The values written in a picture of the sample, with `wireValues` on or off. */
  function writtenValues(wireValues: boolean): string[] {
    const doc = sample()
    const bridge = new SimBridge()
    bridge.sync(doc, {})
    bridge.sim.settle()
    const { width, height, scene } = pictureOf(doc, makeValueStyle(DEFAULT_SETTINGS, THEME), readLiveValues(doc, bridge))
    const ctx = new SvgContext()
    renderScene(ctx as unknown as CanvasRenderingContext2D, width, height, 1, THEME, { ...scene, wireValues })
    return [...ctx.body.matchAll(/font-family="&quot;IBM Plex Mono[^"]*"[^>]*>([^<]*)</g)].map((found) => found[1])
  }

  it('writes the value of every one-digit wire beside it only when asked', () => {
    // The faces of the switch and the output write their digits either way.
    const faces = writtenValues(false)
    const all = writtenValues(true)
    // Switch A is 0, so the NOT gives 1: a value for each wire, each
    // written twice (its halo, then the ink).
    const count = (values: string[], digit: string): number => values.filter((value) => value === digit).length
    expect(all.length).toBe(faces.length + 4)
    expect(count(all, '0')).toBe(count(faces, '0') + 2)
    expect(count(all, '1')).toBe(count(faces, '1') + 2)
  })
})
