/** What a file becomes once it has been read. Shared by the server and the screen. */

/** Left, top, width, height as fractions of the page, so it works at any zoom. */
export type Box = [number, number, number, number]
export type Line = { text: string; box?: Box; /** Seconds into a recording. */ at?: number }
export type Page = { n: number; text: string; lines: Line[]; heading?: string }

export type FileKind = 'pdf' | 'slides' | 'document' | 'text' | 'code' | 'image' | 'recording' | 'other'
export type Warning =
  | 'no_text' // pictures of text: nothing could be read
  | 'some_pages_no_text'
  | 'empty'
  | 'unreadable' // damaged, locked or an unknown format
  | 'too_large'
  | 'instructions_inside' // text that tries to give the teacher orders
  | 'no_speech' // a recording in which nobody could be heard

/** A recording that is written into text on the student's computer, piece by piece. */
export type Recording = {
  path: string
  /** Its length, once it was opened. */
  seconds?: number
  /** Everything before this second is written. */
  upTo: number
  state: 'waiting' | 'stopped' | 'failed' | 'done'
  why?: string
}
/** `id`: a recording has one from the start, before it has any words. */
export type ReadFile = { name: string; kind: FileKind; pages: Page[]; warnings: Warning[]; id?: string; recording?: Recording }

/** A recording has no pages, so each few minutes count as one. */
const PAGE_SECONDS = 180

/** 1390 is 23:10. */
export function clock(seconds: number): string {
  const s = Math.floor(seconds)
  const [h, m, rest] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, String(s % 60).padStart(2, '0')]
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`
}

/** Where something is, in words a student can use: the page of a file, the time in a recording. */
export const place = (s: { page: number; at?: number | undefined }) => (s.at === undefined ? `page ${s.page}` : clock(s.at))

/** Spoken lines as pages. */
export function spokenPages(lines: readonly Line[]): Page[] {
  const parts = Map.groupBy(lines, (l) => Math.floor((l.at ?? 0) / PAGE_SECONDS) + 1)
  return [...parts].sort(([a], [b]) => a - b).map(([n, said]) => ({ n, text: said.map((l) => l.text).join('\n'), lines: said, heading: clock((n - 1) * PAGE_SECONDS) }))
}
