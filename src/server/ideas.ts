/** The map of a course: joins the same idea from several files, checks its quotes, links what depends on what, and ranks it. */
import { z } from 'zod'
import { Source } from '../shared/lesson.ts'
import type { Page, ReadFile } from '../shared/material.ts'
import { plain } from '../shared/words.ts'
import { fold, guessRole } from './digest.ts'
import { KINDS } from './teaching.ts'

export const IdeaInput = z.object({
  name: z.string().trim().min(1).max(80),
  also: z.array(z.string().trim().min(1).max(80)).max(8).default([]).describe('Other names used for the same idea'),
  kind: z.enum(KINDS).default('concept'),
  gist: z.string().trim().min(1).max(400).describe('What it is in one or two plain sentences'),
  needs: z.array(z.string().trim().min(1).max(80)).max(8).default([]).describe('Names of ideas to understand first'),
  quotes: z.array(Source).max(6).default([]),
  mistakes: z.array(z.object({ wrong: z.string().trim().min(1).max(200), fix: z.string().trim().min(1).max(300) })).max(5).default([]),
  conflict: z.string().max(400).optional().describe('How two files disagree about it'),
})
export type IdeaInput = z.infer<typeof IdeaInput>

export type Idea = {
  id: string
  name: string
  also: string[]
  kind: IdeaInput['kind']
  gist: string
  /** The same idea can belong to several courses, and what a student has shown counts in all of them. */
  courses: string[]
  needs: string[]
  quotes: Source[]
  mistakes: { wrong: string; fix: string }[]
  conflict?: string
  importance: { score: number; reasons: string[] }
  /** Importance inside each course. Older records only have the one above. */
  byCourse?: Record<string, Idea['importance']>
}

/** "The TCP handshakes" and "TCP handshake" are the same idea. */
export function keyOf(name: string): string {
  return plain(name)
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, ' ')
    .trim()
    .split(' ')
    // The last word always stays: "Vitamin A" is not "Vitamin".
    .filter((w, i, all) => i === all.length - 1 || !['the', 'a', 'an', 'of', 'and'].includes(w))
    .map(fold)
    .join('-')
    .slice(0, 60)
}

// ---------------------------------------------------------------- quotes

type Flat = { text: string; at: number[] }

/** Letters, digits and signs that carry meaning, with a way back to the original place. Survives line breaks, hyphenation and spacing. */
const flat = new WeakMap<object, Flat>()
/** Each page is prepared once, however many quotes are looked up in it. */
function flatPage(p: { text: string }): Flat {
  const known = flat.get(p) ?? flatten(p.text)
  flat.set(p, known)
  return known
}

function flatten(s: string): Flat {
  let text = ''
  const at: number[] = []
  for (let i = 0; i < s.length; ) {
    const ch = String.fromCodePoint(s.codePointAt(i)!)
    const before = s[i - 1] ?? ' '
    const after = s[i + ch.length] ?? ' '
    let kept = /[a-z0-9]/.test(ch) ? ch : ch === ' ' || ch === '\n' ? '' : plain(ch).replace(/[^\p{L}\p{M}\p{N}\p{Sm}*/^%-]/gu, '')
    // A hyphen inside or at the end of a word is only spelling. Before a number it is a minus sign.
    if (kept === '-' && !(/\d/.test(plain(after)) && !/[\p{L}\p{N}]/u.test(before))) kept = ''
    if (/[.,]/.test(ch) && /\p{Nd}/u.test(before) && /\p{Nd}/u.test(after)) kept = ch
    for (let k = 0; k < kept.length; k++) at.push(i)
    text += kept
    i += ch.length
  }
  return { text, at }
}

const grams = (s: string): Map<string, number> => {
  const m = new Map<string, number>()
  for (let i = 0; i + 3 <= s.length; i++) m.set(s.slice(i, i + 3), (m.get(s.slice(i, i + 3)) ?? 0) + 1)
  return m
}

function closest(needle: string, hay: string): { start: number; end: number; score: number } {
  const wanted = grams(needle)
  const total = needle.length - 2
  const size = needle.length
  let best = { start: 0, end: 0, score: 0 }
  const have = new Map<string, number>()
  let shared = 0
  const add = (g: string, by: 1 | -1) => {
    const want = wanted.get(g)
    if (!want) return
    const before = have.get(g) ?? 0
    have.set(g, before + by)
    if (by === 1 ? before < want : before <= want) shared += by
  }
  for (let i = 0; i + 3 <= hay.length; i++) {
    add(hay.slice(i, i + 3), 1)
    const out = i - (size - 2)
    if (out >= 0) add(hay.slice(out, out + 3), -1)
    const score = shared / total
    if (score > best.score) best = { start: Math.max(0, out + 1), end: Math.min(hay.length, i + 3), score }
  }
  return best
}

export type Found = { ok: true; source: Source } | { ok: false; why: string }

/** Is this really on that page? Returns the page's own words, never the model's version of them. */
export function checkQuote(quote: Source, files: readonly ReadFile[], relayed: ReadonlySet<string> = new Set()): Found {
  const file = files.find((f) => f.name === quote.file) ?? files.find((f) => f.name.toLowerCase() === quote.file.toLowerCase())
  if (!file) return { ok: false, why: `there is no file called "${quote.file}". Files: ${files.map((f) => f.name).slice(0, 8).join(', ') || 'none'}` }
  const page = file.pages.find((p) => p.n === quote.page)
  if (!page) return { ok: false, why: `"${file.name}" has no page ${quote.page}` }
  // read_material shows the time in front of each line, and it can come back inside the quote.
  const said = file.kind === 'recording' ? quote.text.replace(/\[(?:\d+:)?\d+:\d\d\]/g, ' ') : quote.text
  const needle = flatten(said).text
  if (needle.length < 3) return { ok: false, why: 'the quote has no words in it' }
  const origin = relayed.has(file.name)
  const on = (p: Page): Source | undefined => {
    const hay = flatPage(p)
    const exact = hay.text.indexOf(needle)
    if (exact >= 0) return { file: file.name, page: p.n, text: original(p.text, hay, exact, exact + needle.length), match: origin ? 'relayed' : 'exact', ...timeOf(p, hay.at[exact]!) }
    // Loose matching is slow and only believable near the page that was named.
    if (needle.length < 24 || Math.abs(p.n - page.n) > 2) return undefined
    const near = closest(needle, hay.text)
    // A changed number or a "not" changes the meaning, so those must be the same.
    if (near.score < 0.82) return undefined
    const real = original(p.text, hay, near.start, near.end)
    return sameFacts(said, real) ? { file: file.name, page: p.n, text: real, match: origin ? 'relayed' : 'close', ...timeOf(p, hay.at[near.start]!) } : undefined
  }
  const here = on(page)
  if (here) return { ok: true, source: here }
  const elsewhere = file.pages.filter((p) => p !== page).map(on).find((s) => s)
  if (elsewhere) return { ok: true, source: elsewhere }
  return { ok: false, why: `those words are not in "${file.name}". Copy them exactly from read_material, or leave the quote out` }
}

/** When the line at this letter of the page was said. */
export function timeOf(p: Page, letter: number): { at?: number } {
  let start = 0
  const line = p.lines.find((l) => (start += l.text.length + 1) > letter)
  return line?.at === undefined ? {} : { at: line.at }
}

function original(text: string, flat: Flat, start: number, end: number): string {
  let from = flat.at[start]!
  let to = flat.at[Math.min(end, flat.at.length) - 1]! + 1
  while (from > 0 && /[\p{L}\p{N}]/u.test(text[from - 1]!) && /[\p{L}\p{N}]/u.test(text[from]!)) from--
  while (to < text.length && /[\p{L}\p{N}]/u.test(text[to]!)) to++
  return text.slice(from, to).replace(/\s+/g, ' ').trim().slice(0, 400)
}

/** Small words and endings a careful copy may get wrong without changing the claim. Anything else must match. */
const HARMLESS = new Set('a an the this that these those is are was were be been it its of in on at to for and or as by with from one'.split(' '))

function sameFacts(a: string, b: string): boolean {
  const list = (s: string) =>
    (plain(s).replace(/(\p{L})-\s*\n?\s*(\p{L})/gu, '$1$2').match(/[\p{L}\p{M}\p{N}']+(?:[.,]\d+)*|[\p{Sm}%]/gu) ?? []).map(fold).filter((w) => !HARMLESS.has(w))
  const [x, y] = [list(a), list(b)]
  // The nearest passage can start or end with a cut-off neighbour word, so only the edges may be extra on the page side.
  const start = y.findIndex((w) => w === x[0])
  return start >= 0 && start <= 2 && y.length - start - x.length <= 2 && x.every((w, i) => w === y[start + i])
}

// ---------------------------------------------------------------- building the map

export type Saved = { ideas: Idea[]; notes: string[] }

export function mergeIdeas(old: readonly Idea[], incoming: readonly IdeaInput[], files: readonly ReadFile[], relayed?: ReadonlySet<string>, course = 'General'): Saved {
  const notes: string[] = []
  const ideas = new Map(old.map((i) => [i.id, structuredClone(i)]))
  const names = new Map<string, string>()
  for (const i of ideas.values()) for (const n of [i.name, ...i.also]) names.set(keyOf(n), i.id)

  const wanted: [string, string[]][] = []
  for (const input of incoming) {
    const keys = [input.name, ...input.also].map(keyOf).filter(Boolean)
    if (!keys.length) continue
    // Two ideas can share a short second name, such as LS for least squares and linear systems. That alone does not make them one.
    const id = names.get(keys[0]!) ?? keys.slice(1).map((k) => [k, names.get(k)] as const).find(([k, x]) => x && (k.length > 4 || keyOf(ideas.get(x)!.name) === k))?.[1] ?? keys[0]!
    const quotes: Source[] = []
    for (const q of input.quotes) {
      const found = checkQuote(q, files, relayed)
      if (found.ok) quotes.push(found.source)
      else notes.push(`${input.name}: quote removed, ${found.why}.`)
    }
    const known = ideas.get(id)
    // An idea first named in passing has no real kind or description yet.
    const bare = !!known?.gist.startsWith('Part of ')
    const same = (a: Source, b: Source) => a.file === b.file && a.page === b.page && a.text === b.text
    const conflict = input.conflict ?? known?.conflict
    ideas.set(id, {
      id,
      name: known?.name ?? input.name,
      also: [...new Set([...(known?.also ?? []), ...input.also, ...(known && known.name !== input.name ? [input.name] : [])])].slice(0, 12),
      kind: known && !(bare && !input.gist.startsWith('Part of ')) ? known.kind : input.kind,
      gist: known && input.gist.startsWith('Part of ') ? known.gist : input.gist,
      courses: [...new Set([...(known?.courses ?? []), course])],
      needs: known?.needs ?? [],
      quotes: [...(known?.quotes ?? []), ...quotes.filter((q) => !known?.quotes.some((k) => same(k, q)))].slice(0, 12),
      mistakes: [...(known?.mistakes ?? []), ...input.mistakes.filter((m) => !known?.mistakes.some((k) => keyOf(k.wrong) === keyOf(m.wrong)))].slice(0, 8),
      ...(conflict && { conflict }),
      importance: known?.importance ?? { score: 0, reasons: [] },
      ...(known?.byCourse && { byCourse: known.byCourse }),
    })
    for (const k of keys) if (!names.has(k)) names.set(k, id)
    wanted.push([id, input.needs])
  }

  for (const [id, needs] of wanted) {
    const idea = ideas.get(id)!
    for (const need of needs) {
      const target = names.get(keyOf(need))
      if (!target) notes.push(`${idea.name}: needs "${need}", which is not in the map yet. Add it if it matters.`)
      else if (target === id || idea.needs.includes(target)) continue
      else if (dependsOn(ideas, target, id)) notes.push(`${idea.name}: "${need}" already depends on it, so that link was left out.`)
      else idea.needs.push(target)
    }
  }
  const all = [...ideas.values()]
  // Importance is judged inside one course, against that course's files.
  const before = new Map(all.map((i) => [i.id, i.importance]))
  const ranked = rank(all.filter((i) => i.courses.includes(course)), files).map((i) => ({
    ...i, byCourse: { ...Object.fromEntries(i.courses.map((c) => [c, i.byCourse?.[c] ?? before.get(i.id)!])), [course]: i.importance },
  }))
  return { ideas: [...ranked, ...all.filter((i) => !i.courses.includes(course))], notes }
}

function dependsOn(ideas: ReadonlyMap<string, Idea>, from: string, to: string, seen = new Set<string>()): boolean {
  if (from === to) return true
  if (seen.has(from)) return false
  seen.add(from)
  return (ideas.get(from)?.needs ?? []).some((n) => dependsOn(ideas, n, to, seen))
}

/** Scores 0 to 1 with the reasons kept, so the student can see why something matters. */
export function rank(ideas: Idea[], files: readonly ReadFile[]): Idea[] {
  const byId = new Map(ideas.map((i) => [i.id, i]))
  const above = new Map(ideas.map((i) => [i.id, new Set<string>()]))
  for (const idea of ideas) {
    const visit = (id: string) => {
      for (const need of byId.get(id)?.needs ?? []) {
        const users = above.get(need)
        if (!users || users.has(idea.id)) continue
        users.add(idea.id)
        visit(need)
      }
    }
    visit(idea.id)
  }
  const texts = files.map((f) => ({ role: guessRole(f), pages: f.pages.map((p) => ` ${plain(p.text).replace(/[^\p{L}\p{M}\p{N}+#]+/gu, ' ').split(' ').map(fold).join(' ')} `) }))
  const raw = ideas.map((idea) => {
    const names = [idea.name, ...idea.also].map((n) => ` ${keyOf(n).replace(/-/g, ' ')} `).filter((n) => n.trim().length > 1)
    const on = (pages: string[]) => pages.filter((p) => names.some((n) => p.includes(n))).length
    const teaching = texts.filter((t) => t.role !== 'syllabus' && t.role !== 'past exam')
    const pages = teaching.reduce((sum, t) => sum + on(t.pages), 0)
    const inFiles = teaching.filter((t) => on(t.pages) > 0).length
    const exams = texts.filter((t) => t.role === 'past exam' && on(t.pages) > 0).length
    const syllabus = texts.some((t) => t.role === 'syllabus' && on(t.pages) > 0)
    const users = above.get(idea.id)!.size
    const reasons: string[] = []
    if (exams) reasons.push(`it is in ${exams} past exam${exams > 1 ? 's' : ''}`)
    if (users) reasons.push(`${users} other idea${users > 1 ? 's build' : ' builds'} on it`)
    if (syllabus) reasons.push('the course outline names it')
    if (inFiles > 1) reasons.push(`${inFiles} of your files cover it`)
    else if (pages > 2) reasons.push(`it is on ${pages} pages`)
    return { idea, reasons, score: 3 * Math.min(exams, 3) + 1.5 * Math.log2(1 + users) + (syllabus ? 2 : 0) + Math.log2(1 + inFiles) + 0.6 * Math.log2(1 + pages) }
  })
  const top = Math.max(1e-9, ...raw.map((r) => r.score))
  return raw.map(({ idea, reasons, score }) => ({ ...idea, importance: { score: Math.round((score / top) * 100) / 100, reasons } })).sort((a, b) => b.importance.score - a.importance.score || a.name.localeCompare(b.name))
}
