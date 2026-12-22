/*
 * A small reader of XML, enough for the files of other simulators: elements,
 * their attributes and their text. No namespaces, no DTD. A file can come
 * from anyone, so the depth is bounded and anything odd is refused.
 */

export interface XmlElement {
  readonly name: string
  readonly attributes: Readonly<Record<string, string>>
  readonly children: readonly XmlElement[]
  /** The text directly inside, entities read. */
  readonly text: string
  /** Where the element starts in the text. */
  readonly at: number
}

export class XmlError extends Error {
  readonly offset: number
  constructor(message: string, offset: number) {
    super(message)
    this.offset = offset
  }
}

/** How deep elements may nest. */
const MAX_DEPTH = 64

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(text: string, at: number): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(Math.min(parseInt(name.slice(2), 16), 0x10ffff))
    if (name.startsWith('#')) return String.fromCodePoint(Math.min(parseInt(name.slice(1), 10), 0x10ffff))
    if (Object.hasOwn(ENTITIES, name)) return ENTITIES[name]
    throw new XmlError(`Unknown entity ${whole}`, at)
  })
}

const NAME = /[A-Za-z_:][\w:.-]*/y
const SPACE = /\s*/y
const ATTRIBUTE = /([A-Za-z_:][\w:.-]*)\s*=\s*("[^"<]*"|'[^'<]*')/y

/** Reads an XML text into its root element. Throws an `XmlError` with the place of what is wrong. */
export function parseXml(text: string): XmlElement {
  let i = 0
  const skipSpace = (): void => {
    SPACE.lastIndex = i
    SPACE.exec(text)
    i = SPACE.lastIndex
  }
  // The prolog, comments and doctype before the root.
  const skipMisc = (): void => {
    for (;;) {
      skipSpace()
      if (text.startsWith('<?', i)) {
        const end = text.indexOf('?>', i)
        if (end < 0) throw new XmlError('An unfinished <?', i)
        i = end + 2
      } else if (text.startsWith('<!--', i)) {
        const end = text.indexOf('-->', i)
        if (end < 0) throw new XmlError('An unfinished comment', i)
        i = end + 3
      } else if (text.startsWith('<!DOCTYPE', i)) {
        throw new XmlError('A document type is not read', i)
      } else return
    }
  }

  const element = (depth: number): XmlElement => {
    if (depth > MAX_DEPTH) throw new XmlError('Elements nest too deeply', i)
    const at = i
    if (text[i] !== '<') throw new XmlError('An element was expected', i)
    i++
    NAME.lastIndex = i
    const name = NAME.exec(text)?.[0]
    if (!name) throw new XmlError('An element has no name', i)
    i = NAME.lastIndex
    const attributes: Record<string, string> = {}
    for (;;) {
      skipSpace()
      if (text.startsWith('/>', i)) {
        i += 2
        return { name, attributes, children: [], text: '', at }
      }
      if (text[i] === '>') {
        i++
        break
      }
      ATTRIBUTE.lastIndex = i
      const match = ATTRIBUTE.exec(text)
      if (!match) throw new XmlError(`A broken attribute in <${name}>`, i)
      attributes[match[1]] = decode(match[2].slice(1, -1), i)
      i = ATTRIBUTE.lastIndex
    }
    const children: XmlElement[] = []
    let inner = ''
    for (;;) {
      const next = text.indexOf('<', i)
      if (next < 0) throw new XmlError(`<${name}> is not closed`, at)
      inner += text.slice(i, next)
      i = next
      if (text.startsWith('</', i)) {
        const close = `</${name}`
        if (!text.startsWith(close, i)) throw new XmlError(`<${name}> is closed by another element`, i)
        i += close.length
        skipSpace()
        if (text[i] !== '>') throw new XmlError(`A broken closing tag of <${name}>`, i)
        i++
        return { name, attributes, children, text: decode(inner, at), at }
      }
      if (text.startsWith('<!--', i)) {
        const end = text.indexOf('-->', i)
        if (end < 0) throw new XmlError('An unfinished comment', i)
        i = end + 3
      } else if (text.startsWith('<![CDATA[', i)) {
        const end = text.indexOf(']]>', i)
        if (end < 0) throw new XmlError('An unfinished CDATA section', i)
        inner += text.slice(i + 9, end)
        i = end + 3
      } else {
        children.push(element(depth + 1))
      }
    }
  }

  skipMisc()
  const root = element(0)
  skipMisc()
  if (i < text.length) throw new XmlError('Something follows the root element', i)
  return root
}
