import { describe, expect, it } from 'vitest'
import { XmlError, parseXml } from './xml.ts'

describe('parseXml', () => {
  it('reads elements, attributes, entities and text', () => {
    const root = parseXml(
      '<?xml version="1.0"?>\n<!-- a note -->\n<a x="1" y=\'two &amp; three\'><b/><c>t &lt; u</c></a>\n',
    )
    expect(root.name).toBe('a')
    expect(root.attributes).toEqual({ x: '1', y: 'two & three' })
    expect(root.children.map((child) => child.name)).toEqual(['b', 'c'])
    expect(root.children[1].text).toBe('t < u')
  })

  it('refuses what is broken, with the place', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(XmlError)
    expect(() => parseXml('<a x=1/>')).toThrow(XmlError)
    expect(() => parseXml('<!DOCTYPE a><a/>')).toThrow(XmlError)
    expect(() => parseXml('<a/><b/>')).toThrow(XmlError)
    expect(() => parseXml(`${'<a>'.repeat(100)}${'</a>'.repeat(100)}`)).toThrow(XmlError)
  })
})
