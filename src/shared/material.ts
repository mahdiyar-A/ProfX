/** What a file becomes once it has been read. Shared by the server and the screen. */

/** Left, top, width, height as fractions of the page, so it works at any zoom. */
export type Box = [number, number, number, number]
export type Line = { text: string; box?: Box }
export type Page = { n: number; text: string; lines: Line[]; heading?: string }

export type FileKind = 'pdf' | 'slides' | 'document' | 'text' | 'code' | 'image' | 'other'
export type Warning =
  | 'no_text' // pictures of text: nothing could be read
  | 'some_pages_no_text'
  | 'empty'
  | 'unreadable' // damaged, locked or an unknown format
  | 'too_large'
  | 'instructions_inside' // text that tries to give the teacher orders

export type ReadFile = { name: string; kind: FileKind; pages: Page[]; warnings: Warning[] }
