/**
 * The lesson format. The chat model writes it, the server checks it, the screen draws it.
 * Lessons are data only: nothing in here is ever run as code.
 */
import { z } from 'zod'
import { formula } from './math.ts'

/** Text, where a plain number is fine too: writing 4 for "4" is not worth losing a step. */
const words = (max: number, min = 1) => z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string().trim().min(min).max(max))
const id = z.string().min(1).max(60)
const short = words(160)
const text = z.string().trim().min(1).max(1500)
const expr = words(500)

/** A place in the student's own material. The server fills in `match` after looking for the words on that page. */
export const Source = z.object({
  file: z.string().min(1).max(200),
  page: z.number().int().positive(),
  text: z.string().trim().min(3).max(400).describe('Exact words copied from that page'),
  match: z.enum(['exact', 'close', 'relayed']).optional(),
  at: z.number().optional().describe('Leave out'),
})

// ---------------------------------------------------------------- visuals

/** Stops a visual and asks for a prediction before it moves on. */
const GOAL = z.object({
  say: short.describe('The challenge, visible from the start. Never the answer'),
  found: short.optional().describe('What it shows, told once they reach it'),
  when: expr.describe('True when it is 1'),
})
const Guess = z.object({
  ask: short,
  options: z.array(short).min(2).max(4),
  right: z.number().int().min(0),
  because: z.string().trim().min(1).max(400),
})
const frame = { say: z.string().trim().min(1).max(400), guess: Guess.optional() }

const Plot = z.object({
  type: z.literal('plot'),
  equation: z.string().max(300).optional().describe('The formula as LaTeX, shown above the plot'),
  x: z.object({ name: id, label: short, min: z.number(), max: z.number() }),
  y: z.object({ label: short, min: z.number().optional(), max: z.number().optional() }),
  curves: z.array(z.object({ expr, label: short })).min(1).max(4),
  controls: z
    .array(z.object({ name: id, label: short, min: z.number(), max: z.number(), step: z.number().positive().optional(), start: z.number(), unit: z.string().max(20).optional() }))
    .max(4)
    .default([]),
  readouts: z.array(z.object({ expr, label: short, unit: z.string().max(20).optional() })).max(4).default([]),
  points: z.array(z.object({ x: expr, y: expr, label: short })).max(4).default([]),
  shade: z.object({ from: expr, to: expr, label: short }).optional().describe('Fills the area under the first curve'),
  draw: z.object({ ask: short, because: z.string().trim().min(1).max(400) }).optional().describe('The student draws the first curve by hand before the real one appears over it'),
  goal: GOAL.optional(),
})

const Steps = z.object({
  type: z.literal('steps'),
  layout: z.enum(['flow', 'down', 'layers', 'ring']).default('flow'),
  parts: z.array(z.object({ id, label: z.string().trim().min(1).max(40), note: z.string().max(300).optional() })).min(2).max(10),
  arrows: z.array(z.object({ from: id, to: id, label: z.string().max(40).optional() })).max(20).default([]),
  token: z.string().max(24).optional().describe('The thing that travels, for example "Packet", or "You" to put the student inside'),
  frames: z
    .array(z.object({ ...frame, at: id.optional().describe('Where the token is'), light: z.array(id).max(10).default([]), carry: z.array(words(24, 0)).max(6).optional().describe('What the token holds now, outermost first'), values: z.record(z.string(), words(40, 0)).optional().describe('Text shown inside parts, by part id') }))
    .min(2)
    .max(16),
})

const Cells = z.object({
  type: z.literal('cells'),
  label: short.optional(),
  frames: z
    .array(
      z.object({
        ...frame,
        cells: z.array(words(12, 0)).min(1).max(16),
        light: z.array(z.number().int().min(0)).max(16).default([]),
        done: z.array(z.number().int().min(0)).max(16).default([]),
        pointers: z.record(z.string().max(12), z.number().int().min(0)).default({}),
      }),
    )
    .min(2)
    .max(30),
})

const Code = z.object({
  type: z.literal('code'),
  language: z.string().max(20).default('text'),
  lines: z.array(z.string().max(120)).min(1).max(40),
  frames: z
    .array(z.object({ ...frame, line: z.number().int().positive().describe('Line about to run or just run, from 1'), vars: z.record(z.string().max(24), words(60, 0)).default({}), output: words(300, 0).optional() }))
    .min(1)
    .max(40),
})

const System = z.object({
  type: z.literal('system'),
  parts: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,23}$/, 'must be one word, because formulas use it'),
        label: z.string().trim().min(1).max(40),
        unit: z.string().max(16).optional(),
        min: z.number(),
        max: z.number(),
        start: z.number().optional().describe('Give a start value to a part the student can change'),
        expr: expr.optional().describe('Give a formula to a part that follows from the others'),
        switch: z.boolean().optional().describe('Show an on/off switch instead of a slider'),
      }),
    )
    .min(2)
    .max(10),
  links: z.array(z.object({ from: id, to: id, effect: z.enum(['raises', 'lowers', 'changes']).default('changes') })).min(1).max(20),
  says: z.array(z.object({ when: expr, say: short })).max(8).default([]).describe('The first true line is shown under the drawing'),
  goal: GOAL.optional(),
})

const Compare = z.object({
  type: z.literal('compare'),
  columns: z.array(z.string().trim().min(1).max(40)).min(2).max(4),
  rows: z
    .array(z.object({ label: z.string().trim().min(1).max(60), cells: z.array(words(200)), hide: z.boolean().default(false).describe('The student recalls this row before opening it') }))
    .min(1)
    .max(8),
})

const Timeline = z.object({
  type: z.literal('timeline'),
  events: z.array(z.object({ when: words(40), label: short, note: z.string().max(400).optional() })).min(2).max(12),
})

const Map = z.object({
  type: z.literal('map'),
  ideas: z
    .array(z.object({ id, label: z.string().trim().min(1).max(48), note: z.string().max(300).optional(), state: z.enum(['new', 'learning', 'practised', 'proven']).optional(), due: z.boolean().optional(), weight: z.number().min(0).max(1).optional() }))
    .min(2)
    .max(60),
  links: z.array(z.object({ from: id, to: id, label: z.string().max(40).optional() })).max(150),
  path: z.array(id).max(60).optional(),
})

const PageView = z.object({ type: z.literal('page'), file: z.string().min(1).max(200), page: z.number().int().positive(), marks: z.array(z.string().min(3).max(400)).max(6).default([]) })

export const Visual = z.discriminatedUnion('type', [Plot, Steps, Cells, Code, System, Compare, Timeline, Map, PageView])

// ---------------------------------------------------------------- questions

const option = z.object({
  text: short,
  right: z.boolean().default(false),
  mistake: z.string().max(160).optional().describe('The wrong belief that leads here'),
  say: z.string().max(400).optional().describe('What the teacher says when this is chosen'),
})

export const Answer = z.discriminatedUnion('type', [
  z.object({ type: z.literal('choice'), options: z.array(option).min(2).max(6) }),
  z.object({ type: z.literal('many'), options: z.array(option).min(3).max(8) }),
  z.object({ type: z.literal('number'), value: expr.describe('A number or a sum such as "120*0.5"'), tolerance: z.number().min(0).optional(), unit: z.string().max(20).optional(), traps: z.array(z.object({ value: expr, mistake: short, say: z.string().max(400) })).max(4).default([]).describe('Wrong results that show a known mistake') }),
  z.object({ type: z.literal('blank'), accept: z.array(words(80)).min(1).max(12) }),
  z.object({ type: z.literal('order'), items: z.array(short).min(3).max(8).describe('In the right order'), before: z.array(z.tuple([z.number().int().min(0), z.number().int().min(0)])).min(1).max(20).optional().describe('Only when several orders are right: pairs [a, b] meaning item a must come before item b') }),
  z.object({ type: z.literal('sort'), groups: z.array(z.string().trim().min(1).max(40)).min(2).max(4), items: z.array(z.object({ text: short, group: z.number().int().min(0) })).min(2).max(10) }),
  z.object({ type: z.literal('spot'), lines: z.array(short).min(3).max(8), wrong: z.number().int().min(0).describe('Index of the one wrong line'), fix: short }),
  z.object({ type: z.literal('explain'), points: z.array(short).min(1).max(5).describe('What a full answer must contain') }),
])

export const Question = z.object({
  id: id.optional(),
  idea: id.optional(),
  ask: text,
  answer: Answer,
  hints: z.array(z.string().trim().min(1).max(400)).max(3).default([]).describe('Smallest first. Never the answer itself'),
  because: z.string().trim().min(1).max(800).describe('Why the right answer is right'),
  newContext: z.boolean().default(false).describe('True when it uses the idea in a situation not shown before'),
  sources: z.array(Source).max(3).default([]),
})

// ---------------------------------------------------------------- steps and lessons

const Rescue = z.object({ say: text, visual: Visual.optional(), question: Question.optional() })

export const Step = z.object({
  id: id.optional(),
  kind: z.enum(['explain', 'predict', 'example', 'try', 'check', 'teachback', 'recap']),
  idea: id.optional(),
  from: z.enum(['teacher', 'assistant', 'classmate']).default('teacher'),
  title: z.string().trim().max(80).optional(),
  say: text,
  lines: z.array(z.object({ text: z.string().trim().min(1).max(400), why: z.string().max(300).optional() })).max(10).default([]).describe('Worked example, one line at a time'),
  visual: Visual.optional(),
  question: Question.optional(),
  way: z.enum(['worked example', 'picture', 'real case', 'story', 'formula first', 'contrast']).optional().catch(undefined).describe('How this step explains it'),
  rescue: Rescue.optional().describe('Shown when the student is stuck here: another way to see it, then an easier question'),
  sources: z.array(Source).max(4).default([]),
})

export const Purpose = z.enum(['teach', 'brief', 'quiz', 'show', 'unstick', 'exam', 'teachback', 'review', 'sheet', 'read'])

export const Lesson = z.object({
  id,
  title: z.string().trim().min(1).max(100),
  why: z.string().trim().max(300).optional(),
  purpose: Purpose,
  language: z.string().max(40).optional(),
  minutes: z.number().positive().max(240).optional(),
  steps: z.array(Step).max(40),
  complete: z.boolean().default(true),
})

export type Source = z.infer<typeof Source>
export type Visual = z.infer<typeof Visual>
export type VisualOf<T extends Visual['type']> = Extract<Visual, { type: T }>
export type Answer = z.infer<typeof Answer>
export type Question = z.infer<typeof Question>
export type Step = z.infer<typeof Step>
export type Lesson = z.infer<typeof Lesson>
export type Purpose = z.infer<typeof Purpose>
export type Guess = z.infer<typeof Guess>

// ---------------------------------------------------------------- checks a schema cannot express

type Problem = { at: string; problem: string }
/** Which part of which step went wrong, so the right example can be sent back with the problem. */
export type Broken = { step: number; visual?: string; answer?: string }

function tryFormula(source: string, known: string[], at: string, out: Problem[]): void {
  try {
    const unknown = formula(source).names.filter((n) => !known.includes(n))
    if (unknown.length) out.push({ at, problem: `"${unknown.join('", "')}" is not defined. Use only: ${known.join(', ') || 'numbers'}` })
  } catch (error) {
    out.push({ at, problem: error instanceof Error ? error.message : String(error) })
  }
}

function checkGuess(guess: Guess | undefined, at: string, out: Problem[]): void {
  if (guess && guess.right >= guess.options.length) out.push({ at: `${at}.guess.right`, problem: `must be 0 to ${guess.options.length - 1}` })
}

function duplicates(ids: string[]): string[] {
  return [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))]
}

/** Every `needs` pair as edges; true when they form a loop. */
export function hasLoop(count: number, pairs: readonly (readonly [number, number])[]): boolean {
  const waiting = Array.from({ length: count }, (_, i) => pairs.filter(([, b]) => b === i).length)
  const ready = waiting.flatMap((n, i) => (n === 0 ? [i] : []))
  let done = 0
  while (ready.length) {
    const next = ready.pop()!
    done++
    for (const [a, b] of pairs) if (a === next && --waiting[b]! === 0) ready.push(b)
  }
  return done < count
}

export function visualProblems(v: Visual, at: string): Problem[] {
  const out: Problem[] = []
  const refs = (ids: string[], used: string[], where: string) => {
    const missing = [...new Set(used.filter((u) => !ids.includes(u)))]
    if (missing.length) out.push({ at: where, problem: `no part has the id "${missing.join('", "')}". Ids are: ${ids.join(', ')}` })
  }
  const unique = (ids: string[], where: string) => {
    const twice = duplicates(ids)
    if (twice.length) out.push({ at: where, problem: `the id "${twice.join('", "')}" is used twice` })
  }
  const reserved = (ids: string[], where: string) => {
    const taken = ids.filter((n) => ['e', 'pi', 'tau'].includes(n))
    if (taken.length) out.push({ at: where, problem: `"${taken[0]}" is a fixed number in formulas. Use another name` })
  }
  const range = (min: number, max: number, where: string) => {
    if (min >= max) out.push({ at: where, problem: 'min must be smaller than max' })
  }
  switch (v.type) {
    case 'plot': {
      const controls = v.controls.map((c) => c.name)
      reserved([v.x.name, ...controls], `${at}.controls`)
      unique([v.x.name, ...controls], `${at}.controls`)
      range(v.x.min, v.x.max, `${at}.x`)
      if (v.y.min !== undefined && v.y.max !== undefined) range(v.y.min, v.y.max, `${at}.y`)
      v.controls.forEach((c, i) => {
        range(c.min, c.max, `${at}.controls.${i}`)
        if (c.start < c.min || c.start > c.max) out.push({ at: `${at}.controls.${i}.start`, problem: `must be between ${c.min} and ${c.max}` })
      })
      v.curves.forEach((c, i) => tryFormula(c.expr, [v.x.name, ...controls], `${at}.curves.${i}.expr`, out))
      v.readouts.forEach((r, i) => tryFormula(r.expr, controls, `${at}.readouts.${i}.expr`, out))
      v.points.forEach((p, i) => { tryFormula(p.x, controls, `${at}.points.${i}.x`, out); tryFormula(p.y, controls, `${at}.points.${i}.y`, out) })
      if (v.shade) { tryFormula(v.shade.from, controls, `${at}.shade.from`, out); tryFormula(v.shade.to, controls, `${at}.shade.to`, out) }
      if (v.goal) tryFormula(v.goal.when, controls, `${at}.goal.when`, out)
      if (!out.length) out.push(...emptyPlot(v, at))
      break
    }
    case 'steps': {
      const ids = v.parts.map((p) => p.id)
      unique(ids, `${at}.parts`)
      refs(ids, v.arrows.flatMap((a) => [a.from, a.to]), `${at}.arrows`)
      v.frames.forEach((f, i) => {
        refs(ids, [...(f.at ? [f.at] : []), ...f.light, ...Object.keys(f.values ?? {})], `${at}.frames.${i}`)
        checkGuess(f.guess, `${at}.frames.${i}`, out)
      })
      break
    }
    case 'cells':
      v.frames.forEach((f, i) => {
        const past = [...f.light, ...f.done, ...Object.values(f.pointers)].filter((n) => n >= f.cells.length)
        if (past.length) out.push({ at: `${at}.frames.${i}`, problem: `position ${past[0]} does not exist. There are ${f.cells.length} cells, counted from 0` })
        checkGuess(f.guess, `${at}.frames.${i}`, out)
      })
      break
    case 'code':
      v.frames.forEach((f, i) => {
        if (f.line > v.lines.length) out.push({ at: `${at}.frames.${i}.line`, problem: `there are only ${v.lines.length} lines` })
        checkGuess(f.guess, `${at}.frames.${i}`, out)
      })
      break
    case 'system': {
      const ids = v.parts.map((p) => p.id)
      reserved(ids, `${at}.parts`)
      unique(ids, `${at}.parts`)
      refs(ids, v.links.flatMap((l) => [l.from, l.to]), `${at}.links`)
      const uses: [number, number][] = []
      v.parts.forEach((p, i) => {
        range(p.min, p.max, `${at}.parts.${i}`)
        if ((p.expr === undefined) === (p.start === undefined)) out.push({ at: `${at}.parts.${i}`, problem: 'needs either `start` (the student changes it) or `expr` (it follows from others), not both' })
        if (p.start !== undefined && (p.start < p.min || p.start > p.max)) out.push({ at: `${at}.parts.${i}.start`, problem: `must be between ${p.min} and ${p.max}` })
        if (p.expr !== undefined) {
          tryFormula(p.expr, ids, `${at}.parts.${i}.expr`, out)
          try { for (const n of formula(p.expr).names) if (ids.includes(n)) uses.push([ids.indexOf(n), i]) } catch { /* reported above */ }
        }
      })
      if (hasLoop(ids.length, uses)) out.push({ at: `${at}.parts`, problem: 'the formulas go in a circle. Each part may only use parts that do not depend on it' })
      if (!v.parts.some((p) => p.start !== undefined)) out.push({ at: `${at}.parts`, problem: 'the student needs at least one part to change: give it `start`' })
      v.says.forEach((s, i) => tryFormula(s.when, ids, `${at}.says.${i}.when`, out))
      if (v.goal) tryFormula(v.goal.when, ids, `${at}.goal.when`, out)
      break
    }
    case 'compare':
      v.rows.forEach((r, i) => {
        if (r.cells.length !== v.columns.length) out.push({ at: `${at}.rows.${i}.cells`, problem: `needs ${v.columns.length} cells, one for each column` })
      })
      break
    case 'map': {
      const ids = v.ideas.map((p) => p.id)
      unique(ids, `${at}.ideas`)
      refs(ids, [...v.links.flatMap((l) => [l.from, l.to]), ...(v.path ?? [])], `${at}.links`)
      break
    }
  }
  return out
}

/** Catches a formula that is valid but draws nothing, such as log of a negative range. */
function emptyPlot(v: VisualOf<'plot'>, at: string): Problem[] {
  const start = Object.fromEntries(v.controls.map((c) => [c.name, c.start]))
  return v.curves.flatMap((c, i) => {
    const f = formula(c.expr)
    const finite = Array.from({ length: 41 }, (_, k) => f.at({ ...start, [v.x.name]: v.x.min + ((v.x.max - v.x.min) * k) / 40 })).filter(Number.isFinite)
    return finite.length < 8 ? [{ at: `${at}.curves.${i}.expr`, problem: 'draws almost nothing between x.min and x.max at the start values' }] : []
  })
}

const clean = (s: string) => s.toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim()
const CATCH_ALL = /^(all|none|both|neither) (of )?(the )?(above|these|them)\b/i

export function questionProblems(q: Question, at: string): Problem[] {
  const out: Problem[] = []
  const a = q.answer
  const answerAt = `${at}.answer`
  if (a.type === 'choice' || a.type === 'many') {
    const right = a.options.filter((o) => o.right).length
    if (a.type === 'choice' && right !== 1) out.push({ at: `${answerAt}.options`, problem: `exactly one option must have right: true, found ${right}` })
    if (a.type === 'many' && right === 0) out.push({ at: `${answerAt}.options`, problem: 'at least one option must have right: true' })
    if (duplicates(a.options.map((o) => clean(o.text))).length) out.push({ at: `${answerAt}.options`, problem: 'two options say the same thing' })
    if (a.options.some((o) => CATCH_ALL.test(o.text))) out.push({ at: `${answerAt}.options`, problem: 'options are shuffled, so "all of the above" makes no sense. Write a real option' })
    if (a.type === 'choice') {
      const correct = a.options.find((o) => o.right)
      const longest = Math.max(0, ...a.options.filter((o) => !o.right).map((o) => o.text.length))
      if (correct && correct.text.length > 40 && correct.text.length > longest * 1.8) out.push({ at: `${answerAt}.options`, problem: 'the right option is much longer than the others, which gives it away. Make the wrong ones as full and as exact as the right one. Do not cut the right one short' })
    }
  }
  if (a.type === 'number') {
    tryFormula(a.value, [], `${answerAt}.value`, out)
    a.traps.forEach((t, i) => tryFormula(t.value, [], `${answerAt}.traps.${i}.value`, out))
    if (!out.length) {
      const value = formula(a.value).at({})
      if (!Number.isFinite(value)) out.push({ at: `${answerAt}.value`, problem: 'does not work out to a number' })
      a.traps.forEach((t, i) => { if (near(formula(t.value).at({}), value, a.tolerance)) out.push({ at: `${answerAt}.traps.${i}.value`, problem: 'equals the right answer' }) })
    }
  }
  if (a.type === 'blank') {
    const ask = clean(q.ask)
    const given = a.accept.find((w) => w.length > 3 && ` ${ask} `.includes(` ${clean(w)} `))
    if (given) out.push({ at: `${at}.ask`, problem: `the question already contains the answer "${given}"` })
  }
  if (a.type === 'order') {
    if (duplicates(a.items.map(clean)).length) out.push({ at: `${answerAt}.items`, problem: 'two items are the same' })
    const bad = (a.before ?? []).some(([x, y]) => x >= a.items.length || y >= a.items.length)
    if (bad) out.push({ at: `${answerAt}.before`, problem: `items are counted from 0 to ${a.items.length - 1}` })
    else if (a.before?.some(([x, y]) => x >= y)) out.push({ at: `${answerAt}.before`, problem: 'does not fit the order of `items`' })
  }
  if (a.type === 'sort' && a.items.some((i) => i.group >= a.groups.length)) out.push({ at: `${answerAt}.items`, problem: `group must be 0 to ${a.groups.length - 1}` })
  if (a.type === 'spot' && a.wrong >= a.lines.length) out.push({ at: `${answerAt}.wrong`, problem: `must be 0 to ${a.lines.length - 1}` })
  return out
}

export function near(given: number, right: number, tolerance?: number): boolean {
  // A whole number is exact: 1955 is not 1969. Anything else allows for rounding.
  const allowed = tolerance ?? (Number.isInteger(right) ? 1e-9 : Math.abs(right) * 0.01)
  return Math.abs(given - right) <= allowed + 1e-12
}

function stepProblems(step: Step, at: string): Problem[] {
  const out: Problem[] = []
  for (const [part, where] of [[step, at], [step.rescue, `${at}.rescue`]] as const) {
    if (part?.visual) out.push(...visualProblems(part.visual, `${where}.visual`))
    if (part?.question) out.push(...questionProblems(part.question, `${where}.question`))
  }
  if (['predict', 'try', 'check', 'teachback'].includes(step.kind) && !step.question && !hasGuess(step.visual)) out.push({ at, problem: `a "${step.kind}" step needs a question` })
  if (step.kind === 'example' && !step.lines.length && !step.visual) out.push({ at, problem: 'an "example" step needs `lines` or a visual' })
  return out
}

function hasGuess(v: Visual | undefined): boolean {
  if (!v) return false
  if (v.type === 'steps' || v.type === 'cells' || v.type === 'code') return v.frames.some((f) => f.guess)
  return v.type === 'compare' ? v.rows.some((r) => r.hide) : v.type === 'plot' ? !!v.goal || !!v.draw : v.type === 'system' && !!v.goal
}

export type Checked = { steps: Step[]; problems: Problem[]; broken: Broken[]; ignored: string[] }

/** Fields the format does not have. Dropping them silently hides the real mistake: `sliders` instead of `controls`. */
function unknownFields(raw: unknown, kept: unknown, at: string): string[] {
  if (Array.isArray(raw) && Array.isArray(kept)) return raw.flatMap((r, i) => unknownFields(r, kept[i], `${at}.${i}`))
  if (!raw || !kept || typeof raw !== 'object' || typeof kept !== 'object') return []
  return Object.entries(raw).flatMap(([k, v]) => (k in kept ? unknownFields(v, (kept as Record<string, unknown>)[k], `${at}.${k}`) : [`${at}.${k}`]))
}

const typeIn = (item: unknown, ...path: string[]): string | undefined => {
  const found = path.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), item)
  return typeof found === 'string' ? found : undefined
}

/** Checks steps one by one, so one broken step does not cost the student the whole lesson. */
export function checkSteps(raw: unknown[]): Checked {
  const steps: Step[] = []
  const problems: Problem[] = []
  const broken: Broken[] = []
  const ignored: string[] = []
  raw.forEach((item, i) => {
    const kind = typeIn(item, 'kind')
    const at = `step ${i + 1}${kind ? ` (${kind})` : ''}`
    const visual = typeIn(item, 'visual', 'type') ?? typeIn(item, 'rescue', 'visual', 'type')
    const answer = typeIn(item, 'question', 'answer', 'type') ?? typeIn(item, 'rescue', 'question', 'answer', 'type')
    const parsed = Step.safeParse(item)
    if (parsed.success) ignored.push(...unknownFields(item, parsed.data, at))
    if (!parsed.success) {
      broken.push({ step: i, ...(visual && { visual }), ...(answer && { answer }) })
      problems.push(...parsed.error.issues.slice(0, 5).map((issue) => ({ at: [at, ...issue.path.map(String)].join('.'), problem: issue.message })))
      return
    }
    const found = stepProblems(parsed.data, at)
    if (found.length) {
      problems.push(...found)
      broken.push({ step: i, ...(visual && { visual }), ...(answer && { answer }) })
    }
    else steps.push(parsed.data)
  })
  return { steps, problems, broken, ignored }
}
