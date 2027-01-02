/**
 * Sums up a pile of files by code alone: what each file is, its outline, its main terms and what the files share.
 * The chat model reads this first and then opens only the pages it needs.
 */
import type { Page, ReadFile, Warning } from '../shared/material.ts'

export type Role = 'syllabus' | 'past exam' | 'assignment' | 'notes' | 'slides' | 'reading' | 'recording' | 'code' | 'unknown'
export type Term = { term: string; count: number; pages: number[] }
export type FileDigest = {
  name: string
  role: Role
  pages: number
  words: number
  outline: { page: number; title: string }[]
  terms: Term[]
  warnings: Warning[]
}
export type SharedTerm = { term: string; files: string[]; count: number }
export type Digest = { files: FileDigest[]; shared: SharedTerm[]; order: string[]; words: number }

const COMMON = new Set(
  `a about above after again all also am an and any are as at be because been before being below between both but by
  can could did do does doing done down during each either else etc even every few first for from further get give given go
  had has have having he her here hers him his how however i if in into is it its itself just know last less let like
  made make many may me might more most much must my need new next no nor not now of off often on once one only or other our
  out over own part per page please put rather same say second see seen set she should show since slide so some such take
  than that the their them then there these they thing this those three through thus to today too two under until up upon
  us use used using very via want was way we well were what when where whether which while who whom whose why will with
  within without would yes yet you your figure fig table chapter section lecture week example examples note notes
  copyright rights reserved university course instructor professor www http https com org edu pdf
  les des une est dans pour que qui sur avec par pas plus sont aux ces cette
  los las del una para con por como más son este esta entre`.split(/\s+/),
)

const WORD = /[\p{L}][\p{L}\p{N}'’-]*/gu

function words(text: string): string[] {
  return (text.match(WORD) ?? []).map((w) => w.toLowerCase().replace(/[’']s$/, '').replace(/['’-]+$/, ''))
}

/** Folds simple plurals so "packet" and "packets" count together. */
export function fold(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y'
  if (word.length > 4 && /(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1)
  return word
}

const plain = (w: string) => w.length > 2 && !COMMON.has(w)

/** Single words and two- or three-word phrases, with the pages they are on. */
function countTerms(pages: Page[]): Map<string, { count: number; pages: Set<number>; inTitles: number }> {
  const found = new Map<string, { count: number; pages: Set<number>; inTitles: number }>()
  const add = (term: string, page: number, title: boolean) => {
    const seen = found.get(term) ?? { count: 0, pages: new Set<number>(), inTitles: 0 }
    seen.count++
    seen.pages.add(page)
    if (title) seen.inTitles++
    found.set(term, seen)
  }
  for (const page of pages) {
    const title = new Set(words(page.heading ?? '').map(fold))
    for (const piece of page.text.split(/[\n.;:!?()[\]{}|•]+/)) {
      const list = words(piece).map(fold)
      list.forEach((word, i) => {
        if (!plain(word)) return
        add(word, page.n, title.has(word))
        const next = list[i + 1]
        if (!next || !plain(next)) return
        add(`${word} ${next}`, page.n, title.has(word) && title.has(next))
        const third = list[i + 2]
        if (third && plain(third)) add(`${word} ${next} ${third}`, page.n, title.has(word) && title.has(third))
      })
    }
  }
  return found
}

function topTerms(pages: Page[], limit: number): Term[] {
  const counts = countTerms(pages)
  const scored = [...counts]
    .filter(([term, c]) => c.count > 1 && (term.includes(' ') || c.pages.size < Math.max(4, pages.length * 0.8)))
    .map(([term, c]) => {
      const length = term.split(' ').length
      const score = c.count * Math.log2(1 + c.pages.size) * (1 + Math.min(c.inTitles, 4) / 2) * (1 + 0.6 * (length - 1))
      return { term, count: c.count, pages: [...c.pages], score }
    })
    .sort((a, b) => b.score - a.score || a.term.localeCompare(b.term))
  const picked: typeof scored = []
  for (const next of scored) {
    if (picked.length >= limit) break
    // A phrase already covers its own words unless a word is also used much more on its own.
    const covered = picked.some((p) => {
      const [long, short] = p.term.length > next.term.length ? [p, next] : [next, p]
      return ` ${long.term} `.includes(` ${short.term} `) && short.count < long.count * 2
    })
    if (!covered) picked.push(next)
  }
  return picked.map(({ term, count, pages: on }) => ({ term, count, pages: on.slice(0, 12) }))
}

const ROLES: [Role, RegExp, RegExp][] = [
  ['syllabus', /syllab|outline|course.?info/i, /(office hours|grading scheme|course outline|learning outcomes|grade distribution)/i],
  ['past exam', /exam|midterm|final|quiz|test\b/i, /(total marks|time allowed|closed.book|answer all questions|\[\d+ (marks|points)\]|student id)/i],
  ['assignment', /assign|homework|\bhw|\ba\d+\b|problem.?set|lab\b|worksheet|tutorial/i, /(due date|submit your|submission|hand in|problem \d+)/i],
  ['notes', /notes?|summary|review/i, /$^/],
]

export function guessRole(file: ReadFile): Role {
  if (file.kind === 'code') return 'code'
  // What is said in a lecture names exams and homework all the time.
  if (file.kind === 'recording') return 'recording'
  const base = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ')
  const start = file.pages.slice(0, 3).map((p) => p.text).join('\n').slice(0, 6000)
  let best: Role = 'unknown'
  let bestScore = 0
  for (const [role, inName, inText] of ROLES) {
    const score = (inName.test(base) ? 2 : 0) + (inText.test(start) ? 1.5 : 0)
    if (score > bestScore) [best, bestScore] = [role, score]
  }
  if (best !== 'unknown') return best
  if (file.kind === 'slides') return 'slides'
  const perPage = file.pages.reduce((sum, p) => sum + p.text.length, 0) / Math.max(1, file.pages.length)
  if (file.kind === 'pdf' && file.pages.length > 4 && perPage < 900) return 'slides'
  return file.pages.length > 4 ? 'reading' : 'unknown'
}

function outline(pages: Page[], limit: number): { page: number; title: string }[] {
  const all: { page: number; title: string }[] = []
  let last = ''
  for (const page of pages) {
    const title = page.heading?.replace(/\s+/g, ' ').trim().slice(0, 90)
    if (!title || title.length < 3) continue
    const key = title.toLowerCase().replace(/[\d().\s]+$/, '')
    if (key !== last) all.push({ page: page.n, title })
    last = key
  }
  if (all.length <= limit) return all
  // Too many: keep an even spread, so the end of a long file is not lost.
  const step = (all.length - 1) / (limit - 1)
  return Array.from({ length: limit }, (_, i) => all[Math.round(i * step)]!)
}

/** Chapter 2 before chapter 10, syllabus first, past exams last. */
export function readingOrder(files: { name: string; role: Role }[]): string[] {
  const place = (role: Role) => (role === 'syllabus' ? 0 : role === 'past exam' ? 4 : role === 'assignment' ? 3 : role === 'code' || role === 'unknown' ? 2 : 1)
  return [...files]
    .sort((a, b) => place(a.role) - place(b.role) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    .map((f) => f.name)
}

export function digest(files: ReadFile[]): Digest {
  const outlineSize = files.length > 20 ? 6 : files.length > 6 ? 12 : 30
  const termCount = files.length > 20 ? 6 : files.length > 6 ? 9 : 14
  const list: FileDigest[] = files.map((file) => ({
    name: file.name,
    role: guessRole(file),
    pages: file.pages.length,
    words: file.pages.reduce((sum, p) => sum + words(p.text).length, 0),
    outline: outline(file.pages, outlineSize),
    terms: topTerms(file.pages, termCount),
    warnings: file.warnings,
  }))

  const across = new Map<string, SharedTerm>()
  if (files.length > 1) {
    for (const file of files) {
      for (const { term, count } of topTerms(file.pages, 60)) {
        const seen = across.get(term) ?? { term, files: [], count: 0 }
        seen.files.push(file.name)
        seen.count += count
        across.set(term, seen)
      }
    }
  }
  const shared = [...across.values()]
    .filter((t) => t.files.length > 1)
    .sort((a, b) => b.files.length - a.files.length || b.count - a.count)
    .slice(0, 25)
  return { files: list, shared, order: readingOrder(list), words: list.reduce((sum, f) => sum + f.words, 0) }
}
