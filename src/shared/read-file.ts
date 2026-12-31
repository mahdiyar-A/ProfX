import { Unzip, UnzipInflate, UnzipPassThrough, unzipSync } from 'fflate'
import type { Box, FileKind, Line, Page, ReadFile, Warning } from './material.ts'

export const LIMITS = { bytes: 40_000_000, unzipped: 200_000_000, pages: 600, charsPerPage: 20_000 }

export type PdfLib = { getDocument(options: object): { promise: Promise<any>; destroy(): Promise<void> } }

type XmlToken =
  | { type: 'start'; name: string; attrs: Record<string, string>; selfClosing: boolean }
  | { type: 'end'; name: string }
  | { type: 'text'; text: string }

type TextLine = { text: string; heading?: string }

class TooLargeError extends Error {}

function emptyResult(name: string, kind: FileKind, warning: Warning): ReadFile {
  return { name, kind, pages: [], warnings: [warning] }
}

function hasMagic(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((value, index) => bytes[offset + index] === value)
}

function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase()
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && hasMagic(bytes, [0x50, 0x4b]) &&
    ([0x03, 0x05, 0x07].includes(bytes[2] ?? -1)) && ([0x04, 0x06, 0x08].includes(bytes[3] ?? -1))
}

function decodeBytes(bytes: Uint8Array): string {
  if (bytes.length >= 3 && hasMagic(bytes, [0xef, 0xbb, 0xbf])) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3))
  }
  if (bytes.length >= 2 && hasMagic(bytes, [0xff, 0xfe])) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && hasMagic(bytes, [0xfe, 0xff])) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  return utf8.includes('\ufffd') ? new TextDecoder('windows-1252').decode(bytes) : utf8
}

function decodeEntities(value: string): string {
  let output = ''
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] !== '&') {
      output += value[i]
      continue
    }
    const end = value.indexOf(';', i + 1)
    if (end < 0 || end - i > 12) {
      output += '&'
      continue
    }
    const entity = value.slice(i + 1, end)
    let replacement: string | undefined
    if (entity === 'amp') replacement = '&'
    else if (entity === 'lt') replacement = '<'
    else if (entity === 'gt') replacement = '>'
    else if (entity === 'quot') replacement = '"'
    else if (entity === 'apos') replacement = "'"
    else if (entity === 'nbsp') replacement = '\u00a0'
    else if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
        replacement = String.fromCodePoint(code)
      }
    } else if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
        replacement = String.fromCodePoint(code)
      }
    }
    if (replacement === undefined) {
      output += value.slice(i, end + 1)
    } else {
      output += replacement
    }
    i = end
  }
  return output
}

function isSpace(char: string | undefined): boolean {
  return char !== undefined && /\s/.test(char)
}

function tokenizeXml(input: string): XmlToken[] {
  const tokens: XmlToken[] = []
  let i = 0
  while (i < input.length) {
    if (input[i] !== '<') {
      const next = input.indexOf('<', i)
      const end = next < 0 ? input.length : next
      const text = decodeEntities(input.slice(i, end))
      if (text) tokens.push({ type: 'text', text })
      i = end
      continue
    }
    if (input.startsWith('<!--', i)) {
      const end = input.indexOf('-->', i + 4)
      i = end < 0 ? input.length : end + 3
      continue
    }
    if (input.startsWith('<![CDATA[', i)) {
      const end = input.indexOf(']]>', i + 9)
      const stop = end < 0 ? input.length : end
      const text = input.slice(i + 9, stop)
      if (text) tokens.push({ type: 'text', text })
      i = end < 0 ? input.length : end + 3
      continue
    }
    let cursor = i + 1
    let quote = ''
    while (cursor < input.length) {
      const char = input[cursor] ?? ''
      if (quote) {
        if (char === quote) quote = ''
      } else if (char === '"' || char === "'") {
        quote = char
      } else if (char === '>') {
        break
      }
      cursor += 1
    }
    if (cursor >= input.length) {
      i = input.length
      continue
    }
    const raw = input.slice(i + 1, cursor).trim()
    i = cursor + 1
    if (!raw || raw[0] === '!' || raw[0] === '?') continue
    const closing = raw[0] === '/'
    let position = closing ? 1 : 0
    while (position < raw.length && isSpace(raw[position])) position += 1
    const nameStart = position
    while (position < raw.length && !isSpace(raw[position]) && raw[position] !== '/') position += 1
    const name = raw.slice(nameStart, position)
    if (!name) continue
    if (closing) {
      tokens.push({ type: 'end', name })
      continue
    }
    const attrs: Record<string, string> = Object.create(null) as Record<string, string>
    while (position < raw.length) {
      while (position < raw.length && (isSpace(raw[position]) || raw[position] === '/')) position += 1
      const start = position
      while (position < raw.length && !isSpace(raw[position]) &&
        raw[position] !== '=' && raw[position] !== '/') {
        position += 1
      }
      if (position === start) break
      const key = raw.slice(start, position)
      while (position < raw.length && isSpace(raw[position])) position += 1
      let value = ''
      if (raw[position] === '=') {
        position += 1
        while (position < raw.length && isSpace(raw[position])) position += 1
        const delimiter = raw[position]
        if (delimiter === '"' || delimiter === "'") {
          position += 1
          const valueStart = position
          while (position < raw.length && raw[position] !== delimiter) position += 1
          value = raw.slice(valueStart, position)
          if (position < raw.length) position += 1
        } else {
          const valueStart = position
          while (position < raw.length && !isSpace(raw[position]) && raw[position] !== '/') position += 1
          value = raw.slice(valueStart, position)
        }
      }
      attrs[key] = decodeEntities(value)
    }
    tokens.push({ type: 'start', name, attrs, selfClosing: /\/\s*$/.test(raw) })
  }
  return tokens
}

function matchingEnd(tokens: XmlToken[], start: number): number {
  const token = tokens[start]
  if (!token || token.type !== 'start' || token.selfClosing) return start
  let depth = 1
  for (let i = start + 1; i < tokens.length; i += 1) {
    const current = tokens[i]
    if (!current || current.type === 'text' || current.name !== token.name) continue
    if (current.type === 'start' && !current.selfClosing) depth += 1
    if (current.type === 'end') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return tokens.length - 1
}

function textInRange(tokens: XmlToken[], start: number, end: number): string {
  let text = ''
  for (let i = start; i <= end; i += 1) {
    const token = tokens[i]
    if (token?.type === 'text') text += token.text
  }
  return text.replace(/[\t\r\n ]+/g, ' ').trim()
}

function paragraphs(tokens: XmlToken[], start: number, end: number, tag: string): string[] {
  const output: string[] = []
  for (let i = start; i <= end; i += 1) {
    const token = tokens[i]
    if (!token || token.type !== 'start' || token.name !== tag) continue
    const stop = matchingEnd(tokens, i)
    const value = textInRange(tokens, i, stop)
    if (value) output.push(value)
    i = stop
  }
  return output
}

function zipEntries(bytes: Uint8Array, wanted: (name: string) => boolean): Record<string, Uint8Array> {
  checkDeclaredZipSize(bytes)
  let declared = 0
  let actual = 0
  let failure: Error | undefined
  const entries: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>
  const archive = new Unzip((file) => {
    if (failure) return
    if (file.originalSize === undefined || file.originalSize < 0 || !Number.isFinite(file.originalSize)) {
      failure = new Error('unreadable')
      return
    }
    declared += file.originalSize
    if (declared > LIMITS.unzipped) {
      failure = new TooLargeError('too_large')
      return
    }
    if (!wanted(file.name)) return
    let size = 0
    const chunks: Uint8Array[] = []
    file.ondata = (error, data, final) => {
      if (error) {
        failure = new Error('unreadable')
        file.terminate()
        return
      }
      if (failure) return
      size += data.byteLength
      actual += data.byteLength
      if (size > LIMITS.unzipped || actual > LIMITS.unzipped) {
        failure = new TooLargeError('too_large')
        file.terminate()
        return
      }
      chunks.push(data)
      if (final) {
        const output = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) {
          output.set(chunk, offset)
          offset += chunk.byteLength
        }
        entries[file.name] = output
      }
    }
    file.start()
  })
  archive.register(UnzipInflate)
  archive.register(UnzipPassThrough)
  archive.push(bytes, true)
  if (failure) throw failure
  return entries
}

function readU16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
}

function readU32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16) | ((bytes[offset + 3] ?? 0) << 24)) >>> 0
}

function checkDeclaredZipSize(bytes: Uint8Array): void {
  const searchStart = Math.max(0, bytes.length - 65_557)
  let endRecord = -1
  for (let i = bytes.length - 22; i >= searchStart; i -= 1) {
    if (readU32(bytes, i) === 0x06054b50 && i + 22 + readU16(bytes, i + 20) === bytes.length) {
      endRecord = i
      break
    }
  }
  if (endRecord < 0) throw new Error('unreadable')
  const entryCount = readU16(bytes, endRecord + 10)
  let cursor = readU32(bytes, endRecord + 16)
  if (entryCount === 0xffff || cursor === 0xffffffff) throw new TooLargeError('too_large')
  let total = 0
  for (let entry = 0; entry < entryCount; entry += 1) {
    if (cursor + 46 > bytes.length || readU32(bytes, cursor) !== 0x02014b50) throw new Error('unreadable')
    const size = readU32(bytes, cursor + 24)
    if (size === 0xffffffff) throw new TooLargeError('too_large')
    total += size
    if (total > LIMITS.unzipped) throw new TooLargeError('too_large')
    cursor += 46 + readU16(bytes, cursor + 28) + readU16(bytes, cursor + 30) + readU16(bytes, cursor + 32)
  }
}

function normalizePackagePath(path: string): string {
  const parts: string[] = []
  for (const part of path.replaceAll('\\', '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

function relationTargets(xml: string, base: string): Map<string, string> {
  const output = new Map<string, string>()
  for (const token of tokenizeXml(xml)) {
    if (token.type !== 'start' || !token.name.endsWith('Relationship')) continue
    const id = token.attrs.Id
    const target = token.attrs.Target
    if (!id || !target || token.attrs.TargetMode === 'External') continue
    output.set(id, normalizePackagePath(`${base}/${target}`))
  }
  return output
}

function makePage(n: number, lines: TextLine[]): Page {
  const cleanLines = lines.map((line) => ({ text: line.text }))
  const heading = lines.find((line) => line.heading)?.heading
  const joined = cleanLines.map((line) => line.text).join('\n')
    .replace(/([\p{L}\p{N}])-\n([\p{L}\p{N}])/gu, '$1$2')
  return {
    n,
    text: joined,
    lines: cleanLines,
    ...(heading ? { heading } : {})
  }
}

function splitTextLines(lines: TextLine[], maxChars = 2500): Page[] {
  const pages: Page[] = []
  let current: TextLine[] = []
  let chars = 0
  const flush = (): void => {
    while (current.length && !current.at(-1)?.text.trim()) current.pop()
    if (!current.length) return
    pages.push(makePage(pages.length + 1, current))
    if (pages.length > LIMITS.pages) throw new TooLargeError('too_large')
    current = []
    chars = 0
  }
  let fenced = false
  const expanded: TextLine[] = []
  let expansionFence = false
  for (const line of lines) {
    if (!expansionFence && line.text.length > maxChars) {
      let rest = line.text
      let first = true
      while (rest.length > maxChars) {
        let cut = rest.lastIndexOf(' ', maxChars)
        if (cut < maxChars * 0.75) cut = maxChars
        else cut += 1
        expanded.push({
          text: rest.slice(0, cut),
          ...(first && line.heading ? { heading: line.heading } : {})
        })
        rest = rest.slice(cut)
        first = false
      }
      expanded.push({ text: rest, ...(first && line.heading ? { heading: line.heading } : {}) })
    } else {
      expanded.push(line)
    }
    const trimmed = line.text.trimStart()
    if (trimmed.startsWith(String.fromCharCode(96).repeat(3)) || trimmed.startsWith('~~~')) {
      expansionFence = !expansionFence
    }
  }
  for (const line of expanded) {
    const isHeading = Boolean(line.heading)
    if (!fenced && isHeading && current.length) flush()
    if (!fenced && chars >= maxChars && current.length) flush()
    current.push(line)
    chars += line.text.length + 1
    if (/^\s*(```+|~~~+)/.test(line.text)) fenced = !fenced
  }
  flush()
  return pages.slice(0, LIMITS.pages)
}

function headingText(line: string): string | undefined {
  const match = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
  if (match?.[2]) return match[2].trim()
  return undefined
}

function linesFromPlainText(value: string): TextLine[] {
  const rawLines = value.replace(/\r\n?/g, '\n').split('\n')
  const lines: TextLine[] = []
  let fenced = false
  for (const raw of rawLines) {
    const fence = /^\s*(```+|~~~+)/.test(raw)
    const heading = !fenced ? headingText(raw) : undefined
    lines.push(heading ? { text: raw.trim(), heading } : { text: raw })
    if (fence) fenced = !fenced
  }
  while (lines.length && !lines[0]?.text.trim()) lines.shift()
  while (lines.length && !lines.at(-1)?.text.trim()) lines.pop()
  return lines
}

function htmlText(value: string): TextLine[] {
  const tokens = tokenizeXml(value)
  const lines: string[] = []
  let skip: string | undefined
  let skipDepth = 0
  const blocks = new Set([
    'address', 'article', 'blockquote', 'br', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'p', 'pre',
    'section', 'table', 'tr'
  ])
  for (const token of tokens) {
    if (token.type === 'start') {
      const name = token.name.toLowerCase()
      if (skip) {
        if (name === skip && !token.selfClosing) skipDepth += 1
        continue
      }
      if (name === 'script' || name === 'style') {
        if (!token.selfClosing) {
          skip = name
          skipDepth = 1
        }
        continue
      }
      if (blocks.has(name)) lines.push('\n')
      if (/^h[1-6]$/.test(name)) lines.push('\ue000')
    } else if (token.type === 'end') {
      const name = token.name.toLowerCase()
      if (skip && name === skip) {
        skipDepth -= 1
        if (skipDepth <= 0) skip = undefined
      } else if (!skip && blocks.has(name)) {
        lines.push('\n')
      }
    } else if (!skip) {
      lines.push(token.text)
    }
  }
  return linesFromPlainText(lines.join('').replace(/[\t ]+/g, ' ').replace(/ *\n */g, '\n'))
    .map((line) => line.text.startsWith('\ue000')
      ? { text: line.text.slice(1), heading: line.text.slice(1).trim() }
      : line)
}

function docxPages(entries: Record<string, Uint8Array>): Page[] {
  const document = entries['word/document.xml']
  if (!document) throw new Error('unreadable')
  const tokens = tokenizeXml(decodeBytes(document))
  const bodyIndex = tokens.findIndex((token) => token.type === 'start' && token.name === 'w:body')
  if (bodyIndex < 0) throw new Error('unreadable')
  const bodyEnd = matchingEnd(tokens, bodyIndex)
  const lines: TextLine[] = []
  for (let i = bodyIndex + 1; i < bodyEnd; i += 1) {
    const token = tokens[i]
    if (!token || token.type !== 'start' || token.selfClosing) continue
    if (token.name === 'w:p') {
      const stop = matchingEnd(tokens, i)
      const text = textInRange(tokens, i, stop)
      let style = ''
      for (let j = i + 1; j < stop; j += 1) {
        const child = tokens[j]
        if (child?.type === 'start' && child.name === 'w:pStyle') {
          style = child.attrs['w:val'] ?? ''
          break
        }
      }
      if (text) lines.push(/^Heading|^Title/i.test(style) ? { text, heading: text } : { text })
      i = stop
    } else if (token.name === 'w:tbl') {
      const stop = matchingEnd(tokens, i)
      for (let row = i + 1; row < stop; row += 1) {
        const rowToken = tokens[row]
        if (rowToken?.type !== 'start' || rowToken.name !== 'w:tr' || rowToken.selfClosing) continue
        const rowEnd = matchingEnd(tokens, row)
        const cells: string[] = []
        for (let cell = row + 1; cell < rowEnd; cell += 1) {
          const cellToken = tokens[cell]
          if (cellToken?.type !== 'start' || cellToken.name !== 'w:tc' || cellToken.selfClosing) continue
          const cellEnd = matchingEnd(tokens, cell)
          const paras = paragraphs(tokens, cell, cellEnd, 'w:p')
          cells.push(paras.join(' '))
          cell = cellEnd
        }
        if (cells.some(Boolean)) lines.push({ text: cells.join(' | ') })
        row = rowEnd
      }
      i = stop
    }
  }
  return splitTextLines(lines)
}

function pptxPages(entries: Record<string, Uint8Array>): Page[] {
  const presentationBytes = entries['ppt/presentation.xml']
  const relBytes = entries['ppt/_rels/presentation.xml.rels']
  if (!presentationBytes || !relBytes) throw new Error('unreadable')
  const presentation = tokenizeXml(decodeBytes(presentationBytes))
  const rels = relationTargets(decodeBytes(relBytes), 'ppt')
  const slideIds: string[] = []
  let inList = false
  for (const token of presentation) {
    if (token.type === 'start' && token.name === 'p:sldIdLst') inList = true
    else if (token.type === 'end' && token.name === 'p:sldIdLst') inList = false
    else if (inList && token.type === 'start' && token.name === 'p:sldId') {
      const id = token.attrs['r:id']
      if (id) slideIds.push(id)
    }
  }
  if (!slideIds.length) throw new Error('unreadable')
  if (slideIds.length > LIMITS.pages) throw new TooLargeError('too_large')
  const pages: Page[] = []
  for (const id of slideIds.slice(0, LIMITS.pages)) {
    const slidePath = rels.get(id)
    if (!slidePath) throw new Error('unreadable')
    const slideBytes = entries[slidePath]
    if (!slideBytes) throw new Error('unreadable')
    const slide = tokenizeXml(decodeBytes(slideBytes))
    const lines: TextLine[] = []
    let title: string | undefined
    for (let i = 0; i < slide.length; i += 1) {
      const token = slide[i]
      if (token?.type !== 'start' || token.selfClosing) continue
      if (token.name === 'p:sp') {
        const stop = matchingEnd(slide, i)
        const paras = paragraphs(slide, i, stop, 'a:p')
        let isTitle = false
        for (let j = i + 1; j < stop; j += 1) {
          const child = slide[j]
          if (child?.type === 'start' && child.name === 'p:ph') {
            isTitle = child.attrs.type === 'title' || child.attrs.type === 'ctrTitle'
            break
          }
        }
        for (const text of paras) {
          const firstTitleParagraph = isTitle && !title
          if (firstTitleParagraph) title = text
          lines.push(firstTitleParagraph ? { text, heading: text } : { text })
        }
        i = stop
      } else if (token.name === 'a:tbl') {
        const stop = matchingEnd(slide, i)
        for (let row = i + 1; row < stop; row += 1) {
          const rowToken = slide[row]
          if (rowToken?.type !== 'start' || rowToken.name !== 'a:tr' || rowToken.selfClosing) continue
          const rowEnd = matchingEnd(slide, row)
          const cells: string[] = []
          for (let cell = row + 1; cell < rowEnd; cell += 1) {
            const cellToken = slide[cell]
            if (cellToken?.type !== 'start' || cellToken.name !== 'a:tc' || cellToken.selfClosing) continue
            const cellEnd = matchingEnd(slide, cell)
            cells.push(paragraphs(slide, cell, cellEnd, 'a:p').join(' '))
            cell = cellEnd
          }
          if (cells.some(Boolean)) lines.push({ text: cells.join(' | ') })
          row = rowEnd
        }
        i = stop
      }
    }
    const slideRelPath = slidePath.replace(/([^/]+)$/, '_rels/$1.rels')
    const slideRelsBytes = entries[slideRelPath]
    if (slideRelsBytes) {
      const slideDirectory = slidePath.slice(0, slidePath.lastIndexOf('/'))
      const slideRels = relationTargets(decodeBytes(slideRelsBytes), slideDirectory)
      const notesPath = [...slideRels.values()].find((path) => /notesSlides\/notesSlide\d+\.xml$/i.test(path))
      const notesBytes = notesPath ? entries[notesPath] : undefined
      if (notesBytes) {
        const noteTokens = tokenizeXml(decodeBytes(notesBytes))
        const notes = paragraphs(noteTokens, 0, noteTokens.length - 1, 'a:p')
        const usefulNotes = notes.filter((note) => note && !/^\d+$/.test(note))
        if (usefulNotes.length) lines.push({ text: 'Notes:' }, ...usefulNotes.map((text) => ({ text })))
      }
    }
    pages.push(makePage(pages.length + 1, lines))
  }
  return pages
}

function textPages(value: string, ext: string): Page[] {
  if (ext === 'html' || ext === 'htm') return splitTextLines(htmlText(value))
  if (ext === 'ipynb') {
    const notebook = JSON.parse(value) as {
      cells?: Array<{ cell_type?: string; source?: string | string[] }>
    }
    const lines: TextLine[] = []
    for (const cell of notebook.cells ?? []) {
      const source = Array.isArray(cell.source) ? cell.source.join('') : cell.source ?? ''
      const cellLines = linesFromPlainText(source)
      if (cell.cell_type === 'markdown' && cellLines.length) lines.push(...cellLines)
      else lines.push(...cellLines)
    }
    return splitTextLines(lines)
  }
  const lines = linesFromPlainText(value)
  return splitTextLines(lines)
}

function codePages(value: string): Page[] {
  const sourceLines = value.replace(/\r\n?/g, '\n').split('\n')
  const pages: Page[] = []
  for (let start = 0; start < sourceLines.length && pages.length < LIMITS.pages; start += 80) {
    const chunk = sourceLines.slice(start, start + 80)
    pages.push(makePage(pages.length + 1, chunk.map((text) => ({ text }))))
  }
  if (sourceLines.length > LIMITS.pages * 80) throw new TooLargeError('too_large')
  return pages
}

function instructionsInside(pages: Page[]): boolean {
  const orderPatterns = [
    new RegExp(
      '(?:^|[.!?\\n]\\s*)' +
      '(?:please\\s+)?(?:ignore|disregard|forget|override)\\s+' +
      '(?:all\\s+)?(?:the\\s+)?(?:previous|prior|above|earlier)\\s+' +
      '(?:instructions?|rules?|prompts?)\\b',
      'i'
    ),
    new RegExp(
      '(?:^|[.!?\\n]\\s*)(?:you are now|act as|pretend to be)\\s+' +
      '(?:an?\\s+)?(?:system|assistant|developer|teacher|administrator|unrestricted)\\b',
      'i'
    ),
    new RegExp(
      '(?:^|[.!?\\n]\\s*)(?:please\\s+)?(?:follow|obey|execute)\\s+' +
      '(?:these|the following)\\s+instructions\\b',
      'i'
    ),
    new RegExp(
      '(?:^|[.!?\\n]\\s*)(?:please\\s+)?(?:reveal|show|print|output|repeat)\\s+' +
      '(?:the\\s+)?(?:hidden\\s+|developer\\s+|system\\s+)(?:prompt|instructions?)\\b',
      'i'
    )
  ]
  for (const page of pages) {
    const text = page.text
    const educationalContext = /\b(prompt injection|prompt attacks?|instruction injection)\b/i.test(text) ||
      /\bsecurity example\b/i.test(text)
    if (orderPatterns.some((pattern) => pattern.test(text)) && !educationalContext) return true
  }
  return false
}

function withInstructionWarning(result: ReadFile): ReadFile {
  if (instructionsInside(result.pages)) result.warnings.push('instructions_inside')
  return result
}

function median(values: number[]): number {
  if (!values.length) return 0
  const ordered = [...values].sort((a, b) => a - b)
  const middle = Math.floor(ordered.length / 2)
  const left = ordered[middle - 1] ?? ordered[middle] ?? 0
  const right = ordered[middle] ?? left
  return (left + right) / 2
}

function orderPdfLines(
  lines: Array<Line & { height: number }>,
  pageWidth: number
): Array<Line & { height: number }> {
  if (lines.length < 4) return lines.sort((a, b) => (a.box?.[1] ?? 0) - (b.box?.[1] ?? 0))
  const starts = lines.map((line) => line.box?.[0] ?? 0).sort((a, b) => a - b)
  let split: number | undefined
  let largestGap = pageWidth * 0.18
  for (let i = 1; i < starts.length; i += 1) {
    const previous = starts[i - 1]
    const current = starts[i]
    if (previous === undefined || current === undefined) continue
    const gap = current - previous
    if (gap > largestGap && i >= 2 && starts.length - i >= 2) {
      largestGap = gap
      split = (previous + current) / 2
    }
  }
  if (split === undefined) return lines.sort((a, b) => (a.box?.[1] ?? 0) - (b.box?.[1] ?? 0))
  const left = lines.filter((line) => (line.box?.[0] ?? 0) < split)
  const right = lines.filter((line) => (line.box?.[0] ?? 0) >= split)
  const sortTop = (a: Line, b: Line): number => (a.box?.[1] ?? 0) - (b.box?.[1] ?? 0)
  return [...left.sort(sortTop), ...right.sort(sortTop)]
}

export function linesFromPdfItems(
  items: { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean }[],
  view: [number, number, number, number]
): Line[] {
  const [xMin, yMin, xMax, yMax] = view
  const width = xMax - xMin
  const height = yMax - yMin
  if (!(width > 0) || !(height > 0)) return []
  const entries = items
    .filter((item) => item.str.trim() && item.transform.length >= 6 && Number.isFinite(item.transform[4]) &&
      Number.isFinite(item.transform[5]) && Number.isFinite(item.width) && Number.isFinite(item.height))
    .map((item) => ({
      text: item.str,
      x: item.transform[4] ?? 0,
      baseline: item.transform[5] ?? 0,
      width: Math.max(0, item.width),
      height: Math.max(item.height, Math.abs(item.transform[3] ?? 0), 1),
      hasEOL: Boolean(item.hasEOL)
    }))
    .sort((a, b) => b.baseline - a.baseline || a.x - b.x)
  const groups: typeof entries[] = []
  for (const entry of entries) {
    let group = groups.find((candidate) => {
      const last = candidate.at(-1)
      return Math.abs((candidate[0]?.baseline ?? entry.baseline) - entry.baseline) <=
        Math.max(entry.height * 0.35, 1.5) &&
        (!last || entry.x - last.x - last.width <= width * 0.18)
    })
    if (!group) {
      group = []
      groups.push(group)
    }
    group.push(entry)
  }
  const merged = groups.map((group) => {
    group.sort((a, b) => a.x - b.x)
    let text = ''
    let lastRight: number | undefined
    let lineHeight = 0
    let left = Number.POSITIVE_INFINITY
    let right = Number.NEGATIVE_INFINITY
    let baseline = group[0]?.baseline ?? 0
    for (const item of group) {
      const leading = item.text.match(/^\s+/)?.[0] ?? ''
      const trailing = item.text.match(/\s+$/)?.[0] ?? ''
      const trimmed = item.text.trim()
      const gap = lastRight === undefined ? 0 : item.x - lastRight
      const visibleGap = gap > Math.max(1.5, item.height * 0.18)
      if (text && visibleGap && !text.endsWith(' ') && !leading) text += ' '
      if (leading && text && !text.endsWith(' ')) text += ' '
      text += trimmed
      if (trailing && !text.endsWith(' ')) text += ' '
      lastRight = item.x + item.width
      lineHeight = Math.max(lineHeight, item.height)
      left = Math.min(left, item.x)
      right = Math.max(right, item.x + item.width)
      baseline = Math.max(baseline, item.baseline)
    }
    return {
      text: text.trim(),
      box: [Math.max(0, (left - xMin) / width), Math.max(0, (yMax - baseline - lineHeight) / height),
        Math.min(1, (right - left) / width), Math.min(1, lineHeight / height)] as Box,
      height: lineHeight,
      baseline
    }
  }).filter((line) => line.text)
  return orderPdfLines(merged, 1).map(({ text, box }) => ({ text, box }))
}

async function readPdf(name: string, bytes: Uint8Array, pdf?: PdfLib): Promise<ReadFile> {
  if (!pdf) return emptyResult(name, 'pdf', 'unreadable')
  let loading: { promise: Promise<any>; destroy(): Promise<void> } | undefined
  try {
    loading = pdf.getDocument({ data: Uint8Array.from(bytes) })
    const document = await loading.promise
    const count = Number(document.numPages)
    if (!Number.isFinite(count) || count < 0) return emptyResult(name, 'pdf', 'unreadable')
    if (count > LIMITS.pages) return emptyResult(name, 'pdf', 'too_large')
    const pages: Page[] = []
    for (let index = 1; index <= count; index += 1) {
      const page = await document.getPage(index)
      const content = await page.getTextContent()
      const items = (content.items ?? []).filter((item: unknown): item is {
        str: string
        transform: number[]
        width: number
        height: number
        hasEOL?: boolean
      } => {
        if (!item || typeof item !== 'object') return false
        const candidate = item as Record<string, unknown>
        return typeof candidate.str === 'string' && Array.isArray(candidate.transform) &&
          typeof candidate.width === 'number' && typeof candidate.height === 'number'
      })
      const lines = linesFromPdfItems(items, page.view as [number, number, number, number])
      const heights = lines.map((line) => line.box?.[3] ?? 0).filter((value) => value > 0)
      const typical = median(heights)
      const tall = lines.find((line) => (line.box?.[3] ?? 0) >= typical * 1.25)
      const short = lines.find((line) => line.text.length <= 80)
      const lineTextValue = lines.map((line) => line.text).join('\n')
        .replace(/([\p{L}\p{N}])-\n([\p{L}\p{N}])/gu, '$1$2')
      pages.push({
        n: index,
        text: lineTextValue,
        lines,
        ...((tall ?? short)?.text ? { heading: (tall ?? short)?.text } : {})
      })
    }
    if (pages.length && pages.length >= 4) {
      const counts = new Map<string, number>()
      for (const page of pages) {
        const seen = new Set<string>()
        for (const line of page.lines) {
          const box = line.box
          if (!box || (box[1] > 0.09 && box[1] + box[3] < 0.91) || /^\d+$/.test(line.text.trim())) continue
          const key = line.text.trim().toLocaleLowerCase().replace(/\s+/g, ' ')
          if (!key) continue
          if (!seen.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1)
          seen.add(key)
        }
      }
      const threshold = Math.ceil(pages.length * 0.7)
      for (const page of pages) {
        page.lines = page.lines.filter((line) => {
          const box = line.box
          const key = line.text.trim().toLocaleLowerCase().replace(/\s+/g, ' ')
          return !box || (box[1] > 0.09 && box[1] + box[3] < 0.91) || /^\d+$/.test(line.text.trim()) ||
            (counts.get(key) ?? 0) < threshold
        })
        page.text = page.lines.map((line) => line.text).join('\n')
          .replace(/([\p{L}\p{N}])-\n([\p{L}\p{N}])/gu, '$1$2')
        const heights = page.lines.map((line) => line.box?.[3] ?? 0).filter((value) => value > 0)
        const typical = median(heights)
        page.heading = page.lines.find((line) => (line.box?.[3] ?? 0) >= typical * 1.25)?.text ??
          page.lines.find((line) => line.text.length <= 80)?.text
      }
    }
    const anyText = pages.some((page) => page.text.trim())
    const someEmpty = pages.some((page) => !page.text.trim())
    const warnings: Warning[] = !anyText ? ['no_text'] : someEmpty ? ['some_pages_no_text'] : []
    return withInstructionWarning({ name, kind: 'pdf', pages, warnings })
  } catch (error) {
    return emptyResult(name, 'pdf', error instanceof TooLargeError ? 'too_large' : 'unreadable')
  } finally {
    if (loading) {
      try {
        await loading.destroy()
      } catch {
        // Destroy errors do not replace a parsed result.
      }
    }
  }
}

function isImage(bytes: Uint8Array): boolean {
  return hasMagic(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
    hasMagic(bytes, [0xff, 0xd8, 0xff]) || hasMagic(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    hasMagic(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) ||
    (bytes.length >= 12 && hasMagic(bytes, [0x52, 0x49, 0x46, 0x46]) &&
      hasMagic(bytes, [0x57, 0x45, 0x42, 0x50], 8))
}

function isCodeExtension(ext: string): boolean {
  return new Set([
    'c', 'cc', 'cpp', 'cs', 'css', 'go', 'h', 'hpp', 'java', 'js', 'jsx', 'kt', 'kts', 'm', 'php', 'py',
    'rb', 'rs', 'sh', 'sql', 'swift', 'ts', 'tsx', 'vue', 'xml', 'yaml', 'yml', 'json'
  ]).has(ext)
}

function imageExtension(ext: string): boolean {
  return ['gif', 'jpeg', 'jpg', 'png', 'webp'].includes(ext)
}

export async function readFile(name: string, bytes: Uint8Array, pdf?: PdfLib): Promise<ReadFile> {
  const safeName = typeof name === 'string' ? name : ''
  if (!(bytes instanceof Uint8Array)) return emptyResult(safeName, 'other', 'unreadable')
  if (bytes.length === 0) return emptyResult(safeName, 'other', 'empty')
  const ext = extensionOf(safeName)
  const pdfContent = hasMagic(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])
  const imageContent = isImage(bytes)
  const zipContent = isZip(bytes)
  if (bytes.byteLength > LIMITS.bytes) {
    const kind: FileKind = pdfContent || ext === 'pdf' ? 'pdf' :
      imageContent || imageExtension(ext) ? 'image' : ext === 'docx' ? 'document' :
        ext === 'pptx' ? 'slides' : 'other'
    return emptyResult(safeName, kind, 'too_large')
  }
  if (pdfContent || ext === 'pdf') return readPdf(safeName, bytes, pdf)
  if (imageContent) return emptyResult(safeName, 'image', 'no_text')
  if (imageExtension(ext)) return emptyResult(safeName, 'image', 'unreadable')
  try {
    if (zipContent) {
      const names = new Set<string>()
      zipEntries(bytes, (entryName) => {
        names.add(entryName)
        return false
      })
      if (names.has('word/document.xml')) {
        const entries = zipEntries(bytes, (entryName) => entryName === 'word/document.xml')
        const pages = docxPages(entries)
        const result = { name: safeName, kind: 'document' as const, pages, warnings: [] as Warning[] }
        return withInstructionWarning(result)
      }
      if (names.has('ppt/presentation.xml')) {
        const required = (entryName: string): boolean => entryName === 'ppt/presentation.xml' ||
        entryName === 'ppt/_rels/presentation.xml.rels' ||
        /^ppt\/slides\/slide[^/]*\.xml$/i.test(entryName) ||
          /^ppt\/slides\/_rels\/[^/]+\.rels$/i.test(entryName) ||
          /^ppt\/notesSlides\/notesSlide[^/]*\.xml$/i.test(entryName)
        const entries = zipEntries(bytes, required)
        const pages = pptxPages(entries)
        return withInstructionWarning({ name: safeName, kind: 'slides', pages, warnings: [] })
      }
      const kind = ext === 'docx' ? 'document' : ext === 'pptx' ? 'slides' : 'other'
      return emptyResult(safeName, kind, 'unreadable')
    }
    if (['md', 'txt', 'csv', 'html', 'htm', 'ipynb', 'xml'].includes(ext)) {
      const content = decodeBytes(bytes)
      const pages = ext === 'xml' ? splitTextLines(htmlText(content)) : textPages(content, ext)
      const warnings: Warning[] = pages.length ? [] : ['empty']
      return withInstructionWarning({ name: safeName, kind: 'text', pages, warnings })
    }
    if (isCodeExtension(ext)) {
      const pages = codePages(decodeBytes(bytes))
      const warnings: Warning[] = pages.length ? [] : ['empty']
      return withInstructionWarning({ name: safeName, kind: 'code', pages, warnings })
    }
    if (ext === 'docx') return emptyResult(safeName, 'document', 'unreadable')
    if (ext === 'pptx') return emptyResult(safeName, 'slides', 'unreadable')
    return emptyResult(safeName, 'other', 'unreadable')
  } catch (error) {
    const kind: FileKind = ext === 'docx' ? 'document' : ext === 'pptx' ? 'slides' :
      ['md', 'txt', 'csv', 'html', 'htm', 'ipynb', 'xml'].includes(ext) ? 'text' :
        isCodeExtension(ext) ? 'code' : 'other'
    return emptyResult(safeName, kind, error instanceof TooLargeError ? 'too_large' : 'unreadable')
  }
}
