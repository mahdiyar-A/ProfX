/** What a student has shown, worked out from their answers. The level is never stored, so it can never disagree with the record. */
export type Level = 'new' | 'learning' | 'practised' | 'proven'

export type Attempt = {
  id: string
  at: string
  lesson: string
  question: string
  idea: string
  result: 'right' | 'partly' | 'wrong'
  mistake?: string
  /** 1 guessing, 2 fairly sure, 3 certain */
  confidence?: 1 | 2 | 3
  hints: number
  /** The answer, a worked solution or the teacher's help came first. */
  helped: boolean
  newContext: boolean
  guessable: boolean
  answer?: string
  /** Typed in the chat instead of on the card. */
  typed?: true
  /** How the idea was explained before this question, such as with a worked example. */
  way?: string
  /** What the idea was shown with, such as a graph or traced code. */
  visual?: string
  /** From seeing the question to answering it, when the screen knows. */
  seconds?: number
}

export type IdeaState = { level: Level; due?: string; isDue: boolean; unaided: number; tries: number }

const DAY = 86_400_000
/** Days to wait after each successful day of recall. */
const GAPS = [1, 3, 7, 14, 30, 60]
/** A night's sleep apart, without punishing someone who studies at 11 pm and again at 8 pm. */
const LATER_DAY = 0.75 * DAY

/** Which way of explaining this kind of idea was followed by a right answer alone clearly more often than the others. Worked out again each time, so it goes when it no longer holds. */
export function bestWay(attempts: readonly Attempt[]): { way: string; right: number; of: number; others: { right: number; of: number } } | undefined {
  const first = [...new Map([...attempts].reverse().map((a) => [`${a.lesson}:${a.question}`, a])).values()].filter((a) => a.way)
  const count = (list: Attempt[]) => ({ right: list.filter((a) => a.result === 'right' && alone(a) && a.confidence !== 1).length, of: list.length })
  return [...new Set(first.map((a) => a.way!))]
    .map((way) => ({ way, ...count(first.filter((a) => a.way === way)), others: count(first.filter((a) => a.way !== way)) }))
    .filter((x) => x.of >= 5 && x.others.of >= 5 && x.right / x.of - x.others.right / x.others.of >= 0.25)
    .sort((a, b) => b.right / b.of - a.right / a.of)[0]
}

/** Nobody reads a question and its options faster than this, in seconds. */
export const TOO_FAST = 4
/** A quick typed answer still counts: they may just know it. */
const tooFast = (a: Attempt): boolean => a.guessable && a.seconds !== undefined && a.seconds < TOO_FAST
export const alone = (a: Attempt): boolean => a.hints === 0 && !a.helped

export function stateOf(attempts: readonly Attempt[], now: string): IdeaState {
  const sorted = [...attempts].sort((a, b) => a.at.localeCompare(b.at))
  let level: Level = 'new'
  let streak: Attempt[] = []
  let days = 0
  let lastDay = -Infinity
  let practisedAt = Infinity
  let due: number | undefined
  let unaided = 0
  let missed = false
  for (const a of sorted) {
    const at = Date.parse(a.at)
    if (level === 'new') level = 'learning'
    if (a.result === 'wrong') {
      streak = []
      days = 0
      missed = true
      practisedAt = Infinity
      level = 'learning'
      due = at + DAY
      continue
    }
    // Help, half answers and admitted guesses do not count for or against.
    if (a.result === 'partly' || !alone(a) || a.confidence === 1 || tooFast(a)) continue
    unaided++
    if (!streak.some((s) => s.question === a.question && s.lesson === a.lesson)) streak.push(a)
    else if (at - lastDay < LATER_DAY) continue
    if (at - lastDay >= LATER_DAY) {
      days++
      lastDay = at
    }
    // After a miss, two in a row are too often luck.
    const solid = streak.filter((s) => !s.guessable).length
    if (level === 'learning' && (streak.length >= (missed ? 4 : 3) || (streak.length >= (missed ? 3 : 2) && solid >= 1))) {
      level = 'practised'
      practisedAt = at
    }
    if (level === 'practised' && a.newContext && at - Date.parse(streak[0]!.at) >= LATER_DAY && at > practisedAt) level = 'proven'
    due = at + GAPS[Math.min(Math.max(days, 1), GAPS.length) - 1]! * DAY
  }
  return { level, ...(due !== undefined && { due: new Date(due).toISOString() }), isDue: due !== undefined && due <= Date.parse(now), unaided, tries: sorted.length }
}

export type Pattern = { mistake: string; times: number; ideas: string[] }

/** Mistakes that come back, most frequent first. */
export function patterns(attempts: readonly Attempt[]): Pattern[] {
  const found = new Map<string, Pattern>()
  for (const a of attempts) {
    if (a.result === 'right' || !a.mistake) continue
    const key = a.mistake.toLowerCase().trim()
    const p = found.get(key) ?? { mistake: a.mistake, times: 0, ideas: [] }
    p.times++
    if (!p.ideas.includes(a.idea)) p.ideas.push(a.idea)
    found.set(key, p)
  }
  return [...found.values()].sort((a, b) => b.times - a.times)
}

/** How often they were right when they said how sure they were. */
export function calibration(attempts: readonly Attempt[]): Record<1 | 2 | 3, { right: number; of: number }> {
  const out = { 1: { right: 0, of: 0 }, 2: { right: 0, of: 0 }, 3: { right: 0, of: 0 } }
  for (const a of attempts) if (a.confidence) { out[a.confidence].of++; if (a.result === 'right') out[a.confidence].right++ }
  return out
}

/** Things the student was certain about and had wrong, unless they have since got the idea right alone. */
export function falseConfidence(attempts: readonly Attempt[]): Attempt[] {
  const sorted = [...attempts].sort((a, b) => a.at.localeCompare(b.at))
  return sorted.filter((a, i) => a.confidence === 3 && a.result === 'wrong' && !sorted.slice(i + 1).some((b) => b.idea === a.idea && b.result === 'right' && alone(b)))
}

/** Enough answers to call something a habit and not a bad evening. */
const ENOUGH = 8
type Habit = 'hints' | 'rushes' | 'doubts' | 'visual'

/** How someone works, read from their last answers. Each line carries its evidence. */
function habits(attempts: readonly Attempt[]): Partial<Record<Habit, string>> {
  const last = [...attempts].sort((a, b) => a.at.localeCompare(b.at)).slice(-40)
  if (last.length < ENOUGH) return {}
  const out: Partial<Record<Habit, string>> = {}
  const hinted = last.filter((a) => a.hints > 0).length
  if (hinted * 2 >= last.length) out.hints = `takes a hint early (${hinted} of the last ${last.length}): ask for their own first step before you help`
  const fast = last.filter((a) => a.result === 'wrong' && tooFast(a)).length
  if (fast >= 3 && fast * 5 >= last.length) out.rushes = `answers before reading (${fast} of the last ${last.length} wrong in under ${TOO_FAST} seconds): ask for a first step, not a pick`
  const guesses = last.filter((a) => a.confidence === 1)
  const good = guesses.filter((a) => a.result === 'right').length
  if (guesses.length >= 4 && good * 3 >= guesses.length * 2) out.doubts = `knows more than they think (${good} of ${guesses.length} guesses were right): point at that evidence`
  const by = [...Map.groupBy(last.filter((a) => a.visual), (a) => a.visual!)].filter(([, list]) => list.length >= 5)
    .map(([visual, list]) => ({ visual, of: list.length, right: list.filter((a) => a.result === 'right' && alone(a)).length })).sort((a, b) => b.right / b.of - a.right / a.of)
  const [best, worst] = [by[0], by.at(-1)]
  if (best && worst && best.right / best.of - worst.right / worst.of >= 0.3) out.visual = `does better after "${best.visual}" visuals (${best.right} of ${best.of} right alone) than after "${worst.visual}" (${worst.right} of ${worst.of})`
  return out
}

/**
 * What belongs to the person, and what shows only in one course.
 * Something seen in a single course says more about that course, so it is not carried into the others.
 */
export function studyHabits(attempts: readonly Attempt[], coursesOf: (idea: string) => readonly string[], course?: string): { person: string[]; here: string[] } {
  const courses = [...new Set(attempts.flatMap((a) => coursesOf(a.idea)))]
  const each = courses.map((c) => attempts.filter((a) => coursesOf(a.idea).includes(c))).filter((list) => list.length >= ENOUGH).map(habits)
  const person = Object.entries(habits(attempts)).filter(([h]) => each.length < 2 || each.filter((e) => e[h as Habit]).length >= 2)
  const here = course ? Object.entries(habits(attempts.filter((a) => coursesOf(a.idea).includes(course)))) : []
  return { person: person.map(([, line]) => line), here: here.filter(([h]) => !person.some(([p]) => p === h)).map(([, line]) => line) }
}
